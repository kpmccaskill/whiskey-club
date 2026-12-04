const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
// Railway mounts the volume at RAILWAY_VOLUME_MOUNT_PATH (/data).
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'gfwc.json');
const BACKUP_FILE = path.join(DATA_DIR, 'gfwc.backup.json');
const SEED_FILE = path.join(__dirname, 'seed.json');

// Passwords live in Railway variables, never in the repo.
// CLUB_PASSWORD: members grade their own row and add quotes while a session is open.
// ADMIN_PASSWORD: adds bottles, edits anything, opens and closes sessions.
const CLUB_PASSWORD = process.env.CLUB_PASSWORD || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
if (!CLUB_PASSWORD || !ADMIN_PASSWORD) console.warn('CLUB_PASSWORD or ADMIN_PASSWORD not set. Writes will be refused.');

const MEMBERS = { Jon: 'Jonathan', Kev: 'Kbone', Toph: 'Topher', McK: 'McK', Con: 'Connor' };
const GRADE_SCORE = { 'A+': 10, 'A': 9.242, 'A-': 8.409, 'B+': 7.576, 'B': 6.742, 'B-': 5.909, 'C+': 5.076, 'C': 4.242, 'C-': 3.409, 'D+': 2.576, 'D': 1.742, 'D-': 0.909, 'F': 0 };
function scoreToLetter(s) {
  const t = [[9.5, 'A+'], [8.8, 'A'], [8.0, 'A-'], [7.2, 'B+'], [6.5, 'B'], [5.7, 'B-'], [4.9, 'C+'], [4.1, 'C'], [3.3, 'C-'], [2.5, 'D+'], [1.8, 'D'], [0.9, 'D-']];
  for (const [v, g] of t) if (s >= v) return g;
  return 'F';
}

app.use(express.json({ limit: '4mb' }));
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) { fs.copyFileSync(SEED_FILE, DATA_FILE); console.log('Seeded data from seed.json'); }

function readData() {
  const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  return {
    entries: Array.isArray(d.entries) ? d.entries : Array.isArray(d) ? d : [],
    session: d.session && typeof d.session === 'object' ? d.session : { open: false },
  };
}
function writeData(data) {
  if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, BACKUP_FILE);
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, DATA_FILE);
}
function roleOf(req) {
  const k = req.get('x-club-key') || '';
  if (ADMIN_PASSWORD && k === ADMIN_PASSWORD) return 'admin';
  if (CLUB_PASSWORD && k === CLUB_PASSWORD) return 'member';
  return null;
}
const needMember = (req, res, next) => { req.role = roleOf(req); req.role ? next() : res.status(401).json({ error: 'Wrong password' }); };
const needAdmin = (req, res, next) => { req.role = roleOf(req); req.role === 'admin' ? next() : res.status(403).json({ error: 'Only the admin can do that' }); };
const inOpenSession = (e, s) => s.open && String(e.year) === String(s.year) && e.quarter === s.quarter;
const str = (v, n = 2000) => (v == null ? '' : String(v).slice(0, n));

function recompute(e) {
  const vals = Object.keys(MEMBERS).map(k => e['score' + k]).filter(v => typeof v === 'number');
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  e.scoreAvg = avg;
  e.gradeAvg = vals.length ? scoreToLetter(avg) : '';
}
// The world's rating stays hidden from the boys until McK reveals it.
function view(e, role) {
  if (!e.world || e.world.revealed || role === 'admin') return e;
  return { ...e, world: { hidden: true } };
}
function withEntry(req, res, fn) {
  try {
    const data = readData();
    const e = data.entries.find(x => x.id === req.params.id);
    if (!e) return res.status(404).json({ error: 'Bottle not found' });
    const out = fn(e, data);
    if (out && out.error) return res.status(out.status || 400).json({ error: out.error });
    e.updatedAt = new Date().toISOString();
    writeData(data);
    res.json({ ok: true, entry: view(e, req.role) });
  } catch (err) { res.status(500).json({ error: err.message }); }
}

