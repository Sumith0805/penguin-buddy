# Penguin Buddy 🐧

A penguin that lives on your Windows desktop and makes sure busy people don't miss meals, water, meetings or calls. A planner (tasks, reminders, habits, focus timer, with a live 3D scene) is built in. It's one app, installed once.

Built with Electron 45 and plain HTML, CSS and JavaScript. The planner is built with Vite and Three.js.

## For people using it

1. Run **PenguinBuddySetup.exe**. If Windows says "Windows protected your PC", click **More info**, then **Run anyway**. (The app isn't code-signed yet.)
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
| 📚 **Focus** | Type what you're working on and start the timer. The penguin reads along, and cheers when you're done. |

### The penguin

| Action | What happens |
| --- | --- |
| Drag and drop | It falls and bounces like a ball, squashing on each bounce. Flick it to throw it: it bounces off the screen edges. |
| Click | It hops, shows hearts and sometimes says something. |
| Double-click | Opens Penguin Buddy (the planner). |
| Right-click | Add a reminder, "I just did…" (counts a habit), jokes, dance, pause reminders, hide, quit. |
| `Ctrl+Alt+N` | Add a reminder from anywhere. |
| `Ctrl+Alt+P` | Show or hide the penguin. |

On its own it waddles around, comes over to where you're working now and then, peeks in from the screen edges, yawns before napping at night and stretches when it wakes up.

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

### Updates

The app updates itself (it downloads in the background, then the penguin asks "Restart now?") once there is a place to publish releases. To turn this on, put the app on GitHub and add this to `package.json` under `build`:

```json
"publish": [{ "provider": "github", "owner": "YOUR-GITHUB-NAME", "repo": "penguin-buddy" }]
```

Then publish each version with `npx electron-builder --win nsis --publish always` (with a `GH_TOKEN` set). Bump `version` in `package.json` first. Until then, people update by running the new installer over the old one; their data is kept.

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
