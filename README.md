# Penguin Buddy 🐧

A penguin that lives on your Windows desktop and makes sure busy people don't miss meals, water, meetings or calls. A planner (tasks, reminders, habits, focus timer, with a live 3D scene) is built in. It's one app, installed once.

Built with Electron 45 and plain HTML, CSS and JavaScript. The planner is built with Vite and Three.js.

## For people using it

1. Download **PenguinBuddySetup.exe** from https://github.com/Sumith0805/penguin-buddy/releases/latest and run it. If Windows says "Windows protected your PC", click **More info**, then **Run anyway**. (The app isn't code-signed yet.)
2. A short welcome asks your name, your work hours, your lunch time and how often you want water reminders. Press **Let's go**.
3. That's it. The penguin walks on your taskbar and starts with Windows. Close the window whenever you like: the penguin keeps watch.

Whenever you want the planner back, click the penguin twice or click the tray icon.

### What it does for you

| | |
| --- | --- |
| 💧🍽️ **Everyday reminders** | Water, lunch, stretch breaks, wrap-up time and bedtime. They pop up on the penguin, and you press **Done** or **Snooze**. |
| 📞 **Meetings & calls** | Anything named like a meeting or call (meeting, call, standup, interview, appointment, Zoom, Teams…) gets a heads-up 10 minutes early. When it starts, the penguin drops into the middle of the screen you're using, and it nudges you every 90 seconds until you answer. It comes through even during quiet hours and pauses. |
| 📅 **Your calendar** | On the **Penguin** page, paste your calendar's private iCal link once (from Google, Outlook or iCloud; there are instructions on the page). Meetings then show up by themselves, with a **Join** button for Zoom, Teams and Meet. |
| ⚡ **Add from anywhere** | Press **Ctrl+Alt+N** in any app, or right-click the penguin, and type it like you'd say it: "Call Ravi at 3pm", "Lunch in 20 min", "Team meeting tomorrow 10am", "Remind me to pay rent friday". |
| 👋 **While you were away** | If you step away, everyday reminders wait. When you're back, one bubble lists what you missed. |
| ⌨️ **Never mid-sentence** | Water, lunch and other everyday reminders wait for a short pause in your typing (never more than 10 minutes). The penguin waves first, the bubble opens a minute later, and it chirps once if you haven't answered. Meetings and calls are always on time. |
| 🔇 **Meeting mode** | During a calendar meeting, or after you press **Join** / **On it**, the penguin sits quietly with an "in a meeting" sign and holds everyday reminders. Afterwards: "Meeting done! Water break?" |
| 📚 **Focus** | Type what you're working on and start the timer. The penguin reads along, and cheers when you're done. |

### The penguin

| Action | What happens |
| --- | --- |
| Drag and drop | It falls and bounces like a ball, squashing on each bounce. Flick it to throw it: it bounces off the screen edges. |
| Click | It hops, shows hearts and sometimes says something. |
| Rub the cursor over it | It blushes, closes its eyes happily and shows hearts. |
| Click it lots, fast | It gets dizzy, with spiral eyes and stars. |
| Double-click | Opens Penguin Buddy (the planner). |
| Right-click | Add a reminder, "I just did…" (counts a habit), jokes, dance, pause reminders, hide, quit. |
| `Ctrl+Alt+N` | Add a reminder from anywhere. |
| `Ctrl+Alt+P` | Show or hide the penguin. |

It acts out each reminder with a prop: a water bottle, a plate and fork for lunch, a ringing phone for calls, a laptop for meetings, dumbbells for stretch breaks and a clock for wrap-up time. Its eyes follow your cursor. It looks worried just before a meeting, thirsty and droopy when you're behind on water, perky when you're on track, sleepy late in the evening, and surprised when you drop it.

Every task you finish earns it a fish 🐟, and a little snowman ⛄ beside it grows with each task done today (it starts over each morning). Fifteen minutes after your "Wrap up" time it shows your day, for example "Today: 7/8 glasses 💧, lunch ✓, 3 meetings 📞, 5 tasks done ✅", then dances and takes a nap. You can also see it any time: right-click the penguin → Today's recap.

**Good days build something.** A good day means you drank most of your water (¾ of your goal) and either had lunch or finished a task. Each good day adds a block to the igloo next to the penguin (12 blocks finish it). Three good days in a row unlock a gold scarf ✨🧣. From four in a row an egg appears, and at seven it hatches into a baby penguin 🐣 that follows it around. Whatever it earns, it keeps. Right-click the penguin to see the igloo and your streak.