// rev changes on every write; phones poll it and only refetch when it moves.
const rev = () => String(Math.round(fs.statSync(DATA_FILE).mtimeMs));
app.get('/api/data', (req, res) => {
  try { const d = readData(), role = roleOf(req); res.set('Cache-Control', 'no-store').json({ ...d, entries: d.entries.map(e => view(e, role)), rev: rev() }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/version', (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ rev: rev() }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/auth', (req, res) => {
  const k = (req.body && req.body.key) || '';
  if (ADMIN_PASSWORD && k === ADMIN_PASSWORD) return res.json({ ok: true, role: 'admin' });
  if (CLUB_PASSWORD && k === CLUB_PASSWORD) return res.json({ ok: true, role: 'member' });
  res.status(401).json({ error: 'Wrong password' });
});

// Members: set or clear their own grade, only while that bottle's session is open.
app.post('/api/entries/:id/grade', needMember, (req, res) => withEntry(req, res, (e, data) => {
  const key = req.body && req.body.member;
  const grade = (req.body && req.body.grade) || '';
  if (!MEMBERS[key]) return { error: 'Pick your name first' };
  if (grade && !(grade in GRADE_SCORE)) return { error: 'Not a grade' };
  if (key === 'McK' && req.role !== 'admin') return { status: 403, error: 'Only the admin can grade as McK' };
  if (req.role !== 'admin' && !inOpenSession(e, data.session)) return { status: 423, error: 'This session is closed. Ask McK to change it.' };
  e['grade' + key] = grade;
  e['score' + key] = grade ? GRADE_SCORE[grade] : null;
  recompute(e);
  e.updatedBy = req.role === 'admin' ? 'McK' : MEMBERS[key];
}));

// Members: add a quote while the session is open. Admin any time.
app.post('/api/entries/:id/quotes', needMember, (req, res) => withEntry(req, res, (e, data) => {
  const text = str(req.body && req.body.text, 400).trim();
  if (!text) return { error: 'Type the quote' };
  if (req.role !== 'admin' && !inOpenSession(e, data.session)) return { status: 423, error: 'This session is closed. Ask McK to add it.' };
  if (!Array.isArray(e.quoteList)) e.quoteList = [];
  e.quoteList.push({ id: crypto.randomBytes(4).toString('hex'), text, saidBy: str(req.body.saidBy, 60).trim(), addedBy: str(req.body.addedBy, 60).trim(), at: new Date().toISOString() });
}));

// Admin: the world's rating (Distiller community score out of 5). Hidden until revealed.
app.post('/api/entries/:id/world', needAdmin, (req, res) => withEntry(req, res, e => {
  const b = req.body || {};
  if (b.clear) { delete e.world; return; }
  const prev = e.world || {};
  const rating = 'rating' in b ? parseFloat(b.rating) : prev.rating;
  if (!(rating >= 0 && rating <= 5)) return { error: 'Rating should be between 0 and 5' };
  const count = 'count' in b ? (parseInt(String(b.count).replace(/[^\d]/g, ''), 10) || 0) : (prev.count || 0);
  e.world = { rating: Math.round(rating * 100) / 100, count, source: 'Distiller', url: 'url' in b ? str(b.url, 300).trim() : (prev.url || ''),
    revealed: 'revealed' in b ? !!b.revealed : !!prev.revealed, at: new Date().toISOString() };
}));

// Admin: remove a quote, or pick the featured one.
app.delete('/api/entries/:id/quotes/:qid', needAdmin, (req, res) => withEntry(req, res, e => {
  const before = (e.quoteList || []).length;
  e.quoteList = (e.quoteList || []).filter(q => q.id !== req.params.qid);
  if (e.quoteList.length === before) return { status: 404, error: 'Quote not found' };
  if (e.featured === 'Q' + req.params.qid) e.featured = '';
}));
app.post('/api/entries/:id/featured', needAdmin, (req, res) => withEntry(req, res, e => { e.featured = str(req.body && req.body.featured, 40); }));

// Admin: create or edit a bottle. Grades, quotes and featured pick are kept unless sent.
const DETAIL_FIELDS = ['whiskey', 'member', 'type', 'quarter', 'price', 'proof', 'link'];
app.put('/api/entries/:id', needAdmin, (req, res) => {
  try {
    const id = String(req.params.id).replace(/[^\w-]/g, '').slice(0, 40);
    const b = req.body || {};
    if (!id || typeof b.whiskey !== 'string' || !b.whiskey.trim()) return res.status(400).json({ error: 'Whiskey name is required' });
    const data = readData();
    let e = data.entries.find(x => x.id === id);
    if (!e) {
      e = { id, gradeJon: '', gradeKev: '', gradeToph: '', gradeMcK: '', gradeCon: '', gradeAvg: '', scoreJon: null, scoreKev: null, scoreToph: null, scoreMcK: null, scoreCon: null, scoreAvg: 0, quotes: '', quoteList: [] };
      data.entries.push(e);
    }
    for (const f of DETAIL_FIELDS) if (f in b) e[f] = str(b[f]).trim();
    if ('year' in b) e.year = parseInt(b.year, 10) || new Date().getFullYear();
    if ('quotes' in b) e.quotes = str(b.quotes);
    // Admin can fix any grade.
    for (const k of Object.keys(MEMBERS)) if (('grade' + k) in b) {
      const g = b['grade' + k] || '';
      if (g && !(g in GRADE_SCORE)) continue;
      e['grade' + k] = g; e['score' + k] = g ? GRADE_SCORE[g] : null;
    }
    recompute(e);
    e.updatedAt = new Date().toISOString();
    e.updatedBy = str(b.updatedBy, 60);
    writeData(data);
    res.json({ ok: true, entry: e });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/entries/:id', needAdmin, (req, res) => {
  try {
    const data = readData();
    const before = data.entries.length;
    data.entries = data.entries.filter(e => e.id !== req.params.id);
    if (data.entries.length === before) return res.status(404).json({ error: 'Not found' });
    writeData(data);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Admin: open or close the session.
app.post('/api/session', needAdmin, (req, res) => {
  try {
    const data = readData();
    const b = req.body || {};
    if (b.open) data.session = { open: true, year: parseInt(b.year, 10) || new Date().getFullYear(), quarter: /^Q[1-4]$/.test(b.quarter) ? b.quarter : 'Q1', openedAt: new Date().toISOString() };
    else data.session = { ...data.session, open: false, closedAt: new Date().toISOString() };
    writeData(data);
    res.json({ ok: true, session: data.session });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Admin: full replace from a backup file. Keeps the session.
app.post('/api/data', needAdmin, (req, res) => {
  try {
    const entries = req.body && req.body.entries;
    if (!Array.isArray(entries)) return res.status(400).json({ error: 'Expected { entries: [...] }' });
    const data = readData();
    writeData({ entries, session: data.session });
    res.json({ ok: true, count: entries.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const PUBLIC = ['index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
// The page itself must always be revalidated so phones never run an old copy.
const noCache = res => res.set('Cache-Control', 'no-cache, must-revalidate');
app.get('/', (req, res) => { noCache(res); res.sendFile(path.join(__dirname, 'index.html')); });
app.get('/:file', (req, res, next) => {
  if (PUBLIC.includes(req.params.file)) { if (!/\.png$/.test(req.params.file)) noCache(res); return res.sendFile(path.join(__dirname, req.params.file)); }
  next();
});

app.listen(PORT, () => console.log(`GFWC running on port ${PORT}, data at ${DATA_FILE}`));
