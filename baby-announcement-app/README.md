# Baby Announcement

A tiny Android app with one screen: a message box, a list of contacts, and a
"Send to Everyone" button. Tapping it sends the message as an individual SMS
to each contact (not a group thread), using the phone's own SMS radio — no
cloud service, no per-message cost, no account signup.

Your message and contact list are stored only on your phone (`SharedPreferences`)
and are never committed to this repo.

## Setup

1. Open the `baby-announcement-app` folder in Android Studio (Hedgehog or newer).
   - If Android Studio reports a missing Gradle wrapper, let it create one
     (Studio will prompt automatically), or run `gradle wrapper` if you have
     Gradle installed locally.
2. Let Gradle sync and download dependencies.
3. Connect your Android phone via USB with USB debugging enabled (or use
   `adb` over Wi-Fi), and click **Run**.
4. On first launch, fill in:
   - **Message** — e.g. "The baby is on the way! 🎉"
   - **Contacts** — one per line, `Name, Phone Number` (e.g. `Mom, 555-123-4567`)
5. Tap **Send to Everyone**, confirm the count, and grant the SMS permission
   when prompted (only needs to be granted once).

## Notes

- Each contact receives an individual text, not a group message — nobody
  sees anyone else's number or replies.
- Long messages are automatically split into multiple SMS parts.
- This app is for personal/sideloaded use only; it is not intended for the
  Play Store (Play policy restricts apps that request SMS permissions).
