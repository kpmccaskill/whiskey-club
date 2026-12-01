const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
// Railway mounts the volume at RAILWAY_VOLUME_MOUNT_PATH (/data). Before this fix the
// app wrote to ./data inside the container, which is wiped on every deploy.
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'gfwc.json');
const BACKUP_FILE = path.join(DATA_DIR, 'gfwc.backup.json');
const SEED_FILE = path.join(__dirname, 'seed.json');
// Same password the club already uses. Override with CLUB_PASSWORD on Railway.
const CLUB_PASSWORD = process.env.CLUB_PASSWORD || 'jesuschrist';

app.use(express.json({ limit: '4mb' }));

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// Seed on first boot only. Never overwrite existing data.
if (!fs.existsSync(DATA_FILE)) {
  fs.copyFileSync(SEED_FILE, DATA_FILE);
  console.log('Seeded data from seed.json');
}

function readData() {
  const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  return { entries: Array.isArray(d.entries) ? d.entries : Array.isArray(d) ? d : [] };
}

// Keep the previous version as a backup, then write atomically.
function writeData(data) {
  if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, BACKUP_FILE);
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, DATA_FILE);
}

function requireKey(req, res, next) {
  if (req.get('x-club-key') === CLUB_PASSWORD) return next();
  res.status(401).json({ error: 'Wrong password' });
}

const STR_FIELDS = ['quarter', 'member', 'whiskey', 'price', 'proof', 'type', 'link', 'quotes',
  'gradeJon', 'gradeKev', 'gradeToph', 'gradeMcK', 'gradeCon', 'gradeAvg', 'updatedBy'];
const NUM_FIELDS = ['scoreJon', 'scoreKev', 'scoreToph', 'scoreMcK', 'scoreCon', 'scoreAvg'];

function cleanEntry(id, body) {
  if (!body || typeof body.whiskey !== 'string' || !body.whiskey.trim()) return null;
  const e = { id, year: parseInt(body.year, 10) || new Date().getFullYear() };
  for (const f of STR_FIELDS) e[f] = body[f] == null ? '' : String(body[f]).slice(0, 2000);
  for (const f of NUM_FIELDS) {
    const n = parseFloat(body[f]);
    e[f] = body[f] === null || body[f] === '' || Number.isNaN(n) ? null : n;
  }
  if (e.scoreAvg === null) e.scoreAvg = 0;
  e.updatedAt = new Date().toISOString();
  return e;
}

app.get('/api/data', (req, res) => {
  try { res.set('Cache-Control', 'no-store').json(readData()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/auth', (req, res) => {
  if (req.body && req.body.key === CLUB_PASSWORD) return res.json({ ok: true });
  res.status(401).json({ error: 'Wrong password' });
});

// Save one whiskey (create or update). Only touches that entry, so two people
// scoring at the same time no longer overwrite each other.
app.put('/api/entries/:id', requireKey, (req, res) => {
  try {
    const id = String(req.params.id).replace(/[^\w-]/g, '').slice(0, 40);
    const entry = cleanEntry(id, req.body);
    if (!id || !entry) return res.status(400).json({ error: 'Whiskey name is required' });
    const data = readData();
    const i = data.entries.findIndex(e => e.id === id);
    if (i >= 0) data.entries[i] = { ...data.entries[i], ...entry };
    else data.entries.push(entry);
    writeData(data);
    res.json({ ok: true, entry: i >= 0 ? data.entries[i] : entry });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/entries/:id', requireKey, (req, res) => {
  try {
    const data = readData();
    const before = data.entries.length;
    data.entries = data.entries.filter(e => e.id !== req.params.id);
    if (data.entries.length === before) return res.status(404).json({ error: 'Not found' });
    writeData(data);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Full replace, used by Import only.
app.post('/api/data', requireKey, (req, res) => {
  try {
    const entries = req.body && req.body.entries;
    if (!Array.isArray(entries)) return res.status(400).json({ error: 'Expected { entries: [...] }' });
    writeData({ entries });
    res.json({ ok: true, count: entries.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/reseed', requireKey, (req, res) => {
  try { writeData(JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'))); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// Only serve the app and its icons, not server files or seed data.
const PUBLIC = ['index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/:file', (req, res, next) => {
  if (PUBLIC.includes(req.params.file)) return res.sendFile(path.join(__dirname, req.params.file));
  next();
});

app.listen(PORT, () => console.log(`GFWC running on port ${PORT}, data at ${DATA_FILE}`));