**Wardrobe:** the penguin wears nothing until you choose. Right-click it → Wardrobe (or Penguin settings) to pick a hat (Santa or party), a scarf (red, blue, green, or gold once unlocked), sunglasses and a nightcap for sleeping. Turn on "Dress up for seasons & birthday" if you'd like it to dress itself: Santa hat and scarf in December, sunglasses April to June, a party hat on your birthday.

**Voice (optional, off by default):** turn on "Say meetings and calls out loud" in Penguin settings, and the penguin says things like "Team standup is starting now" using your computer's voice.

Pick its **personality** (right-click → Personality, or Penguin settings): **Calm** sits more and talks less, **Playful** (the default) wanders, visits you and plays, **Focus** stays put and quiet. Reminders come in every mode.

On its own it waddles around, scratches its head, shakes off the snow, comes over to where you're working now and then, peeks in from the screen edges, yawns before napping at night and stretches when it wakes up.

**Penguin settings** (tray icon → Penguin settings) has the extras: custom image, roaming the whole screen, opacity, ground offset, quiet hours, shortcuts and more.

## Where data is stored

Everything stays on your computer, in `%APPDATA%\Penguin Buddy\`:

- the planner's tasks, reminders and habits (in the app's own storage)
- `settings.json` (the penguin's settings), `planner-link.json` (what the penguin has already shown), `calendar.json` (your calendar link and upcoming events)

Penguin Buddy only reads your calendar. It never changes it, and the link never leaves your computer.

## For developers

Requirements: Windows 10 or 11, and Node.js 22 or newer.

```powershell
cd Penguin-buddy
npm install
npm --prefix web install
npm start            # builds the planner, then runs the app
```

- `npm run start:fast` runs the app without rebuilding the planner.
- `npm run installer` builds the planner and `dist/PenguinBuddySetup.exe`.
- `cd web; npm run dev` runs the planner alone in a browser (it shows a sign-in screen there, because it is not on your own desktop app).

### Releasing a new version

Installed apps update themselves from GitHub Releases (https://github.com/Sumith0805/penguin-buddy/releases). The update downloads in the background and the penguin asks "Update ready, restart now?". If nobody answers, it installs itself the next time the laptop has been idle for 5 minutes (never during a meeting), or when the app restarts. Update activity is logged to `updates.log` in the data folder.

To publish an update:

1. Raise `version` in `package.json`, for example 1.0.1 to 1.0.2. Every release needs a new, higher number.
2. Commit your changes (`git add -A`, `git commit -m "1.0.2: what changed"`).
3. Run `npm run release`. It tags and pushes the commit, builds the app and uploads it as a new GitHub release, using your GitHub sign-in (`gh auth login`).


New users download PenguinBuddySetup.exe from the Releases page. Apps check for updates a minute after they start, then every 15 minutes, and whenever the laptop wakes up or is unlocked. To check right away: right-click the penguin (or the tray icon) → **Check for updates**, or use the **Version** card at the bottom of the Penguin page. The version you're using is shown there, at the top of the penguin's right-click menu, and in Penguin settings.

### Project files

```
main.js              main process: penguin movement, bubbles, alerts, tray, windows, quick add, updates
planner-link.js      turns the planner's reminders and tasks into penguin alerts (meetings get a heads-up)
calendar.js          reads iCal calendar links (time zones, repeating events, Join links)
preload.js           API for the penguin, quick-add and settings windows
planner-preload.js   API for the planner window
pet.html             the penguin: animations, bounce, speech bubble
quick.html           the Ctrl+Alt+N quick-add box
settings.html        Penguin settings
web/                 the planner (Vite). Built into web/dist and served inside the app from app://planner/
assets/penguin.png   the penguin sticker
```

Security: context isolation is on, Node integration is off, every window is sandboxed, and each has a strict Content-Security-Policy. Navigation and pop-ups are blocked, and the main process only accepts messages from its own windows. The app does not open any network port. It only goes online to read your calendar link (https only) and to check for updates.

### Not done yet

- **Code signing.** This needs a paid certificate. Without it, Windows shows the "protected your PC" warning.
- **Mac version.** It has to be built and signed on a Mac.
- **Phone alerts and sync between computers.** These need an online service.
