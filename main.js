'use strict';

const {
  app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, nativeTheme,
  globalShortcut, Notification, dialog, shell, powerMonitor, protocol, net
} = require('electron');
const path = require('path');
const fs = require('fs');
const { createPlannerLink, isMeeting } = require('./planner-link');
const { createCalendar } = require('./calendar');

const PROTOCOL = 'penguin-buddy';   // older builds registered penguin-buddy:// links; still handled if one arrives
const WEB_DIR = path.join(__dirname, 'web', 'dist');   // the planner, built by Vite
const PLANNER_URL = 'app://planner/index.html';
const PLANNER_PRELOAD = path.join(__dirname, 'planner-preload.js');

// The planner is served from app://planner/: a secure, private origin of its own (its own storage, no network server).
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// ============================================================================
// Constants
// ============================================================================
const APP_ID = 'com.penguinbuddy.app';
const PET_W = 260;
const PET_H = 230;
const TICK_MS = 33;            // movement engine (~30 fps)
const CHECK_MS = 10 * 1000;    // reminder scheduler
const DAILY_WINDOW_MIN = 120;  // a daily reminder can still fire up to 2h after its time
const ASSET_IMAGE = path.join(__dirname, 'assets', 'penguin.png');
const PRELOAD = path.join(__dirname, 'preload.js');
const USER_DIR = app.getPath('userData');
const SETTINGS_FILE = path.join(USER_DIR, 'settings.json');
const STATS_FILE = path.join(USER_DIR, 'stats.json');
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

// ============================================================================
// Things the penguin says
// ============================================================================
const LINES = {
  jokes: [
    'What do penguins wear on their heads? Ice caps! 🧢',
    'How does a penguin build its house? Igloos it together! 🏠',
    'What do you call a penguin in the desert? Lost. 🏜️',
    'Why are penguins great at parties? They always break the ice! 🎉',
    'What do penguins eat for lunch? Ice-burgers! 🍔',
    "What's a penguin's favorite salad? Iceberg lettuce! 🥬",
    "What's black and white and goes round and round? A penguin in a revolving door!",
    'Why do programmers prefer dark mode? Because light attracts bugs. 🐛',
    'I tried to catch fog yesterday. Mist. 🌫️',
    "I'm reading a book about anti-gravity. It's impossible to put down! 📖",
    'Why did the scarecrow win an award? He was outstanding in his field. 🌾',
    'What do you call a fish with no eyes? A fsh. 🐟',
    "Parallel lines have so much in common. Shame they'll never meet.",
    'Why did the penguin cross the road? To go with the floe. 🌊',
    "I'd tell you a joke about ice, but it might leave you cold. 🧊",
    'Why was the computer cold? It left its Windows open. 🪟'
  ],
  facts: [
    'Fun fact: Emperor penguins can dive deeper than 500 meters! 🌊',
    'Fun fact: Penguins can drink sea water. A special gland filters out the salt. 🧂',
    'Fun fact: A group of penguins in the water is called a raft. 🛶',
    'Fun fact: Gentoo penguins can swim at about 36 km/h! 💨',
    'Fun fact: Some penguins gift pebbles to their partner to build a nest. 💎',
    'Fun fact: Almost all penguins live in the Southern Hemisphere. 🌍',
    'Fun fact: Emperor penguin dads keep the egg warm on their feet for about two months. 🥚',
    'Fun fact: The little penguin is only about 33 cm tall. 🐧',
    'Fun fact: Our black-and-white look is camouflage called countershading. 🎨',
    'Fun fact: Penguins huddle and take turns standing on the cold outer edge. 🤝',
    'Fun fact: Penguins slide on their bellies. It\'s called tobogganing! 🛷',
    'Health fact: Even mild dehydration can make you feel tired and foggy. 💧',
    'Health fact: Looking away from the screen regularly helps reduce eye strain. 👀',
    'Health fact: A 10-minute walk can lift your mood. 🚶',
    'Health fact: Most adults need 7 to 9 hours of sleep. 😴',
    'Health fact: Reading before bed (on paper!) can help you wind down. 📖'
  ],
  compliments: [
    "You're doing great today! 🌟",
    'I like hanging out on your screen. 💙',
    'Your focus is impressive! 🎯',
    'Proud of you for taking care of yourself. 🫶',
    "You've got this! 💪",
    'Nice work so far. Keep it up! ✨',
    'You make this desktop a happier place. 🐧',
    'Remember: progress, not perfection. 🌱'
  ],
  motivation: [
    'Small steps every day add up to big things. 🪜',
    'Done is better than perfect. ✅',
    "Take a deep breath. You're doing fine. 🌬️",
    'One task at a time. 🧩',
    'Rest is productive too. 🛋️',
    'Future you will thank you! 🙌',
    'Drink water, stretch, and keep going! 💧'
  ],
  reactions: [
    'Hehe, that tickles! 😆',
    'Hi there! 👋',
    '*happy flapping* 🐧',
    'Pat pat! 💙',
    'Wanna be friends? 💙',
    'Weee! ✨',
    "I'm waddling as fast as I can! 💨",
    'Boop! 🐧',
    'Did you drink water today? 💧',
    'You found me! 🙈'
  ],
  petted: [
    'Hehe, that tickles! 💙',
    'Mmm, more please! 🥰',
    '*happy penguin noises* 🐧',
    "You're the best! 💖",
    'Best. Human. Ever. 💙'
  ],
  celebrate: [
    'Great job! 🎉',
    'Awesome! 🌟',
    'Yay, well done! 🥳',
    'You rock! 🤘',
    'Look at you go! 💪',
    'Proud of you! 💙'
  ]
};

// ============================================================================
// Defaults
// ============================================================================
const REMINDER_TEMPLATE = {
  id: '',
  emoji: '⏰',
  title: 'Reminder',
  type: 'interval',   // 'interval' | 'daily'
  every: 60,          // minutes (interval)
  at: '09:00',        // HH:MM (daily)
  from: '08:00',      // active window start (interval)
  to: '22:00',        // active window end (interval)
  days: ALL_DAYS,
  goal: 0,            // daily goal count, 0 = none
  enabled: true,
  messages: []
};

const DEFAULT_REMINDERS = [
  { id: 'water', emoji: '💧', title: 'Drink water', type: 'interval', every: 45, from: '08:00', to: '22:00', goal: 8, enabled: true,
    messages: ['Time for a glass of water!', 'Hydration check! Take a few sips.', 'Water break! Your brain will thank you.'] },
  { id: 'stretch', emoji: '🧘', title: 'Stretch break', type: 'interval', every: 60, from: '09:00', to: '21:00', enabled: true,
    messages: ['Stand up and stretch for a minute!', 'Roll your shoulders and stretch your neck.', 'Reach for the sky! 🙆'] },
  { id: 'eyes', emoji: '👀', title: 'Rest your eyes', type: 'interval', every: 30, from: '09:00', to: '22:00', enabled: true,
    messages: ['20-20-20: look at something 20 feet away for 20 seconds.', 'Blink a few times and look out the window.'] },
  { id: 'walk', emoji: '🚶', title: 'Move around', type: 'interval', every: 120, from: '09:00', to: '20:00', enabled: true,
    messages: ['Take a short walk. Even 5 minutes helps!', 'Time to move! Walk around for a bit.'] },
  { id: 'posture', emoji: '🪑', title: 'Posture check', type: 'interval', every: 50, from: '09:00', to: '21:00', enabled: false,
    messages: ['Sit up straight, shoulders relaxed.', 'Feet flat, back supported, screen at eye level.'] },
  { id: 'breathe', emoji: '🌬️', title: 'Deep breaths', type: 'interval', every: 90, from: '09:00', to: '21:00', enabled: false,
    messages: ['Breathe in for 4, hold for 4, out for 4. Repeat 3 times.'] },
  { id: 'meds', emoji: '💊', title: 'Medicine / vitamins', type: 'daily', at: '09:00', goal: 1, enabled: false,
    messages: ["Don't forget your medicine or vitamins!"] },
  { id: 'lunch', emoji: '🍎', title: 'Eat something healthy', type: 'daily', at: '13:00', enabled: false,
    messages: ['Lunch time! Grab something nourishing. 🥗'] },
  { id: 'reading', emoji: '📖', title: 'Read a book', type: 'daily', at: '20:30', goal: 1, enabled: true,
    messages: ['Reading time! Even 10 pages counts.', 'Cozy up with a book for a bit.'] },
  { id: 'sleep', emoji: '😴', title: 'Get ready for bed', type: 'daily', at: '23:00', enabled: true,
    messages: ['Time to wind down. Screens off soon!', 'Bedtime is near. Good sleep makes tomorrow better.'] }
].map((r) => ({ ...REMINDER_TEMPLATE, ...r, days: [...ALL_DAYS] }));

const HATS = ['none', 'santa', 'party'];
const SCARVES = ['none', 'red', 'blue', 'green', 'gold'];

const DEFAULTS = {
  version: 2,
  petName: 'Penny',
  general: {
    launchAtStartup: false,
    sound: true,
    notifications: false,       // also show Windows notifications (always used when pet is hidden)
    snoozeMinutes: 10,
    bubbleTimeoutMin: 3,        // reminder bubble auto-hides after N minutes
    skipWhenIdle: true,         // hold reminders while you're away
    idleMinutes: 5,
    smartTiming: true,          // everyday reminders wait for a pause in your typing (max 10 min)
    gentle: true,               // everyday reminders: wave first, then the bubble, then a chirp
    voice: false,               // say meetings and calls out loud
    birthday: '',               // 'MM-DD': a party hat that day
    shortcut: 'CommandOrControl+Alt+P',
    quickAddShortcut: 'CommandOrControl+Alt+N'
  },
  quietHours: { enabled: true, start: '23:30', end: '07:00' },
  pet: {
    visible: true,
    walking: true,
    roam: 'bottom',             // 'bottom' (walks on the taskbar) | 'free' (whole screen)
    speed: 3,                   // 1..5
    size: 58,                   // px height of the penguin (miniature by default)
    opacity: 1,
    facesLeft: false,           // set true if your image faces left
    gravity: true,
    sleepInQuietHours: true,
    groundOffset: 0,            // px; raise if your image has transparent padding at the bottom
    reactToClicks: true,
    personality: 'playful',     // 'calm' | 'playful' | 'focus'
    // What it wears: nothing until you choose. 'gold' scarf is unlocked by a 3-day streak.
    wardrobe: { hat: 'none', scarf: 'none', glasses: false, nightcap: false, seasonal: false },
    image: 'default',           // 'default' | 'custom'
    customImage: ''
  },
  fun: { chatterMinutes: 15, jokes: true, facts: true, compliments: true, motivation: true },
  reminders: DEFAULT_REMINDERS
};

// ============================================================================
// Utilities
// ============================================================================
const clone = (o) => JSON.parse(JSON.stringify(o));
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const nowMinutes = (d = new Date()) => d.getHours() * 60 + d.getMinutes();

function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Is `n` (minutes since midnight) inside [start, end)? Handles windows that wrap past midnight.
function inRange(n, start, end) {
  const s = toMin(start), e = toMin(end);
  if (s === e) return true;
  return s < e ? n >= s && n < e : n >= s || n < e;
}

function deepMerge(def, val) {
  if (Array.isArray(def)) return Array.isArray(val) ? clone(val) : clone(def);
  if (isObj(def)) {
    const out = {};
    for (const k of Object.keys(def)) out[k] = deepMerge(def[k], isObj(val) ? val[k] : undefined);
    return out;
  }
  return val === undefined || val === null || typeof val !== typeof def ? def : val;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      try { fs.copyFileSync(file, file + '.corrupt'); } catch { /* ignore */ }
      console.warn(`Could not read ${file}, using defaults:`, err.message);
    }
    return null;
  }
}

function writeJsonAtomic(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error(`Could not write ${file}:`, err.message);
  }
}

function pick(list, avoid) {
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  let v;
  do { v = list[Math.floor(Math.random() * list.length)]; } while (v === avoid);
  return v;
}

// ============================================================================
// Settings & stats
// ============================================================================
function normalizeReminder(raw, index) {
  const r = deepMerge(REMINDER_TEMPLATE, isObj(raw) ? raw : {});
  r.id = typeof r.id === 'string' && r.id.trim() ? r.id.trim().slice(0, 40) : `r${Date.now().toString(36)}${index}`;
  r.emoji = String(r.emoji).trim().slice(0, 8) || '⏰';
  r.title = String(r.title).trim().slice(0, 60) || 'Reminder';
  r.type = r.type === 'daily' ? 'daily' : 'interval';
  r.every = clamp(Math.round(Number(r.every) || 60), 1, 1440);
  r.goal = clamp(Math.round(Number(r.goal) || 0), 0, 50);
  for (const k of ['at', 'from', 'to']) if (!TIME_RE.test(r[k])) r[k] = REMINDER_TEMPLATE[k];
  r.days = [...new Set((Array.isArray(r.days) ? r.days : ALL_DAYS).map(Number).filter((d) => d >= 0 && d <= 6))].sort();
  r.messages = (Array.isArray(r.messages) ? r.messages : [])
    .map((m) => String(m).trim().slice(0, 200)).filter(Boolean).slice(0, 20);
  r.enabled = !!r.enabled;
  return r;
}

function normalizeSettings(raw) {
  const s = deepMerge(DEFAULTS, isObj(raw) ? raw : {});
  // v2 switched to a miniature, fully animated penguin: reset the old large size once.
  if (isObj(raw) && !(raw.version >= 2)) s.pet.size = DEFAULTS.pet.size;
  s.version = DEFAULTS.version;
  s.petName = String(s.petName).trim().slice(0, 30) || DEFAULTS.petName;
  const g = s.general;
  g.snoozeMinutes = clamp(Math.round(g.snoozeMinutes), 1, 240);
  g.bubbleTimeoutMin = clamp(Math.round(g.bubbleTimeoutMin), 1, 60);
  g.idleMinutes = clamp(Math.round(g.idleMinutes), 1, 60);
  g.shortcut = String(g.shortcut).trim().slice(0, 60);
  g.quickAddShortcut = String(g.quickAddShortcut).trim().slice(0, 60);
  g.birthday = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(g.birthday)) ? String(g.birthday) : '';
  const q = s.quietHours;
  if (!TIME_RE.test(q.start)) q.start = DEFAULTS.quietHours.start;
  if (!TIME_RE.test(q.end)) q.end = DEFAULTS.quietHours.end;
  const p = s.pet;
  p.roam = p.roam === 'free' ? 'free' : 'bottom';
  if (!['calm', 'playful', 'focus'].includes(p.personality)) p.personality = 'playful';
  const w = p.wardrobe;
  if (!HATS.includes(w.hat)) w.hat = 'none';
  if (!SCARVES.includes(w.scarf)) w.scarf = 'none';
  w.glasses = !!w.glasses; w.nightcap = !!w.nightcap; w.seasonal = !!w.seasonal;
  p.speed = clamp(Math.round(p.speed), 1, 5);
  p.size = clamp(Math.round(p.size), 36, 150);
  p.opacity = clamp(Number(p.opacity), 0.3, 1);
  p.groundOffset = clamp(Math.round(p.groundOffset), -60, 60);
  p.image = p.image === 'custom' ? 'custom' : 'default';
  p.customImage = path.basename(String(p.customImage || ''));
  s.fun.chatterMinutes = clamp(Math.round(s.fun.chatterMinutes), 0, 240);
  const ids = new Set();
  s.reminders = s.reminders.slice(0, 50).map(normalizeReminder).filter((r) => {
    if (ids.has(r.id)) return false;
    ids.add(r.id);
    return true;
  });
  return s;
}

let settings = normalizeSettings(readJson(SETTINGS_FILE));
let stats = (() => {
  const raw = readJson(STATS_FILE);
  const p = isObj(raw?.progress) ? raw.progress : {};
  return { days: isObj(raw?.days) ? raw.days : {}, fired: isObj(raw?.fired) ? raw.fired : {},
    // Earned for good: igloo blocks (one per good day), scarf (3-day streak), baby penguin (7-day streak).
    progress: { good: isObj(p.good) ? p.good : {}, blocks: Number(p.blocks) || 0, scarf: !!p.scarf, baby: !!p.baby } };
})();

function saveSettings() { writeJsonAtomic(SETTINGS_FILE, settings); }

let statsTimer = null;
function saveStatsSoon() {
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => writeJsonAtomic(STATS_FILE, stats), 500);
}
function flushStats() { clearTimeout(statsTimer); writeJsonAtomic(STATS_FILE, stats); }

function pruneStats() {
  const keep = new Set();
  const d = new Date();
  for (let i = 0; i < 60; i++) { keep.add(todayKey(d)); d.setDate(d.getDate() - 1); }
  for (const k of Object.keys(stats.days)) if (!keep.has(k)) delete stats.days[k];
  for (const k of Object.keys(stats.progress.good)) if (!keep.has(k)) delete stats.progress.good[k];
}

function getCount(id) { return stats.days[todayKey()]?.[id] || 0; }

function addCount(id, delta) {
  const k = todayKey();
  stats.days[k] = stats.days[k] || {};
  stats.days[k][id] = Math.max(0, (stats.days[k][id] || 0) + delta);
  pruneStats();
  saveStatsSoon();
  sendTo(settingsWin, 'stats:changed', stats);
  return stats.days[k][id];
}

// ============================================================================
// Windows, tray, icons
// ============================================================================
let petWin = null;
let settingsWin = null;
let plannerWin = null;
let quickWin = null;
let tray = null;
let appIcon = null;

function sendTo(win, channel, data) {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, data);
}

const isFrom = (event, win) => !!win && !win.isDestroyed() && event.sender === win.webContents;

function hardenWindow(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

// A small pixel-art penguin used for the tray when assets/penguin.png is missing.
function makeFallbackIcon() {
  const art = [
    '.....KKKKKK.....',
    '....KKKKKKKK....',
    '...KKWWKKWWKK...',
    '...KKWBKKWBKK...',
    '...KKKKOOKKKK...',
    '..KKKWOOOOWKKK..',
    '..KKWWWWWWWWKK..',
    '.KKKWWWWWWWWKKK.',
    '.KKWWWWWWWWWWKK.',
    '.KKWWWWWWWWWWKK.',
    '.KKWWWWWWWWWWKK.',
    '..KWWWWWWWWWWK..',
    '..KKWWWWWWWWKK..',
    '...KKWWWWWWKK...',
    '...OOO....OOO...',
    '................'
  ];
  const colors = { K: [31, 42, 68], W: [255, 255, 255], B: [0, 0, 0], O: [255, 159, 28] };
  const S = 2, N = 16 * S;
  const buf = Buffer.alloc(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const c = colors[(art[Math.floor(y / S)] || '')[Math.floor(x / S)]];
      if (!c) continue;
      const i = (y * N + x) * 4;
      buf[i] = c[2]; buf[i + 1] = c[1]; buf[i + 2] = c[0]; buf[i + 3] = 255; // BGRA
    }
  }
  return nativeImage.createFromBitmap(buf, { width: N, height: N, scaleFactor: 2 });
}

function loadAppIcon() {
  if (fs.existsSync(ASSET_IMAGE)) {
    const img = nativeImage.createFromPath(ASSET_IMAGE);
    if (!img.isEmpty()) return img;
  }
  return makeFallbackIcon();
}

const FALLBACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="220" viewBox="0 0 200 220">
<ellipse cx="70" cy="206" rx="24" ry="9" fill="#ff9f1c"/>
<ellipse cx="130" cy="206" rx="24" ry="9" fill="#ff9f1c"/>
<ellipse cx="40" cy="128" rx="15" ry="46" fill="#1f2a44" transform="rotate(22 40 128)"/>
<ellipse cx="160" cy="128" rx="15" ry="46" fill="#1f2a44" transform="rotate(-22 160 128)"/>
<ellipse cx="100" cy="122" rx="66" ry="84" fill="#1f2a44"/>
<ellipse cx="100" cy="140" rx="48" ry="62" fill="#ffffff"/>
<ellipse cx="100" cy="70" rx="54" ry="46" fill="#1f2a44"/>
<ellipse cx="80" cy="76" rx="19" ry="21" fill="#ffffff"/>
<ellipse cx="120" cy="76" rx="19" ry="21" fill="#ffffff"/>
<circle cx="83" cy="78" r="8" fill="#1f2a44"/><circle cx="117" cy="78" r="8" fill="#1f2a44"/>
<circle cx="86" cy="74" r="3" fill="#fff"/><circle cx="120" cy="74" r="3" fill="#fff"/>
<ellipse cx="66" cy="98" rx="8" ry="5" fill="#ff8fab" opacity=".7"/>
<ellipse cx="134" cy="98" rx="8" ry="5" fill="#ff8fab" opacity=".7"/>
<path d="M88 92 Q100 110 112 92 Q100 86 88 92Z" fill="#ff9f1c"/>
</svg>`;

function customImagePath() {
  if (settings.pet.image !== 'custom' || !settings.pet.customImage) return null;
  const p = path.join(USER_DIR, settings.pet.customImage);
  return fs.existsSync(p) ? p : null;
}

// Returns { src, rig }. `rig` is true unless a custom image is used; then pet.html draws the animated vector penguin.
function getPetImage() {
  const mimes = { '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
  for (const p of [customImagePath(), ASSET_IMAGE]) {
    if (!p) continue;
    try {
      const mime = mimes[path.extname(p).toLowerCase()] || 'image/png';
      return { src: `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`, rig: p !== customImagePath() };
    } catch { /* try next */ }
  }
  return { src: `data:image/svg+xml;base64,${Buffer.from(FALLBACK_SVG).toString('base64')}`, rig: true };
}

function createPetWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  pet.x = Math.round(wa.x + rand(0.2, 0.8) * (wa.width - PET_W));
  pet.y = groundY(wa);

  petWin = new BrowserWindow({
    x: pet.x, y: pet.y, width: PET_W, height: PET_H,
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    title: 'Penguin Buddy',
    icon: appIcon,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false
    }
  });
  hardenWindow(petWin);
  petWin.setAlwaysOnTop(true, 'screen-saver');
  petWin.setVisibleOnAllWorkspaces(true);
  petWin.setIgnoreMouseEvents(true, { forward: true });
  petWin.loadFile(path.join(__dirname, 'pet.html'));

  petWin.once('ready-to-show', () => { if (settings.pet.visible) petWin.showInactive(); });
  // Alt+F4 on the pet hides it instead of destroying it.
  petWin.on('close', (e) => {
    if (!app.isQuitting) { e.preventDefault(); setPetVisible(false); }
  });
}

function openSettings(tab) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    if (tab) sendTo(settingsWin, 'settings:goto', tab);
    return;
  }
  settingsWin = new BrowserWindow({
    width: 900, height: 700, minWidth: 740, minHeight: 540,
    title: 'Penguin Buddy Settings',
    icon: appIcon,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141c27' : '#f3f7fb',
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  settingsWin.setMenu(null);
  hardenWindow(settingsWin);
  settingsWin.loadFile(path.join(__dirname, 'settings.html'), tab ? { hash: tab } : undefined);
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => { settingsWin = null; });
}

// ============================================================================
// Planner window (the app's main window)
// ============================================================================
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const PLANNER_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function registerAppProtocol() {
  protocol.handle('app', async (req) => {
    try {
      const url = new URL(req.url);
      if (url.host !== 'planner') return new Response('Not found', { status: 404 });
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
      const file = path.resolve(WEB_DIR, rel);
      if (file !== WEB_DIR && !file.startsWith(WEB_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
      const body = await fs.promises.readFile(file);
      return new Response(body, { headers: {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Security-Policy': PLANNER_CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache'
      } });
    } catch { return new Response('Not found', { status: 404 }); }
  });
}

let plannerReady = false;
const plannerOutbox = [];   // messages for the planner before it has loaded
function sendPlanner(channel, data) {
  if (plannerReady && plannerWin && !plannerWin.isDestroyed()) sendTo(plannerWin, channel, data);
  else if (channel !== 'planner:poke' && channel !== 'planner:calendar') plannerOutbox.push([channel, data]);
}

function createPlannerWindow(show) {
  plannerReady = false;
  const wa = screen.getPrimaryDisplay().workArea;
  plannerWin = new BrowserWindow({
    width: Math.min(1320, wa.width - 60), height: Math.min(860, wa.height - 40), minWidth: 900, minHeight: 600,
    title: 'Penguin Buddy', icon: appIcon, show: false, autoHideMenuBar: true, backgroundColor: '#050b1a',
    webPreferences: { preload: PLANNER_PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  plannerWin.setMenu(null);
  plannerWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Only the planner itself may load here (hash routes are not navigations).
  plannerWin.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://planner/')) e.preventDefault(); });
  plannerWin.webContents.on('render-process-gone', () => { plannerReady = false; });
  plannerWin.loadURL(PLANNER_URL);
  if (show) plannerWin.once('ready-to-show', () => { plannerWin.show(); plannerWin.focus(); });
  // Closing hides it: it keeps your timers and data in step with the penguin, using no CPU while hidden.
  plannerWin.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); plannerWin.hide(); } });
  plannerWin.on('closed', () => { plannerWin = null; plannerReady = false; });
}

function openPlanner(route) {
  if (!plannerWin || plannerWin.isDestroyed()) createPlannerWindow(true);
  else {
    if (plannerWin.isMinimized()) plannerWin.restore();
    plannerWin.show();
    plannerWin.focus();
  }
  if (route) sendPlanner('planner:navigate', route);
}

// ---------- quick add: a small box from anywhere (hotkey, tray or the penguin) ----------
function openQuickAdd() {
  if (quickWin && !quickWin.isDestroyed()) { quickWin.show(); quickWin.focus(); return; }
  const c = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(c).workArea;
  const W = 560, H = 196;
  quickWin = new BrowserWindow({
    width: W, height: H, x: Math.round(wa.x + (wa.width - W) / 2), y: Math.round(wa.y + wa.height * 0.22),
    frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, transparent: true, backgroundColor: '#00000000', hasShadow: false, show: false,
    title: 'Add a reminder', icon: appIcon,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  hardenWindow(quickWin);
  quickWin.setAlwaysOnTop(true, 'pop-up-menu');
  quickWin.loadFile(path.join(__dirname, 'quick.html'));
  quickWin.once('ready-to-show', () => { quickWin.show(); quickWin.focus(); });
  quickWin.on('blur', () => { if (quickWin && !quickWin.isDestroyed()) quickWin.close(); });
  quickWin.on('closed', () => { quickWin = null; });
  // Make sure the planner is running to receive it.
  if (!plannerWin || plannerWin.isDestroyed()) createPlannerWindow(false);
}

function setPetVisible(visible) {
  settings.pet.visible = !!visible;
  saveSettings();
  if (petWin && !petWin.isDestroyed()) {
    if (visible) { petWin.showInactive(); petWin.setAlwaysOnTop(true, 'screen-saver'); ensureOnScreen(); }
    else petWin.hide();
  }
  broadcastSettings();
  refreshTray();
}

function setWalking(on) {
  settings.pet.walking = !!on;
  saveSettings();
  broadcastSettings();
  refreshTray();
}

function broadcastSettings() {
  sendTo(petWin, 'settings:changed', settings);
  sendTo(settingsWin, 'settings:changed', settings);
}

function pauseSubmenu() {
  const paused = isPaused();
  return [
    { label: 'For 30 minutes', click: () => pauseFor(30) },
    { label: 'For 1 hour', click: () => pauseFor(60) },
    { label: 'For 2 hours', click: () => pauseFor(120) },
    { label: 'Until I resume', click: () => pauseFor(-1) },
    { type: 'separator' },
    { label: 'Resume reminders', enabled: paused, click: resume }
  ];
}

function refreshTray() {
  if (!tray) return;
  const paused = isPaused();
  tray.setToolTip(`Penguin Buddy: ${settings.petName}${paused ? ' (reminders paused)' : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `🐧 ${settings.petName}`, enabled: false },
    ...(updateReady ? [{ label: `⬆️ Restart to update (v${updateReady})`, click: installUpdate }, { type: 'separator' }] : []),
    { label: 'Open Penguin Buddy', click: () => openPlanner() },
    { label: `Add a reminder…${settings.general.quickAddShortcut ? '   (' + settings.general.quickAddShortcut.replace('CommandOrControl', 'Ctrl') + ')' : ''}`, click: openQuickAdd },
    { type: 'separator' },
    { label: 'Show penguin', type: 'checkbox', checked: settings.pet.visible, click: (i) => setPetVisible(i.checked) },
    { label: 'Walk around', type: 'checkbox', checked: settings.pet.walking, click: (i) => setWalking(i.checked) },
    { label: 'Bring penguin here', click: bringPetHere },
    { type: 'separator' },
    { label: paused ? `Reminders paused${pausedUntil === Infinity ? '' : ' until ' + fmtTime(pausedUntil)}` : 'Pause reminders', submenu: pauseSubmenu() },
    { label: 'Penguin settings…', click: () => openSettings('pet') },
    { label: updateReady ? `Update v${updateReady} ready` : `Check for updates  (v${app.getVersion()})`, enabled: !updateReady, click: () => checkForUpdates(true) },
    { type: 'separator' },
    { label: 'Quit Penguin Buddy', click: quitApp }
  ]));
}

function createTray() {
  const img = appIcon.resize({ width: 32, quality: 'best' });
  tray = new Tray(img);
  tray.on('click', () => openPlanner());
  tray.on('double-click', () => setPetVisible(true));
  refreshTray();
}

function fmtTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// ============================================================================
// Movement engine
// ============================================================================
const pet = {
  x: 0, y: 0, vx: 0, vy: 0,
  trail: [],             // recent cursor positions while dragging, to throw the penguin
  mode: 'idle', until: 0, dir: -1, act: '',
  target: null,
  hovered: false,
  dragging: false, dragOff: { x: 0, y: 0 },
  wakeUntil: 0,
  studyUntil: 0,         // focus session from the planner: keep reading along
  oneAct: false,         // a short act (yawn, stretch) that plays to the end
  peekUntil: 0,          // peeking in from the screen edge
  lastBounds: '',
  lastSent: '',
  topTick: 0,
  face: '',              // expression: '' | 'sleepy' | 'worried' | 'thirsty' | 'perky'
  mood: '',              // from your day: 'thirsty' (behind on water) | 'perky' (on track)
  meeting: false,        // in a meeting: quiet, with a little sign
  worryUntil: 0,         // a meeting starts soon
  napAt: 0, napUntil: 0, // a short nap after the end-of-day recap
  snow: -1,              // snowman stage (tasks done today, 0..5)
  wear: '',              // outfit: 'scarf', 'santa', 'party', 'shades', 'nightcap' (space separated)
  scarf: '',             // scarf colour
  family: '',            // what stands beside it: igloo blocks, egg or baby
  clicks: [],            // recent clicks: too many and it gets dizzy
  lookKey: ''
};

const ONE_SHOT = new Set(['land', 'jump', 'dance', 'happy', 'alert', 'look']);

function workAreaFor(x, y) {
  return screen.getDisplayNearestPoint({ x: Math.round(x + PET_W / 2), y: Math.round(y + PET_H / 2) }).workArea;
}
function groundY(wa) { return wa.y + wa.height - PET_H + settings.pet.groundOffset; }
function limits(wa) {
  // The penguin is much narrower than the window, so let the window overhang the screen edge.
  const slack = Math.max(0, (PET_W - settings.pet.size * 1.1) / 2 - 2);
  return { minX: wa.x - slack, maxX: wa.x + wa.width - PET_W + slack, minY: wa.y - 40, maxY: groundY(wa) };
}
// px per tick. Matches pet.html's --step so the planted foot never slides.
const speedPx = () => settings.pet.size * (0.15 + 0.08 * settings.pet.speed) * (TICK_MS / 1000);

function sendState(force) {
  const key = `${pet.mode}|${pet.dir}|${pet.act}|${pet.face}|${pet.meeting}|${pet.wear}|${pet.scarf}`;
  if (!force && key === pet.lastSent) return;
  pet.lastSent = key;
  sendTo(petWin, 'pet:state', { mode: pet.mode, dir: pet.dir, act: pet.act, face: pet.face, meeting: pet.meeting, wear: pet.wear, scarf: pet.scarf });
}

function setMode(mode, ms) {
  pet.mode = mode;
  pet.until = Date.now() + ms;
  if (mode !== 'walk') pet.target = null;
  sendState();
}

function moveTo(x, y) {
  pet.x = x; pet.y = y;
  const rx = Math.round(x), ry = Math.round(y);
  const key = `${rx},${ry}`;
  if (key === pet.lastBounds || !petWin || petWin.isDestroyed()) return;
  pet.lastBounds = key;
  // setBounds (not setPosition) keeps the size fixed when crossing monitors with different DPI.
  petWin.setBounds({ x: rx, y: ry, width: PET_W, height: PET_H });
}

// ---------- bouncing like a ball after a drop or throw ----------
const GRAVITY = 1.6;        // px per tick²
const FLOOR_BOUNCE = 0.62;  // how much speed survives hitting the taskbar
const WALL_BOUNCE = 0.7;
const MAX_SPEED = 55;

function startBounce(vx, vy) {
  pet.vx = clamp(vx, -MAX_SPEED, MAX_SPEED);
  pet.vy = clamp(vy, -MAX_SPEED, MAX_SPEED);
  if (Math.abs(pet.vx) > 1) pet.dir = pet.vx > 0 ? 1 : -1;
  setMode('fall', 20000);
}

function bounceStep(b) {
  pet.vy = Math.min(pet.vy + GRAVITY, MAX_SPEED);
  pet.vx *= 0.992;                       // a little air drag
  let nx = pet.x + pet.vx, ny = pet.y + pet.vy;

  // Screen edges: bounce off the sides and the top.
  if (nx < b.minX || nx > b.maxX) {
    nx = clamp(nx, b.minX, b.maxX);
    const hit = Math.abs(pet.vx);
    pet.vx = -pet.vx * WALL_BOUNCE;
    if (hit > 6) sendTo(petWin, 'pet:effect', { type: 'squash', side: true, power: Math.min(1, hit / 35) });
  }
  if (ny < b.minY) { ny = b.minY; pet.vy = Math.abs(pet.vy) * 0.5; }
  if (Math.abs(pet.vx) > 1.5) {
    const d = pet.vx > 0 ? 1 : -1;
    if (d !== pet.dir) { pet.dir = d; sendState(true); }
  }

  // The floor (taskbar): bounce back up, a little lower each time.
  if (ny >= b.maxY) {
    ny = b.maxY;
    const hit = pet.vy;
    if (hit > 5) {
      pet.vy = -hit * FLOOR_BOUNCE;
      pet.vx *= 0.8;                     // friction on contact
      sendTo(petWin, 'pet:effect', { type: 'squash', power: Math.min(1, hit / 40), sound: !!settings.general.sound });
      moveTo(nx, ny);
      return;
    }
    // Too slow to bounce again: roll to a stop, then settle.
    pet.vy = 0;
    pet.vx *= 0.75;
    if (Math.abs(pet.vx) > 0.8) { moveTo(nx, ny); return; }
    pet.vx = 0;
    moveTo(nx, ny);
    setMode('land', 450);
    return;
  }
  moveTo(nx, ny);
}

/** How fast the cursor was moving just before the drop, in px per tick. */
function throwVelocity() {
  const now = Date.now();
  const recent = pet.trail.filter((p) => now - p.t < 110);
  pet.trail = [];
  if (recent.length < 2) return { vx: 0, vy: 0 };
  const a = recent[0], z = recent[recent.length - 1];
  const ticks = Math.max(1, (z.t - a.t) / TICK_MS);
  return { vx: (z.x - a.x) / ticks, vy: (z.y - a.y) / ticks };
}

function reminderShowing() { return !!(current && (current.kind === 'reminder' || current.kind === 'ask')); }

function startWander() {
  if (Math.random() < 0.4) pet.dir = -pet.dir;
  if (settings.pet.roam === 'free') {
    const b = limits(workAreaFor(pet.x, pet.y));
    pet.target = { x: rand(b.minX, b.maxX), y: rand(b.minY, b.maxY) };
    pet.dir = pet.target.x >= pet.x ? 1 : -1;
  }
  setMode('walk', rand(3000, 9000));
}

function chooseNext(blocked) {
  if (blocked) { setMode('idle', 1200); return; }
  const r = Math.random();
  const p = settings.pet.personality;
  if (p === 'focus') {            // stays put and keeps you company quietly
    if (r < 0.6) setMode('sit', rand(8000, 20000));
    else if (r < 0.88) setMode('idle', rand(4000, 9000));
    else setMode('look', 2600);
    return;
  }
  if (p === 'calm') {             // sits more, wanders a little, no wild moves
    if (r < 0.25) startWander();
    else if (r < 0.55) setMode('idle', rand(3000, 7000));
    else if (r < 0.86) setMode('sit', rand(6000, 14000));
    else if (r < 0.95) setMode('look', 2600);
    else fidget();
    return;
  }
  // Now and then, come over to where you're working.
  if (r < 0.07 && visitCursor()) return;
  if (r < 0.5) startWander();
  else if (r < 0.72) setMode('idle', rand(2000, 6000));
  else if (r < 0.84) setMode('sit', rand(4000, 10000));
  else if (r < 0.88) setMode('look', 2600);
  else if (r < 0.94) fidget();
  else if (r < 0.97) { setMode('dance', 2600); sendTo(petWin, 'pet:effect', { type: 'notes' }); }
  else setMode('jump', 900);
}

// Little fidgets now and then: a head scratch, or shaking off the snow.
function fidget() {
  if (Math.random() < 0.5) { setMode('scratch', 1800); return; }
  setMode('shake', 1100);
  sendTo(petWin, 'pet:effect', { type: 'snow' });
}

// The eyes follow your cursor (sent ~10 times a second, only when the direction changes).
function sendLook() {
  if (pet.mode === 'sleep') return;
  const c = screen.getCursorScreenPoint();
  const ex = pet.x + PET_W / 2, ey = pet.y + PET_H - 6 - settings.pet.size * 0.6;
  const dx = c.x - ex, dy = c.y - ey, d = Math.hypot(dx, dy) || 1;
  const k = Math.min(1, d / 120);
  const lx = Math.round((dx / d) * k * 10) / 10, ly = Math.round((dy / d) * k * 10) / 10;
  const key = lx + ',' + ly;
  if (key === pet.lookKey) return;
  pet.lookKey = key;
  sendTo(petWin, 'pet:effect', { type: 'look', x: lx, y: ly });
}

function visitCursor() {
  const c = screen.getCursorScreenPoint();
  const wa = workAreaFor(pet.x, pet.y);
  if (c.x < wa.x || c.x > wa.x + wa.width || c.y < wa.y || c.y > wa.y + wa.height) return false;
  const b = limits(wa);
  const x = clamp(c.x - PET_W / 2, b.minX, b.maxX);
  if (Math.abs(x - pet.x) < 60) return false;
  const y = settings.pet.roam === 'free' ? clamp(c.y + 40, b.minY, b.maxY) : pet.y;
  pet.dir = x >= pet.x ? 1 : -1;
  setMode('walk', 20000);
  pet.target = { x, y, visit: true };
  return true;
}

// At a screen edge, sometimes hide halfway and peek back in.
function startPeek(side, b) {
  const off = settings.pet.size * 0.55;
  pet.peekUntil = Date.now() + 2600;
  pet.dir = side < 0 ? 1 : -1;            // face into the screen
  moveTo(side < 0 ? b.minX - off : b.maxX + off, pet.y);
  setMode('look', 2600);
}

function tick() {
  if (!petWin || petWin.isDestroyed() || !petWin.isVisible()) return;
  const now = Date.now();

  // Windows sometimes drops the topmost flag (e.g. after clicking the taskbar); re-assert every ~5s.
  if (++pet.topTick % 150 === 0) petWin.setAlwaysOnTop(true, 'screen-saver');
  if (pet.topTick % 3 === 0) sendLook();

  if (pet.dragging) {
    const c = screen.getCursorScreenPoint();
    moveTo(c.x - pet.dragOff.x, c.y - pet.dragOff.y);
    pet.trail.push({ t: now, x: pet.x, y: pet.y });
    if (pet.trail.length > 8) pet.trail.shift();
    return;
  }

  const b = limits(workAreaFor(pet.x, pet.y));

  if (pet.mode === 'fall') { bounceStep(b); return; }

  // Keep inside the screen (handles resolution / taskbar changes). Peeking is allowed past the edge.
  if (pet.peekUntil > now) return;
  if (pet.peekUntil) { pet.peekUntil = 0; setMode('walk', rand(2500, 5000)); }
  const cx = clamp(pet.x, b.minX, b.maxX), cy = clamp(pet.y, b.minY, b.maxY);
  if (cx !== pet.x || cy !== pet.y) moveTo(cx, cy);

  // Fall back to the taskbar if we're floating in bottom mode.
  if (settings.pet.roam === 'bottom' && settings.pet.gravity && pet.y < b.maxY - 1) {
    startBounce(0, 0);
    return;
  }

  const napping = now >= pet.napAt && now < pet.napUntil;
  const sleepy = ((settings.pet.sleepInQuietHours && inQuietHours()) || napping) && now > pet.wakeUntil && !reminderShowing();
  if (sleepy) {
    if (pet.mode === 'sleep') return;
    // A big yawn first, then off to sleep.
    if (pet.mode === 'act' && pet.act === 'yawn' && pet.oneAct) { if (now >= pet.until) { pet.oneAct = false; setMode('sleep', 60000); } return; }
    pet.act = 'yawn'; pet.oneAct = true; setMode('act', 2600);
    return;
  }
  // Waking up: a good stretch.
  if (pet.mode === 'sleep') { pet.act = 'stretch'; pet.oneAct = true; setMode('act', 2200); return; }
  if (pet.mode === 'act' && pet.oneAct && !reminderShowing()) {
    if (now < pet.until) return;
    pet.oneAct = false;
    setMode('idle', 800);
  }

  if (reminderShowing()) {
    if (pet.mode !== 'act' && now >= pet.until) setMode('act', 600000);
    return;
  }
  // Planner focus session: the penguin sits and studies with you.
  if (pet.studyUntil > now) {
    if (pet.mode !== 'act' || pet.act !== 'read') { pet.act = 'read'; setMode('act', pet.studyUntil - now); }
    return;
  }
  // In a meeting: sit quietly with the little sign, no wandering.
  if (pet.meeting) {
    if (pet.mode === 'act' || pet.mode === 'walk' || (pet.mode !== 'sit' && now >= pet.until)) setMode('sit', 600000);
    return;
  }
  if (pet.mode === 'act') setMode('idle', 800);

  const blocked = pet.hovered || !settings.pet.walking;

  if (pet.mode === 'walk') {
    if (blocked) {
      setMode('idle', 1200);
    } else if (pet.target) {
      const dx = pet.target.x - pet.x, dy = pet.target.y - pet.y;
      const dist = Math.hypot(dx, dy), sp = speedPx();
      if (dist <= sp) { const visit = pet.target.visit; moveTo(pet.target.x, pet.target.y); if (visit) setMode('look', 2600); else setMode('idle', rand(1500, 4000)); }
      else {
        const dir = dx >= 0 ? 1 : -1;
        if (dir !== pet.dir && Math.abs(dx) > 2) { pet.dir = dir; sendState(); }
        moveTo(pet.x + (dx / dist) * sp, pet.y + (dy / dist) * sp);
      }
    } else {
      let nx = pet.x + pet.dir * speedPx();
      if (nx <= b.minX || nx >= b.maxX) {
        const side = nx <= b.minX ? -1 : 1;
        if (Math.random() < 0.3) { startPeek(side, b); return; }
        nx = side < 0 ? b.minX : b.maxX; pet.dir = -side; sendState();
      }
      moveTo(nx, pet.y);
    }
  }

  if (now >= pet.until) chooseNext(blocked);
}

function ensureOnScreen() {
  const cx = pet.x + PET_W / 2, cy = pet.y + PET_H / 2;
  const ok = screen.getAllDisplays().some((d) => {
    const r = d.bounds;
    return cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height;
  });
  if (!ok) {
    const wa = screen.getPrimaryDisplay().workArea;
    moveTo(wa.x + (wa.width - PET_W) / 2, groundY(wa));
  }
}

function bringPetHere() {
  if (!settings.pet.visible) setPetVisible(true);
  const c = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(c).workArea;
  const b = limits(wa);
  const y = settings.pet.roam === 'free' ? clamp(c.y - PET_H + 30, b.minY, b.maxY) : b.maxY;
  moveTo(clamp(c.x - PET_W / 2, b.minX, b.maxX), y);
  pet.wakeUntil = Date.now() + 60 * 1000;
  setMode('jump', 900);
  sendTo(petWin, 'pet:effect', { type: 'hearts' });
}

// ============================================================================
// Speech bubble & reminders
// ============================================================================
let current = null;          // bubble currently on screen
let bubbleTimer = null;
let nudgeTimer = null;       // urgent alerts nudge again until answered
const awayItems = [];        // reminders that came up while you were away
let awayShown = [];
const queue = [];            // reminder ids waiting to be shown
const nextDue = {};          // interval reminder id -> timestamp
const scheduledEvery = {};   // interval reminder id -> minutes used to schedule
const snoozeUntil = {};      // reminder id -> timestamp
let pausedUntil = 0;         // 0 = active, Infinity = until resumed
let nextChatterAt = 0;
let chatterBasis = -1;
let lastLine = '';

const isPaused = () => pausedUntil > Date.now();

function inQuietHours(d = new Date()) {
  const q = settings.quietHours;
  return q.enabled && q.start !== q.end && inRange(nowMinutes(d), q.start, q.end);
}

function statusPayload() {
  return { pausedUntil: isPaused() ? (pausedUntil === Infinity ? -1 : pausedUntil) : 0, quiet: inQuietHours() };
}
function broadcastStatus() { sendTo(settingsWin, 'app:status', statusPayload()); refreshTray(); }

function pauseFor(minutes) {
  pausedUntil = minutes < 0 ? Infinity : Date.now() + minutes * 60 * 1000;
  queue.length = 0;
  if (reminderShowing()) hideBubble();
  say(minutes < 0 ? "Okay, reminders paused. I'll be here! 🐧" : `Reminders paused for ${minutes} minutes. 🤫`, 4000);
  broadcastStatus();
}

function resume() {
  pausedUntil = 0;
  rescheduleAll();
  say('Reminders are back on! 💪', 3500);
  broadcastStatus();
}

function rescheduleAll() {
  const t = Date.now();
  for (const r of settings.reminders) {
    if (r.type === 'interval') { nextDue[r.id] = t + r.every * 60000; scheduledEvery[r.id] = r.every; }
  }
}

function sendBubble() {
  if (current && !current.waving) { sendTo(petWin, 'pet:bubble', current); return; }
  sendTo(petWin, 'pet:bubble-hide');
  if (current?.waving) sendTo(petWin, 'pet:effect', { type: 'badge', emoji: current.emoji });
}

function showBubble(bubble, ms) {
  current = bubble;
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(onBubbleTimeout, ms);
  sendBubble();
}

function hideBubble() {
  current = null;
  clearTimeout(bubbleTimer);
  clearInterval(nudgeTimer);
  sendBubble();
}

function onBubbleTimeout() {
  const was = current;
  hideBubble();
  if (was && was.kind === 'ask') { answerAsk(false); setTimeout(pump, 1200); return; }
  if (was && was.kind === 'reminder') {
    if (['away', 'update', 'recap'].includes(was.id)) { setTimeout(pump, 1200); return; }
    plannerItems.delete(was.id);
    const r = settings.reminders.find((x) => x.id === was.id);
    if (r && r.type === 'interval') nextDue[r.id] = Date.now() + r.every * 60000;
    setTimeout(pump, 1500);
  }
}

// Show a chat line. Never interrupts a reminder unless forced.
function say(text, ms, opts = {}) {
  if (!text) return false;
  if (reminderShowing() && !opts.force) return false;
  const duration = ms || clamp(2500 + text.length * 60, 3500, 9000);
  showBubble({ kind: 'chat', id: 'chat', text }, duration);
  return true;
}

function randomLine(kind) {
  const f = settings.fun;
  const pools = kind ? [LINES[kind] || []]
    : [f.jokes && LINES.jokes, f.facts && LINES.facts, f.compliments && LINES.compliments, f.motivation && LINES.motivation].filter(Boolean);
  if (!pools.length) return '';
  const line = pick(pools[Math.floor(Math.random() * pools.length)], lastLine);
  lastLine = line;
  return line;
}

function greeting() {
  const h = new Date().getHours();
  const name = settings.petName;
  if (h < 5) return `It's late! ${name} thinks you should sleep soon. 🌙`;
  if (h < 12) return `Good morning! ${name} is here to keep you company. ☀️`;
  if (h < 17) return `Good afternoon! ${name} reporting for duty. 🐧`;
  if (h < 21) return `Good evening! ${name} is here. 🌆`;
  return `Hi! ${name} here. Don't stay up too late! 🌙`;
}

function enqueue(id) {
  if (current?.kind === 'reminder' && current.id === id) return;
  if (queue.includes(id)) return;
  queue.push(id);
  pump();
}

function pump() {
  if (reminderShowing() || !queue.length) return;
  const id = queue.shift();
  if (plannerItems.has(id)) { showReminder(plannerItems.get(id)); return; }
  const r = settings.reminders.find((x) => x.id === id);
  if (!r) { pump(); return; }
  showReminder(r);
}

function progressFor(r) {
  return r.goal > 0 ? { count: getCount(r.id), goal: r.goal } : null;
}

function bubbleButtons(r) {
  const join = r.join ? [{ action: 'join', label: 'Join', primary: true }] : [];
  if (r.pre) return [...join, { action: 'ok', label: 'Got it', primary: !r.join }];
  if (r.urgent) return [...join, { action: 'done', label: r.kind === 'task' ? 'Done ✓' : 'On it ✓', primary: !r.join }, { action: 'snooze', label: '5 min' }];
  return undefined;   // the usual Done / Snooze
}

const WAVE_MS = 60 * 1000;      // gentle: wave this long before the bubble opens
const NUDGE_MS = 60 * 1000;     // ...then chirp and hop once if it is still unanswered

function showReminder(r) {
  const text = pick(r.messages.length ? r.messages : [r.title]);
  const urgent = !!r.urgent;
  const ms = urgent ? 20 * 60000 : settings.general.bubbleTimeoutMin * 60000;
  const petHidden = !settings.pet.visible || !petWin || !petWin.isVisible();
  const bubble = { kind: 'reminder', id: r.id, emoji: r.emoji, title: r.title, text, progress: progressFor(r), urgent, heads: !!r.pre,
    buttons: bubbleButtons(r), snoozeMinutes: settings.general.snoozeMinutes,
    notice: { title: `${r.emoji} ${r.title}`, body: text + (r.goal > 0 ? `  (${getCount(r.id)}/${r.goal} today)` : ''), force: petHidden || urgent } };
  // Everyday reminders start gently: the penguin waves with the right prop and a small badge; the bubble follows.
  const gentle = !urgent && !r.pre && settings.general.gentle && !petHidden;
  if (gentle) {
    current = { ...bubble, waving: true };
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(presentReminder, WAVE_MS);
    sendBubble();
  } else {
    showBubble({ ...bubble, shownAt: Date.now() }, ms);
    notify(bubble.notice);
  }
  pet.wakeUntil = Date.now() + (urgent ? ms : WAVE_MS + 30 * 1000);
  pet.act = urgent || r.pre ? meetingAct(r) : actFor(r);
  pet.oneAct = false;
  setMode('act', ms);
  if (settings.general.sound && !gentle) sendTo(petWin, 'pet:effect', { type: 'chirp' });
  if (urgent || r.pre) getAttention(urgent);
  if (urgent) speak(`${r.title} is starting now.`);
  else if (r.pre) speak(`Heads up: ${r.title}. ${text}`);
}

// The wave is over (or you clicked the penguin): open the bubble.
function presentReminder() {
  if (!current?.waving) return;
  const b = { ...current, waving: false, shownAt: Date.now() };
  showBubble(b, settings.general.bubbleTimeoutMin * 60000);
  notify(b.notice);
}

function notify(nt) {
  if (!nt || !(settings.general.notifications || nt.force) || !Notification.isSupported()) return;
  const n = new Notification({ title: nt.title, body: nt.body, icon: appIcon, silent: !settings.general.sound });
  n.on('click', () => { if (!settings.pet.visible) setPetVisible(true); });
  n.show();
}

// Still unanswered a minute after the bubble opened: one chirp and a hop.
function escalate(now) {
  const c = current;
  if (!c || c.kind !== 'reminder' || c.urgent || c.heads || c.waving || !c.shownAt || c.nudged) return;
  if (['away', 'update', 'recap'].includes(c.id) || now - c.shownAt < NUDGE_MS) return;
  c.nudged = true;
  setMode('alert', 1300);
  if (settings.general.sound) sendTo(petWin, 'pet:effect', { type: 'chirp' });
}

function meetingAct(r) {
  // Title first: the planner marks every meeting with 📞, standups included.
  if (/\b(call|phone|ring)/i.test(r.title)) return 'phone';
  if (r.kind === 'event' || isMeeting(r.title)) return 'laptop';
  return /📞|☎/u.test(r.emoji) ? 'phone' : 'wave';
}

// Which action the penguin acts out for a reminder (drinking, reading, stretching...).
const ACTS = { water: 'bottle', stretch: 'lift', eyes: 'rub', walk: 'march', posture: 'stretch', breathe: 'breathe', meds: 'drink', lunch: 'lunch', reading: 'read', sleep: 'yawn' };
function actFor(r) {
  if (ACTS[r.id]) return ACTS[r.id];
  const t = (r.title + ' ' + r.emoji).toLowerCase();
  const rules = [
    [/\b(call|phone|ring)|📞|☎/u, 'phone'], [/meeting|stand-?up|zoom|teams|interview|webinar|💻/u, 'laptop'],
    [/water|hydrat|💧|🥤/u, 'bottle'], [/tea|coffee|drink|☕/u, 'drink'],
    [/lunch|dinner|breakfast|meal|🍽|🥗|🍱/u, 'lunch'], [/eat|food|snack|fruit|🍎/u, 'eat'],
    [/wrap|log ?off|shut ?down|end of (the )?day|clock out|⏰|🕔|🕕/u, 'clock'],
    [/yoga|posture/u, 'stretch'], [/stretch|exercise|workout|gym|🏋|🧘/u, 'lift'],
    [/read|book|study|📖|📚/u, 'read'], [/sleep|bed|nap|😴|🛏/u, 'yawn'],
    [/walk|move|step|run|🚶|🏃/u, 'march'], [/eye|screen|👀/u, 'rub'], [/breath|calm|relax|🌬/u, 'breathe']
  ];
  for (const [re, a] of rules) if (re.test(t)) return a;
  return 'wave';
}

// Meetings and calls: come to the screen you're using, drop into view and keep nudging until answered.
function getAttention(urgent) {
  if (!settings.pet.visible) setPetVisible(true);
  if (!petWin || petWin.isDestroyed()) return;
  petWin.setAlwaysOnTop(true, 'screen-saver');
  pet.peekUntil = 0;
  const c = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(c).workArea;
  const b = limits(wa);
  pet.dragging = false;
  if (urgent) {
    moveTo(clamp(wa.x + (wa.width - PET_W) / 2, b.minX, b.maxX), wa.y + Math.round(wa.height * 0.25));
    startBounce(0, 0);
    clearInterval(nudgeTimer);
    nudgeTimer = setInterval(() => {
      if (!current?.urgent) { clearInterval(nudgeTimer); return; }
      setMode('alert', 1300);
      sendTo(petWin, 'pet:effect', { type: 'hearts' });
      if (settings.general.sound) sendTo(petWin, 'pet:effect', { type: 'chirp' });
    }, 90 * 1000);
  } else {
    const here = workAreaFor(pet.x, pet.y);
    if (here.x !== wa.x || here.y !== wa.y) {
      // Heads-up: hop over to the screen you're on.
      moveTo(clamp(c.x - PET_W / 2, b.minX, b.maxX), settings.pet.roam === 'free' ? clamp(c.y - PET_H, b.minY, b.maxY) : b.maxY);
    }
  }
}

function userAway() {
  if (!settings.general.skipWhenIdle) return false;
  try { return powerMonitor.getSystemIdleTime() >= settings.general.idleMinutes * 60; } catch { return false; }
}

// Back at the laptop: one bubble listing what you missed, instead of a pile of reminders.
function flushAway() {
  if (!awayItems.length || userAway() || reminderShowing()) return;
  const items = awayItems.splice(0).filter((x) => plannerItems.has(x.id));
  if (!items.length) return;
  if (items.length === 1) { enqueue(items[0].id); return; }
  const lines = items.slice(0, 4).map((x) => `${x.emoji} ${x.title} · ${fmtTime(x.firedAt)}`);
  if (items.length > 4) lines.push(`…and ${items.length - 4} more`);
  awayShown = items;
  pet.wakeUntil = Date.now() + 60000;
  showBubble({ kind: 'reminder', id: 'away', emoji: '👋', title: 'While you were away', text: lines.join('\n'),
    buttons: [{ action: 'ok', label: 'Got it', primary: true }, { action: 'each', label: 'Show each' }] }, settings.general.bubbleTimeoutMin * 60000);
  pet.act = 'wave'; pet.oneAct = false;
  setMode('act', 60000);
  if (settings.general.sound) sendTo(petWin, 'pet:effect', { type: 'chirp' });
}

function celebrate(r, n) {
  let text = pick(LINES.celebrate);
  let goalHit = false;
  if (r.goal > 0) {
    if (n === r.goal) { text += ` Goal reached: ${n}/${r.goal}! 🏆`; goalHit = true; }
    else if (n > r.goal) text += ` ${n} today, above your goal!`;
    else text += ` ${n}/${r.goal} today.`;
  }
  say(text, 4500, { force: true });
  setMode(goalHit ? 'dance' : 'happy', goalHit ? 2600 : 1400);
  sendTo(petWin, 'pet:effect', { type: goalHit ? 'sparkles' : 'hearts' });
}

function logDone(id) {
  const r = settings.reminders.find((x) => x.id === id);
  if (!r) return;
  const n = addCount(r.id, 1);
  if (r.type === 'interval') nextDue[r.id] = Date.now() + r.every * 60000;
  delete snoozeUntil[r.id];
  celebrate(r, n);
}

function handleBubbleAction(id, action) {
  if (!current || current.id !== id) return;
  if (current.kind === 'chat') { hideBubble(); return; }
  if (current.kind === 'ask') { hideBubble(); answerAsk(action === 'allow'); setTimeout(pump, 2500); return; }
  if (id === 'away') {
    hideBubble();
    const items = awayShown; awayShown = [];
    if (action === 'each') items.forEach((x) => enqueue(x.id));
    else { items.forEach((x) => plannerItems.delete(x.id)); say('Okay! All caught up. 🐧', 2500, { force: true }); }
    setTimeout(pump, 2600);
    return;
  }
  if (id === 'recap') {
    hideBubble();
    // A happy little dance, then off to bed for a short nap.
    setMode('dance', 2600);
    sendTo(petWin, 'pet:effect', { type: 'notes' });
    pet.wakeUntil = 0;
    pet.napAt = Date.now() + 2700;
    pet.napUntil = pet.napAt + 15 * 60000;
    setTimeout(pump, 2800);
    return;
  }
  if (id === 'update') { hideBubble(); if (action === 'restart') installUpdate(); else say('Okay! I\'ll update next time you restart. 👍', 3000, { force: true }); return; }
  if (plannerItems.has(id)) { hideBubble(); plannerAction(plannerItems.get(id), action); return; }
  const r = settings.reminders.find((x) => x.id === id);
  hideBubble();
  if (!r) { setTimeout(pump, 800); return; }
  if (action === 'done') {
    logDone(r.id);
    setTimeout(pump, 4600);
    return;
  }
  if (action === 'snooze') {
    snoozeUntil[r.id] = Date.now() + settings.general.snoozeMinutes * 60000;
    say(`Okay, I'll remind you again in ${settings.general.snoozeMinutes} min. ⏰`, 3000, { force: true });
    setTimeout(pump, 3200);
    return;
  }
  // skip / dismiss
  if (r.type === 'interval') nextDue[r.id] = Date.now() + r.every * 60000;
  setTimeout(pump, 1200);
}

function checkReminders() {
  const now = new Date();
  const t = now.getTime();
  const today = todayKey(now);
  const quiet = inQuietHours(now);
  const paused = isPaused();
  if (pausedUntil && pausedUntil !== Infinity && !paused) { pausedUntil = 0; broadcastStatus(); }

  let idle = false;
  if (settings.general.skipWhenIdle) {
    try { idle = powerMonitor.getSystemIdleTime() >= settings.general.idleMinutes * 60; } catch { idle = false; }
  }

  // The planner's reminders drive the penguin. (The old built-in list is only used if the planner never ran.)
  const useBuiltIn = !(link && link.isLinked()) && !plannerEverRan;
  flushAway();
  for (const r of settings.reminders) {
    if (!r.enabled || !useBuiltIn) { delete nextDue[r.id]; delete snoozeUntil[r.id]; continue; }

    if (r.type === 'interval' && (nextDue[r.id] === undefined || scheduledEvery[r.id] !== r.every)) {
      nextDue[r.id] = t + r.every * 60000;
      scheduledEvery[r.id] = r.every;
    }

    if (snoozeUntil[r.id]) {
      if (t >= snoozeUntil[r.id] && !paused && !quiet && !idle) { delete snoozeUntil[r.id]; enqueue(r.id); }
      continue;
    }

    const dayOk = r.days.includes(now.getDay());
    if (r.type === 'interval') {
      if (t < nextDue[r.id]) continue;
      if (idle && !paused && !quiet && dayOk && inRange(nowMinutes(now), r.from, r.to)) {
        nextDue[r.id] = t + 60 * 1000; // you're away: try again in a minute
        continue;
      }
      nextDue[r.id] = t + r.every * 60000;
      if (!paused && !quiet && dayOk && inRange(nowMinutes(now), r.from, r.to)) enqueue(r.id);
    } else {
      const at = toMin(r.at), n = nowMinutes(now);
      if (!dayOk || stats.fired[r.id] === today || n < at || n >= at + DAILY_WINDOW_MIN) continue;
      if (idle && !paused && !quiet) continue; // wait until you're back (within the window)
      stats.fired[r.id] = today;
      saveStatsSoon();
      if (!paused && !quiet) enqueue(r.id);
    }
  }

  // Random chatter
  const pers = settings.pet.personality;
  const mins = pers === 'focus' ? 0 : settings.fun.chatterMinutes * (pers === 'calm' ? 2 : 1);
  if (mins !== chatterBasis) { chatterBasis = mins; nextChatterAt = t + mins * 60000 * rand(0.7, 1.3); }
  if (mins > 0 && t >= nextChatterAt) {
    nextChatterAt = t + mins * 60000 * rand(0.7, 1.3);
    if (!quiet && !paused && !idle && !current && settings.pet.visible && pet.studyUntil < t && !pet.meeting) {
      if (say(randomLine())) {
        if (Math.random() < 0.3) { setMode('dance', 2600); sendTo(petWin, 'pet:effect', { type: 'notes' }); }
      }
    }
  }
}

// ============================================================================
// Smart timing, meeting mode, mood
// ============================================================================
const PAUSE_SEC = 20;                 // a "natural pause": no typing or mouse for this long
const MAX_HOLD_MS = 10 * 60000;       // ...but never hold an everyday reminder longer than this
const held = [];                      // { id, since } everyday reminders waiting for a pause or a meeting's end
let meetingUntil = 0, meetingTitle = '', meetingSkip = '', releaseAfter = 0, moodAt = 0;

function idleSeconds() { try { return powerMonitor.getSystemIdleTime(); } catch { return 999; } }

function holdForLater(id) { if (!held.some((x) => x.id === id)) held.push({ id, since: Date.now() }); }

/** A meeting going on now: from your calendar, or one you joined from the penguin. */
function inMeeting() {
  const ev = calendar?.current?.(meetingSkip);
  if (ev) return { id: ev.id, title: ev.title, end: ev.end };
  if (meetingUntil > Date.now()) return { id: '', title: meetingTitle, end: meetingUntil };
  return null;
}

function startMeeting(item) {
  pet.worryUntil = 0;
  if (item.kind === 'event' && calendar?.current?.()) return;   // the calendar knows when it ends
  meetingTitle = item.title;
  meetingUntil = Date.now() + 30 * 60000;
}

function endMeetingNow() {
  const m = inMeeting();
  if (m?.id) meetingSkip = m.id;
  meetingUntil = 0;
}

function meetingEnded() {
  meetingUntil = 0;
  releaseAfter = Date.now() + 6000;       // let the "welcome back" line show first
  if (reminderShowing()) return;
  const n = held.length;
  say(`Meeting done! 🎉 Water break? 💧${n ? ` I saved ${n} reminder${n === 1 ? '' : 's'} for you.` : ''}`, 5500, { force: true });
  setMode('happy', 1400);
  sendTo(petWin, 'pet:effect', { type: 'hearts' });
}

// Mood from your day: behind on water makes a thirsty, droopy penguin; on track, a perky one.
function computeMood() {
  const snap = link?.snapshot();
  const water = snap?.habits?.find((h) => /water|hydrat/i.test(h.name || ''));
  if (!water || !(water.goal > 0)) return '';
  const wr = (snap.reminders || []).find((r) => r.enabled && r.type === 'interval' && /water|hydrat/i.test(r.title || ''));
  const from = TIME_RE.test(wr?.from || '') ? toMin(wr.from) : 9 * 60;
  const to = TIME_RE.test(wr?.to || '') ? toMin(wr.to) : 18 * 60;
  const n = nowMinutes();
  if (n < from + 90 || to <= from) return '';                         // too early in the day to judge
  const expected = water.goal * clamp((n - from) / (to - from), 0, 1);
  if (water.count >= water.goal || water.count >= expected - 0.5) return water.count > 0 ? 'perky' : '';
  return water.count <= expected - 2 ? 'thirsty' : '';
}

function faceNow(now) {
  if (pet.worryUntil > now) return 'worried';          // a meeting starts soon
  if (pet.mood === 'thirsty') return 'thirsty';
  const h = new Date(now).getHours();
  if (h >= 22 || h < 6) return 'sleepy';
  return pet.mood === 'perky' ? 'perky' : '';
}

function everySecond() {
  const now = Date.now();
  // Meeting mode on / off.
  const m = inMeeting();
  if (!!m !== pet.meeting) {
    pet.meeting = !!m;
    if (!m) meetingEnded(); else { if (!reminderShowing()) setMode('sit', 600000); }
    sendState(true);
  }
  // Held everyday reminders: out at the next natural pause (max 10 min late), or once the meeting is over.
  if (held.length && !m && now >= releaseAfter && !reminderShowing()) {
    for (let i = held.length - 1; i >= 0; i--) if (!plannerItems.has(held[i].id)) held.splice(i, 1);
    if (held.length && userAway()) {
      for (const x of held.splice(0)) { const e = plannerItems.get(x.id); if (e && !awayItems.some((a) => a.id === x.id)) awayItems.push(e); }
    } else if (held.length && (!settings.general.smartTiming || idleSeconds() >= PAUSE_SEC || held.some((x) => now - x.since >= MAX_HOLD_MS) || releaseAfter > now - 60000)) {
      for (const x of held.splice(0)) enqueue(x.id);
    }
  }
  escalate(now);
  // Mood and face.
  if (now - moodAt > 60000) { moodAt = now; pet.mood = computeMood(); maybeRecap(now); updateProgress(); updateOutfit(); }
  updateSnowman();
  const face = faceNow(now);
  if (face !== pet.face) { pet.face = face; sendState(); }
}

// ============================================================================
// Fun: fish, snowman, end-of-day recap, personality
// ============================================================================
const countedMeetings = new Set();

// A finished task earns the penguin a fish.
function feedFish() {
  addCount('fish', 1);
  pet.act = 'eat';
  pet.oneAct = true;
  setMode('act', 3000);
  sendTo(petWin, 'pet:effect', { type: 'hearts' });
}

// The snowman next to the penguin grows with each task done today (and melts away overnight).
function updateSnowman() {
  const stage = Math.min(5, Math.max(0, Number(link?.snapshot()?.today?.done) || 0));
  if (stage === pet.snow) return;
  const grew = pet.snow >= 0 && stage > pet.snow;
  pet.snow = stage;
  sendTo(petWin, 'pet:effect', { type: 'snowman', stage, grew });
}

function recapText() {
  const snap = link?.snapshot() || {};
  const parts = [];
  const water = snap.habits?.find((h) => /water|hydrat/i.test(h.name || ''));
  if (water && water.goal > 0) parts.push(`${water.count}/${water.goal} glasses 💧`);
  if (getCount('lunch') > 0) parts.push('lunch ✓ 🍽️');
  const m = getCount('meetings');
  if (m) parts.push(`${m} meeting${m === 1 ? '' : 's'} 📞`);
  const d = Number(snap.today?.done) || 0;
  if (d) parts.push(`${d} task${d === 1 ? '' : 's'} done ✅`);
  updateProgress();
  const st = streak();
  const tail = st >= 2 ? ` 🔥 ${st} good days in a row!` : '';
  return (parts.length ? 'Today: ' + parts.join(', ') + '.' : 'Work is done for today.') + tail + ' Rest well! 🌙';
}

function showRecap(manual) {
  if (!manual) { stats.fired.recap = todayKey(); saveStatsSoon(); }
  if (!settings.pet.visible) setPetVisible(true);
  showBubble({ kind: 'reminder', id: 'recap', emoji: '🌇', title: 'Your day', text: recapText(),
    buttons: [{ action: 'ok', label: 'Good night 🌙', primary: true }] }, 10 * 60000);
  pet.act = 'wave'; pet.oneAct = false;
  setMode('act', 600000);
  sendTo(petWin, 'pet:effect', { type: 'sparkles' });
  if (settings.general.sound) sendTo(petWin, 'pet:effect', { type: 'chirp' });
}

// Once a day, 15 minutes after your "Wrap up" time (or right after you press Done on it).
function maybeRecap(now) {
  const snap = link?.snapshot();
  if (!snap || stats.fired.recap === todayKey()) return;
  const wrap = (snap.reminders || []).find((r) => r.enabled && r.type === 'daily' && /wrap/i.test(r.title || '') && TIME_RE.test(r.at || ''));
  if (!wrap) return;
  const d = new Date(now);
  if (Array.isArray(wrap.days) && !wrap.days.includes(d.getDay())) return;
  const at = toMin(wrap.at) + 15, n = nowMinutes(d);
  if (n < at || n > at + 180) return;
  if (inQuietHours() || isPaused() || userAway() || reminderShowing() || pet.meeting) return;
  showRecap();
}

function setPersonality(k) {
  const next = clone(settings);
  next.pet.personality = k;
  applySettings(next);
  say({ calm: "Okay, I'll keep it calm. 😌", playful: "Let's play! 🎈", focus: "Focus mode. I'll be quiet. 🎯" }[k], 3000, { force: !reminderShowing() });
  setMode(k === 'playful' ? 'happy' : 'sit', 1400);
}

// ============================================================================
// Long-term: good days, igloo, streaks, outfits, voice
// ============================================================================
const IGLOO_BLOCKS = 12;

// A good day: most of your water (3/4 of the goal) and either lunch or a finished task.
// No water goal in the planner? Then lunch or a finished task is enough.
function dayIsGood(d) {
  if (!d) return false;
  const other = (d.lunch || 0) > 0 || (d.tasks_n || 0) > 0;
  if (!(d.water_goal > 0)) return other;
  return d.water_n >= Math.ceil(d.water_goal * 0.75) && other;
}

function streak() {
  const good = stats.progress.good;
  const d = new Date();
  if (!good[todayKey(d)]) d.setDate(d.getDate() - 1);     // today isn't over yet
  let n = 0;
  while (good[todayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

function progressLine() {
  const p = stats.progress, st = streak();
  const igloo = p.blocks >= IGLOO_BLOCKS ? 'Igloo built! 🏠' : `Igloo: ${p.blocks}/${IGLOO_BLOCKS} blocks 🧊`;
  return `${igloo} · ${st ? `🔥 ${st}-day streak` : 'No streak yet'}`;
}

// Notes today's water and tasks, and checks whether today counts as a good day yet.
function updateProgress() {
  const snap = link?.snapshot();
  const k = todayKey();
  if (snap) {
    const water = snap.habits?.find((h) => /water|hydrat/i.test(h.name || ''));
    const day = (stats.days[k] = stats.days[k] || {});
    const next = { water_n: water?.count || 0, water_goal: water?.goal || 0, tasks_n: Number(snap.today?.done) || 0 };
    if (Object.keys(next).some((x) => day[x] !== next[x])) { Object.assign(day, next); saveStatsSoon(); }
  }
  const p = stats.progress;
  if (!p.good[k] && dayIsGood(stats.days[k])) {
    p.good[k] = true;
    p.blocks += 1;
    saveStatsSoon();
    const st = streak();
    let msg = p.blocks === IGLOO_BLOCKS ? 'The igloo is finished! 🏠 Thank you for taking care of yourself.'
      : `Good day! 💙 Another block for our igloo 🧊 (${Math.min(p.blocks, IGLOO_BLOCKS)}/${IGLOO_BLOCKS})`;
    if (st >= 3 && !p.scarf) { p.scarf = true; msg = '3 good days in a row! 🔥 You unlocked a gold scarf ✨🧣 Right-click me → Wardrobe to try it on.'; }
    else if (st >= 7 && !p.baby) { p.baby = true; msg = '7 good days in a row! 🔥 The egg hatched: meet our baby penguin 🐣'; sendTo(petWin, 'pet:effect', { type: 'hatch' }); }
    if (!reminderShowing()) {
      say(msg, 6000, { force: true });
      setMode('dance', 2600);
      sendTo(petWin, 'pet:effect', { type: 'sparkles' });
    }
    updateOutfit();
  }
  sendFamily();
}

// What stands next to the penguin: the igloo (by blocks), then an egg (4+ day streak) or the baby penguin.
function sendFamily() {
  const p = stats.progress, st = streak();
  const family = { blocks: Math.min(p.blocks, IGLOO_BLOCKS), egg: !p.baby && st >= 4, baby: p.baby };
  const key = JSON.stringify(family);
  if (key === pet.family) return;
  pet.family = key;
  sendTo(petWin, 'pet:effect', { type: 'family', ...family });
}

// Outfits: only what you pick in the Wardrobe. With "Dress up for seasons" on, it also wears a Santa hat
// and scarf in December, sunglasses April-June and a party hat on your birthday (where you haven't chosen one).
function updateOutfit() {
  const w = settings.pet.wardrobe;
  let { hat, scarf, glasses } = w;
  if (w.seasonal) {
    const d = new Date(), m = d.getMonth() + 1;
    const mmdd = String(m).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (settings.general.birthday === mmdd) hat = 'party';
    else if (m === 12 && hat === 'none') hat = 'santa';
    if (m === 12 && scarf === 'none') scarf = 'red';
    if (m >= 4 && m <= 6) glasses = true;
  }
  if (scarf === 'gold' && !stats.progress.scarf) scarf = 'none';     // not earned yet
  const wear = [];
  if (hat !== 'none') wear.push(hat);
  if (scarf !== 'none') wear.push('scarf');
  if (glasses) wear.push('shades');
  if (w.nightcap) wear.push('nightcap');
  const next = wear.join(' '), colour = scarf === 'none' ? '' : scarf;
  if (next !== pet.wear || colour !== pet.scarf) { pet.wear = next; pet.scarf = colour; sendState(); }
}

function setWardrobe(patch) {
  const next = clone(settings);
  next.pet.wardrobe = { ...next.pet.wardrobe, ...patch };
  applySettings(next);
}

function wardrobeMenu() {
  const w = settings.pet.wardrobe, gold = stats.progress.scarf;
  const radio = (key, list) => list.map(([v, label, enabled = true]) =>
    ({ label, type: 'radio', checked: w[key] === v, enabled, click: () => setWardrobe({ [key]: v }) }));
  return [
    { label: 'Hat', enabled: false },
    ...radio('hat', [['none', 'No hat'], ['santa', '🎅 Santa hat'], ['party', '🥳 Party hat']]),
    { type: 'separator' },
    { label: 'Scarf', enabled: false },
    ...radio('scarf', [['none', 'No scarf'], ['red', '🧣 Red'], ['blue', '🧣 Blue'], ['green', '🧣 Green'],
      ['gold', gold ? '✨ Gold' : '🔒 Gold (3 good days in a row)', gold]]),
    { type: 'separator' },
    { label: '🕶️ Sunglasses', type: 'checkbox', checked: w.glasses, click: (i) => setWardrobe({ glasses: i.checked }) },
    { label: '🌙 Nightcap when sleeping', type: 'checkbox', checked: w.nightcap, click: (i) => setWardrobe({ nightcap: i.checked }) },
    { label: '🎄 Dress up for seasons & birthday', type: 'checkbox', checked: w.seasonal, click: (i) => setWardrobe({ seasonal: i.checked }) }
  ];
}

// Optional voice (off by default): important alerts only.
function speak(text) {
  if (!settings.general.voice || !text) return;
  sendTo(petWin, 'pet:effect', { type: 'speak', text: String(text).replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 200) });
}

// ============================================================================
// Planner link (Penguin Buddy Planner web app)
// ============================================================================
let link = null;
const plannerItems = new Map();   // queue id -> reminder-shaped item from the planner
let askResolve = null;

function plannerKey(kind, id) { return `pl:${kind}:${id}`; }

// The planner wants to pair: ask on the desktop.
function askToPair(origin, name) {
  return new Promise((resolve) => {
    if (askResolve) { resolve(false); return; }
    askResolve = resolve;
    if (!settings.pet.visible) setPetVisible(true);
    let host = origin;
    try { host = new URL(origin).host; } catch { /* keep origin */ }
    pet.wakeUntil = Date.now() + 120000;
    pet.act = 'wave';
    setMode('act', 90000);
    if (settings.general.sound) sendTo(petWin, 'pet:effect', { type: 'chirp' });
    showBubble({ kind: 'ask', id: 'pair', emoji: '🔗', title: 'Connect your planner?',
      text: `${name} at ${host} wants to link with ${settings.petName}, so I can show your tasks and reminders.`,
      buttons: [{ action: 'allow', label: 'Allow', primary: true }, { action: 'deny', label: 'Not now' }] }, 90000);
  });
}
function answerAsk(ok) {
  const r = askResolve;
  askResolve = null;
  if (!r) return;
  r(ok);
  if (ok) {
    setTimeout(() => { say('Linked! I\'ll keep an eye on your planner. 🐧💙', 4500, { force: true }); setMode('dance', 2600); sendTo(petWin, 'pet:effect', { type: 'sparkles' }); }, 300);
  } else setTimeout(() => say('Okay, not linking for now.', 3000, { force: true }), 300);
}

function onPlannerFire(item) {
  if (isPaused() && !item.urgent) return;
  const key = plannerKey(item.kind, item.id) + (item.pre ? ':pre' : '');
  const entry = { id: key, kind: item.kind, plannerId: item.id, emoji: item.emoji, title: item.title,
    messages: [item.text], goal: 0, type: 'planner', urgent: !!item.urgent && !item.pre, pre: !!item.pre,
    join: /^https:\/\//.test(item.join || '') ? item.join : '', firedAt: Date.now(), startsAt: item.startsAt || 0 };
  plannerItems.set(key, entry);
  if (entry.urgent && !countedMeetings.has(key)) { countedMeetings.add(key); addCount('meetings', 1); }
  if (entry.pre) pet.worryUntil = entry.startsAt || Date.now() + 10 * 60000;
  if (entry.urgent) pet.worryUntil = 0;
  // Away from the laptop: hold everyday reminders for the "while you were away" summary. Meetings still show.
  if (!entry.urgent && userAway()) { if (!awayItems.some((x) => x.id === key)) awayItems.push(entry); return; }
  // Everyday reminders wait for a pause in your typing, or for your meeting to end. Meetings are always on time.
  if (!entry.urgent && !entry.pre && (inMeeting() || (settings.general.smartTiming && idleSeconds() < PAUSE_SEC))) { holdForLater(key); return; }
  if (entry.urgent) {
    // A meeting pushes an everyday reminder aside; that one comes back afterwards.
    if (current?.kind === 'reminder' && !current.urgent && current.id !== key) {
      const back = current.id;
      hideBubble();
      if (plannerItems.has(back)) queue.unshift(back);
    }
    queue.splice(0, queue.length, key, ...queue.filter((x) => x !== key));
    pump();
    return;
  }
  enqueue(key);
}

function plannerAction(item, action) {
  const minutes = item.urgent ? 5 : settings.general.snoozeMinutes;
  if (item.urgent && (action === 'join' || action === 'done') && meetingAct(item) !== 'wave') startMeeting(item);
  if (action === 'join') {
    if (item.join) shell.openExternal(item.join);
    plannerItems.delete(item.id);
    say('Have a great meeting! 🎧', 3000, { force: true });
    setMode('happy', 1400);
    setTimeout(pump, 3200);
    return;
  }
  if (item.pre || action === 'ok') {     // a heads-up: nothing to mark done
    plannerItems.delete(item.id);
    setTimeout(pump, 800);
    return;
  }
  if (item.kind === 'event') {           // calendar events live in your calendar, not the planner
    if (action === 'snooze') {
      calendar?.snooze(item.plannerId, Date.now() + minutes * 60000);
      say(`Okay, I'll nudge you again in ${minutes} min. ⏰`, 3000, { force: true });
    } else if (action === 'done') { say('Good luck! 🍀', 2500, { force: true }); setMode('happy', 1400); }
    plannerItems.delete(item.id);
    setTimeout(pump, 3200);
    return;
  }
  if (action === 'done') {
    link.pushEvent({ type: 'done', kind: item.kind, id: item.plannerId });
    if (item.kind === 'task') link.dropTask(item.plannerId);
    if (actFor(item) === 'lunch') addCount('lunch', 1);
    say(`${pick(LINES.celebrate)} ${item.emoji} ${item.title}`, 4500, { force: true });
    if (item.kind === 'task') feedFish();
    else { setMode('happy', 1400); sendTo(petWin, 'pet:effect', { type: 'hearts' }); }
    if (item.kind === 'reminder' && /wrap/i.test(item.title)) setTimeout(() => { if (!reminderShowing()) showRecap(); }, 5000);
    plannerItems.delete(item.id);
    setTimeout(pump, 4600);
  } else if (action === 'snooze') {
    const until = Date.now() + minutes * 60000;
    link.snoozeLocal(item.kind, item.plannerId, until);
    link.pushEvent({ type: 'snooze', kind: item.kind, id: item.plannerId, until });
    say(`Okay, I'll remind you again in ${minutes} min. ⏰`, 3000, { force: true });
    setTimeout(pump, 3200);
  } else {
    plannerItems.delete(item.id);
    setTimeout(pump, 1200);
  }
}

// Reactions to what happens in the planner.
function onPlannerSignal(sig) {
  const name = link.snapshot()?.user?.name;
  const first = name ? name.split(' ')[0] : '';
  switch (sig.type) {
    case 'hello': {
      const t = sig.snapshot?.today || {};
      const parts = [];
      if (t.open) parts.push(`${t.open} task${t.open === 1 ? '' : 's'} for today`);
      if (t.overdue?.length) parts.push(`${t.overdue.length} overdue`);
      const msg = sig.first
        ? `Hi${first ? ' ' + first : ''}! I'm connected to your planner now. 🎉`
        : `Planner connected${parts.length ? ': ' + parts.join(', ') : ''}. 📋`;
      say(msg, 5000);
      if (sig.first) { setMode('dance', 2600); sendTo(petWin, 'pet:effect', { type: 'sparkles' }); }
      break;
    }
    case 'taskDone':
      if (sig.allDone) {
        say(`Everything for today is done${first ? ', ' + first : ''}! 🏆`, 5000, { force: !reminderShowing() });
        setMode('dance', 3000); sendTo(petWin, 'pet:effect', { type: 'sparkles' });
      } else {
        say(`Nice! "${String(sig.title || '').slice(0, 60)}" is done ✅ Fish for me? 🐟`, 3500);
        feedFish();
      }
      break;
    case 'poke':
      pet.wakeUntil = Date.now() + 30000;
      say(`Hi${first ? ' ' + first : ''}! 👋 I'm right here.`, 3500, { force: !reminderShowing() });
      setMode('jump', 900);
      sendTo(petWin, 'pet:effect', { type: 'hearts' });
      break;
    case 'taskAdded':
      say(`Got it! "${String(sig.title || '').slice(0, 60)}"${sig.when ? ' · ' + String(sig.when).slice(0, 40) : ''} 📝`, 4000, { force: !!sig.quick && !reminderShowing() });
      setMode(sig.quick ? 'happy' : 'look', 1600);
      if (sig.quick) sendTo(petWin, 'pet:effect', { type: 'hearts' });
      break;
    case 'quickAddEmpty':
      say('Hmm, what should I remind you about? ✏️', 3000, { force: !reminderShowing() });
      break;
    case 'habit':
      if (sig.count >= sig.goal) {
        say(`${sig.emoji || '🔥'} ${sig.name} goal reached: ${sig.count}/${sig.goal}! 🏆`, 4500);
        setMode('dance', 2600); sendTo(petWin, 'pet:effect', { type: 'sparkles' });
      } else { setMode('happy', 1200); sendTo(petWin, 'pet:effect', { type: 'hearts' }); }
      break;
    case 'focus-start':
      if (sig.mode === 'work') {
        pet.studyUntil = sig.endAt;
        const mins = Math.max(1, Math.round((sig.endAt - Date.now()) / 60000));
        say(sig.intent ? `Focus time! 📚 "${String(sig.intent).slice(0, 60)}", ${mins} min. I'll study with you.` : `Focus time! ${mins} min. I'll study with you. 📚`, 5000, { force: !reminderShowing() });
      } else {
        pet.studyUntil = 0;
        say('Break time! Stretch with me 🧘', 4000);
        pet.act = 'stretch'; setMode('act', 6000);
      }
      break;
    case 'focus-stop':
      if (pet.studyUntil) { pet.studyUntil = 0; setMode('idle', 800); }
      break;
    case 'focus-end':
      pet.studyUntil = 0;
      if (sig.mode === 'work') {
        say(sig.intent ? `Session done! 🎉 Great work on "${String(sig.intent).slice(0, 50)}". Take a break!` : 'Focus session done! 🎉 Take a little break.', 6000, { force: !reminderShowing() });
        setMode('dance', 3000); sendTo(petWin, 'pet:effect', { type: 'sparkles' });
      } else say('Break is over! Ready to focus again? ⏱️', 5000);
      if (settings.general.sound) sendTo(petWin, 'pet:effect', { type: 'chirp' });
      break;
    default: break;
  }
}

// Penguin settings the planner may change (a short, safe list).
function plannerPetSettings() {
  return {
    name: settings.petName, visible: settings.pet.visible, walking: settings.pet.walking, size: settings.pet.size,
    speed: settings.pet.speed, sound: settings.general.sound, notifications: settings.general.notifications,
    chatterMinutes: settings.fun.chatterMinutes, launchAtStartup: settings.general.launchAtStartup,
    quietHours: settings.quietHours.enabled
  };
}
function applyPlannerPetSettings(p) {
  const next = clone(settings);
  if (typeof p.name === 'string' && p.name.trim()) next.petName = p.name;
  if (typeof p.visible === 'boolean') next.pet.visible = p.visible;
  if (typeof p.walking === 'boolean') next.pet.walking = p.walking;
  if (Number.isFinite(p.size)) next.pet.size = p.size;
  if (Number.isFinite(p.speed)) next.pet.speed = p.speed;
  if (typeof p.sound === 'boolean') next.general.sound = p.sound;
  if (typeof p.notifications === 'boolean') next.general.notifications = p.notifications;
  if (Number.isFinite(p.chatterMinutes)) next.fun.chatterMinutes = p.chatterMinutes;
  if (typeof p.launchAtStartup === 'boolean') next.general.launchAtStartup = p.launchAtStartup;
  if (typeof p.quietHours === 'boolean') next.quietHours.enabled = p.quietHours;
  if (JSON.stringify(normalizeSettings(next)) !== JSON.stringify(settings)) applySettings(next);
}

function plannerStatus() { return link ? link.status() : { listening: false, linked: false }; }
function broadcastPlanner() { sendTo(settingsWin, 'planner:status', plannerStatus()); refreshTray(); }

let plannerEverRan = false;
let calendar = null;

function startPlannerLink() {
  link = createPlannerLink({
    userDir: USER_DIR,
    version: app.getVersion(),
    embedded: true,
    onEvent: () => sendPlanner('planner:poke'),
    onPairRequest: askToPair,
    onFire: onPlannerFire,
    onSignal: onPlannerSignal,
    onPetSettings: applyPlannerPetSettings,
    getPetSettings: plannerPetSettings,
    onChange: broadcastPlanner,
    isQuiet: () => inQuietHours() || isPaused()
  });
  plannerEverRan = !!link.snapshot();
  // No network server: the planner is built in and talks over IPC.
}

async function fetchCalendarText(url, max) {
  const res = await net.fetch(url, { redirect: 'follow', cache: 'no-store' });
  if (!res.ok) throw new Error(res.status === 404 ? 'That calendar link no longer works. Copy it again from your calendar.' : `The calendar answered with an error (${res.status}).`);
  if (Number(res.headers.get('content-length') || 0) > max) throw new Error('That calendar is too large.');
  const text = await res.text();
  if (text.length > max) throw new Error('That calendar is too large.');
  return text;
}

function startCalendar() {
  calendar = createCalendar({
    userDir: USER_DIR,
    fetchText: fetchCalendarText,
    onFire: onPlannerFire,
    isQuiet: () => inQuietHours(),
    getLead: () => link?.snapshot()?.prefs?.meetingLead ?? 10,
    onChange: () => sendPlanner('planner:calendar', calendar.status())
  });
}

// ============================================================================
// Updates (from the publish feed in package.json → build.publish, when set)
// ============================================================================
let updateReady = '';
let autoUpdater = null;
function startAutoUpdate() {
  if (!app.isPackaged) return;
  if (!fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return;   // no update feed configured
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // A small log (updates.log in the data folder) so update problems can be traced.
  const UPDATE_LOG = path.join(USER_DIR, 'updates.log');
  const ulog = (level) => (...a) => {
    try {
      if (fs.existsSync(UPDATE_LOG) && fs.statSync(UPDATE_LOG).size > 200 * 1024) fs.renameSync(UPDATE_LOG, UPDATE_LOG + '.old');
      fs.appendFileSync(UPDATE_LOG, `${new Date().toISOString()} [${level}] v${app.getVersion()} ${a.map((x) => (x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}
`);
    } catch { /* logging must never break updates */ }
  };
  autoUpdater.logger = { info: ulog('info'), warn: ulog('warn'), error: ulog('error'), debug: () => {} };
  autoUpdater.on('error', () => {
    // Offline or GitHub unreachable: try again later. Only say so if you asked.
    if (manualCheck) { manualCheck = false; say("I couldn't reach the update server. Check your internet and try again. 🌐", 4500, { force: !reminderShowing() }); }
  });
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) { manualCheck = false; say(`You're up to date! Version ${app.getVersion()} 🐧`, 3500, { force: !reminderShowing() }); }
  });
  autoUpdater.on('update-available', (info) => {
    if (manualCheck) say(`Version ${info?.version || 'new'} found! Downloading it now… ⬇️`, 4000, { force: !reminderShowing() });
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateReady = info?.version || 'new';
    refreshTray();
    if (manualCheck || (!reminderShowing() && !inQuietHours())) offerRestart();
    manualCheck = false;
  });
  // Every 15 minutes, and when the laptop wakes up or is unlocked.
  setTimeout(() => checkForUpdates(false), 60 * 1000);
  setInterval(() => checkForUpdates(false), UPDATE_EVERY_MS);
  // A downloaded update installs by itself once you've been away for a few minutes (never in a meeting).
  setInterval(() => {
    if (updateReady && !pet.meeting && idleSeconds() >= AWAY_INSTALL_SEC) { autoUpdater.logger.info('installing while you are away'); installUpdate(); }
  }, 30 * 1000);
  powerMonitor.on('resume', () => checkForUpdates(false));
  powerMonitor.on('unlock-screen', () => checkForUpdates(false));
}

const UPDATE_EVERY_MS = 15 * 60 * 1000;
const AWAY_INSTALL_SEC = 5 * 60;
let manualCheck = false, lastUpdateCheck = 0;
/** Returns { state: 'dev' | 'ready' | 'downloading' | 'latest' | 'error' | 'skipped', version }. */
async function checkForUpdates(manual) {
  if (!autoUpdater) {
    if (manual) say('Updates only work in the installed app. 🐧', 3500, { force: true });
    return { state: 'dev', version: app.getVersion() };
  }
  if (manual && updateReady) { offerRestart(); return { state: 'ready', version: updateReady }; }
  if (!manual && Date.now() - lastUpdateCheck < 5 * 60000) return { state: 'skipped' };
  lastUpdateCheck = Date.now();
  if (manual) { manualCheck = true; say('Checking for updates… 🔍', 3000, { force: !reminderShowing() }); }
  try {
    const r = await autoUpdater.checkForUpdates();
    const v = r?.updateInfo?.version;
    const newer = r?.isUpdateAvailable ?? (!!v && v !== app.getVersion());
    return newer ? { state: 'downloading', version: v } : { state: 'latest', version: app.getVersion() };
  } catch { return { state: 'error' }; }
}

function offerRestart() {
  if (reminderShowing() && current.id !== 'update') return;
  showBubble({ kind: 'reminder', id: 'update', emoji: '⬆️', title: 'Update ready', text: `Version ${updateReady} is downloaded. Restart now? It takes a few seconds. (Or I'll do it myself next time you step away.)`,
    buttons: [{ action: 'restart', label: 'Restart', primary: true }, { action: 'later', label: 'Later' }] }, 5 * 60000);
}
function installUpdate() {
  if (!autoUpdater || !updateReady) return;
  app.isQuitting = true;
  autoUpdater.quitAndInstall(true, true);
}

// penguin-buddy://… links from the planner only ever show the penguin.
function handleProtocolArgs(argv) {
  const url = (argv || []).find((a) => typeof a === 'string' && a.startsWith(PROTOCOL + '://'));
  if (!url) return false;
  openPlanner();
  return true;
}

function registerProtocol() {
  try {
    if (process.defaultApp && process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
    } else app.setAsDefaultProtocolClient(PROTOCOL);
  } catch (err) { console.warn('Could not register protocol:', err.message); }
}

// ============================================================================
// Pet context menu
// ============================================================================
function showPetMenu() {
  const habits = link?.snapshot()?.habits || [];
  const template = [
    { label: `🐧 ${settings.petName}  ·  v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: 'Add a reminder…', click: openQuickAdd },
    { label: 'Open Penguin Buddy', click: () => openPlanner() },
    { type: 'separator' },
    { label: 'Tell me a joke', click: () => say(randomLine('jokes'), undefined, { force: true }) },
    { label: 'Penguin fact', click: () => say(randomLine('facts'), undefined, { force: true }) },
    { label: 'Cheer me up', click: () => { say(randomLine('compliments'), undefined, { force: true }); setMode('happy', 1400); sendTo(petWin, 'pet:effect', { type: 'hearts' }); } },
    { label: 'Dance!', click: () => { setMode('dance', 3200); sendTo(petWin, 'pet:effect', { type: 'notes' }); } },
    { type: 'separator' },
    {
      label: 'I just did…',
      enabled: habits.length > 0,
      submenu: habits.length ? habits.map((hb) => ({
        label: `${hb.emoji}  ${hb.name}  (${hb.count}/${hb.goal})`,
        click: () => logHabit(hb)
      })) : [{ label: 'No habits yet', enabled: false }]
    },
    ...(pet.meeting ? [{ label: '🔇 End meeting mode', click: endMeetingNow }] : []),
    { label: "Today's recap", enabled: !!link?.snapshot(), click: () => showRecap(true) },
    { label: progressLine(), enabled: false },
    { label: '👕 Wardrobe', submenu: wardrobeMenu() },
    {
      label: 'Personality',
      submenu: [['calm', '😌 Calm'], ['playful', '🎈 Playful'], ['focus', '🎯 Focus']].map(([k, label]) =>
        ({ label, type: 'radio', checked: settings.pet.personality === k, click: () => setPersonality(k) }))
    },
    { type: 'separator' },
    { label: 'Walk around', type: 'checkbox', checked: settings.pet.walking, click: (i) => setWalking(i.checked) },
    { label: isPaused() ? 'Reminders paused' : 'Pause reminders', submenu: pauseSubmenu() },
    { label: 'Penguin settings…', click: () => openSettings('pet') },
    { type: 'separator' },
    { label: updateReady ? `⬆️ Restart to update (v${updateReady})` : 'Check for updates', click: () => (updateReady ? installUpdate() : checkForUpdates(true)) },
    { label: 'Hide penguin', click: () => setPetVisible(false) },
    { label: 'Quit', click: quitApp }
  ];
  Menu.buildFromTemplate(template).popup({ window: petWin });
}

// "I just did…" from the penguin: counts toward the planner's habit.
function logHabit(hb) {
  hb.count += 1;   // local copy, so the menu shows it straight away
  link.pushEvent({ type: 'habit', id: hb.id });
  const goalHit = hb.count === hb.goal;
  say(`${pick(LINES.celebrate)} ${hb.emoji} ${hb.name}: ${hb.count}/${hb.goal}${goalHit ? ' 🏆' : ''}`, 4000, { force: true });
  setMode(goalHit ? 'dance' : 'happy', goalHit ? 2600 : 1400);
  sendTo(petWin, 'pet:effect', { type: goalHit ? 'sparkles' : 'hearts' });
}

// ============================================================================
// Apply settings (startup items, shortcut)
// ============================================================================
let shortcutOk = true;

function applyShortcut() {
  globalShortcut.unregisterAll();
  shortcutOk = true;
  const acc = settings.general.shortcut;
  if (!acc) return;
  try {
    shortcutOk = globalShortcut.register(acc, () => setPetVisible(!settings.pet.visible));
  } catch {
    shortcutOk = false;
  }
  const qa = settings.general.quickAddShortcut;
  if (qa && qa !== acc) { try { globalShortcut.register(qa, openQuickAdd); } catch { /* taken by another app */ } }
}

function applyLoginItem() {
  if (process.platform !== 'win32') return;
  try {
    const args = app.isPackaged ? [] : [path.resolve(app.getAppPath())];
    app.setLoginItemSettings({ openAtLogin: settings.general.launchAtStartup, path: process.execPath, args });
  } catch (err) {
    console.warn('Could not update startup setting:', err.message);
  }
}

function applySettings(next) {
  const prev = settings;
  settings = normalizeSettings(next);
  saveSettings();
  if (prev.general.launchAtStartup !== settings.general.launchAtStartup) applyLoginItem();
  if (prev.general.shortcut !== settings.general.shortcut || prev.general.quickAddShortcut !== settings.general.quickAddShortcut) applyShortcut();
  if (prev.pet.visible !== settings.pet.visible && petWin && !petWin.isDestroyed()) {
    if (settings.pet.visible) { petWin.showInactive(); ensureOnScreen(); } else petWin.hide();
  }
  if (prev.pet.roam !== settings.pet.roam) pet.target = null;
  if (!prev.general.voice && settings.general.voice) speak("Hi! I'll say your meetings and calls out loud.");
  if (prev.general.birthday !== settings.general.birthday || JSON.stringify(prev.pet.wardrobe) !== JSON.stringify(settings.pet.wardrobe)) updateOutfit();
  // If a showing built-in reminder was disabled or deleted, drop it.
  if (reminderShowing() && current.kind === 'reminder' && !plannerItems.has(current.id) && !['away', 'update', 'recap'].includes(current.id)
    && !settings.reminders.some((r) => r.id === current.id && r.enabled)) hideBubble();
  broadcastSettings();
  refreshTray();
}

// ============================================================================
// IPC
// ============================================================================
function registerIpc() {
  ipcMain.handle('pet:get-image', () => getPetImage());

  // ----- pet window -----
  ipcMain.on('pet:ready', (e) => {
    if (!isFrom(e, petWin)) return;
    sendTo(petWin, 'settings:changed', settings);
    pet.lastSent = '';
    sendState(true);
    sendBubble();
    if (pet.snow > 0) sendTo(petWin, 'pet:effect', { type: 'snowman', stage: pet.snow });
    sendFamily();
  });

  ipcMain.on('pet:set-ignore', (e, ignore) => {
    if (!isFrom(e, petWin)) return;
    petWin.setIgnoreMouseEvents(!!ignore, { forward: true });
    pet.hovered = !ignore;
  });

  ipcMain.on('pet:drag-start', (e) => {
    if (!isFrom(e, petWin)) return;
    const c = screen.getCursorScreenPoint();
    pet.dragOff = { x: c.x - pet.x, y: c.y - pet.y };
    pet.dragging = true;
    pet.trail = [];
    pet.wakeUntil = Date.now() + 60 * 1000;
    setMode('drag', 60000);
  });

  ipcMain.on('pet:drag-end', (e) => {
    if (!isFrom(e, petWin)) return;
    pet.dragging = false;
    const b = limits(workAreaFor(pet.x, pet.y));
    const { vx, vy } = throwVelocity();
    // Drop it and it bounces like a ball; flick it and it flies, bouncing off the screen edges.
    if (settings.pet.gravity && (pet.y < b.maxY - 1 || Math.abs(vx) > 2)) startBounce(vx, vy);
    else setMode('land', 450);
  });

  ipcMain.on('pet:clicked', (e) => {
    if (!isFrom(e, petWin)) return;
    if (current?.waving) { presentReminder(); return; }
    // Lots of fast clicks: dizzy! (Counted before anything else, so a chat bubble doesn't swallow them.)
    const t = Date.now();
    pet.clicks = pet.clicks.filter((x) => t - x < 2500).concat(t);
    if (pet.clicks.length >= 5 && settings.pet.reactToClicks && pet.mode !== 'sleep') {
      pet.clicks = [];
      setMode('dizzy', 3200);
      sendTo(petWin, 'pet:effect', { type: 'stars' });
      say('Whoa… everything is spinning 😵‍💫', 3000);
      return;
    }
    if (current?.kind === 'chat') { hideBubble(); return; }
    if (pet.mode === 'sleep') {
      pet.wakeUntil = Date.now() + 2 * 60 * 1000;
      pet.napUntil = 0;
      setMode('alert', 1300);
      say('Huh? I was napping… 😴 Okay, I\'m up!', 3500);
      return;
    }
    if (!settings.pet.reactToClicks) return;
    if (pet.mode === 'dizzy') return;
    const r = Math.random();
    if (r < 0.5) setMode('spin', 850);
    else setMode(r < 0.75 ? 'jump' : 'happy', 1100);
    sendTo(petWin, 'pet:effect', { type: 'hearts' });
    if (Math.random() < 0.6) say(pick(LINES.reactions), 2800);
  });

  // Rubbing the cursor back and forth over the penguin: it blushes, closes its eyes, hearts.
  ipcMain.on('pet:petted', (e) => {
    if (!isFrom(e, petWin)) return;
    if (pet.dragging || pet.mode === 'sleep' || pet.mode === 'fall' || reminderShowing()) return;
    if (pet.mode === 'petted') { pet.until = Date.now() + 1800; return; }
    setMode('petted', 2200);
    sendTo(petWin, 'pet:effect', { type: 'hearts' });
    if (Math.random() < 0.4) say(pick(LINES.petted), 2600);
  });

  ipcMain.on('pet:double-clicked', (e) => { if (isFrom(e, petWin)) openPlanner(); });
  ipcMain.on('pet:context-menu', (e) => { if (isFrom(e, petWin)) showPetMenu(); });

  ipcMain.on('pet:bubble-action', (e, payload) => {
    if (!isFrom(e, petWin) || !isObj(payload)) return;
    handleBubbleAction(String(payload.id), String(payload.action));
  });

  // ----- settings window -----
  ipcMain.handle('settings:get-all', (e) => {
    if (!isFrom(e, settingsWin)) return null;
    return {
      settings, stats, status: statusPayload(), defaultReminders: DEFAULT_REMINDERS,
      version: app.getVersion(), shortcutOk, hasAssetImage: fs.existsSync(ASSET_IMAGE)
    };
  });

  ipcMain.handle('settings:save', (e, next) => {
    if (!isFrom(e, settingsWin) || !isObj(next)) return null;
    applySettings(next);
    return { settings, shortcutOk };
  });

  ipcMain.handle('settings:reset', (e) => {
    if (!isFrom(e, settingsWin)) return null;
    applySettings(clone(DEFAULTS));
    return { settings, shortcutOk };
  });

  ipcMain.handle('stats:adjust', (e, payload) => {
    if (!isFrom(e, settingsWin) || !isObj(payload)) return null;
    const delta = clamp(Math.round(Number(payload.delta) || 0), -50, 50);
    if (delta > 0) logDone(String(payload.id));
    else addCount(String(payload.id), delta);
    return stats;
  });

  ipcMain.handle('stats:clear-today', (e) => {
    if (!isFrom(e, settingsWin)) return null;
    delete stats.days[todayKey()];
    saveStatsSoon();
    sendTo(settingsWin, 'stats:changed', stats);
    return stats;
  });

  ipcMain.handle('reminder:test', (e, id) => {
    if (!isFrom(e, settingsWin)) return false;
    const r = settings.reminders.find((x) => x.id === id);
    if (!r) return false;
    if (!settings.pet.visible) setPetVisible(true);
    pet.wakeUntil = Date.now() + 60 * 1000;
    if (reminderShowing()) hideBubble();
    showReminder(r);
    return true;
  });

  ipcMain.handle('pet:say-now', (e, kind) => {
    if (!isFrom(e, settingsWin)) return false;
    if (!settings.pet.visible) setPetVisible(true);
    pet.wakeUntil = Date.now() + 60 * 1000;
    const valid = ['jokes', 'facts', 'compliments', 'motivation'];
    return say(randomLine(valid.includes(kind) ? kind : undefined) || randomLine('jokes'), undefined, { force: true });
  });

  ipcMain.handle('pet:choose-image', async (e) => {
    if (!isFrom(e, settingsWin)) return null;
    const res = await dialog.showOpenDialog(settingsWin, {
      title: 'Choose a pet image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'gif', 'webp', 'jpg', 'jpeg'] }]
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    const stat = fs.statSync(src);
    if (stat.size > 15 * 1024 * 1024) {
      dialog.showMessageBox(settingsWin, { type: 'warning', message: 'That image is too large (max 15 MB).' });
      return null;
    }
    const name = `custom-pet${ext}`;
    for (const f of fs.readdirSync(USER_DIR)) if (f.startsWith('custom-pet.')) { try { fs.unlinkSync(path.join(USER_DIR, f)); } catch { /* ignore */ } }
    fs.copyFileSync(src, path.join(USER_DIR, name));
    applySettings({ ...settings, pet: { ...settings.pet, image: 'custom', customImage: name } });
    sendTo(petWin, 'pet:image-changed');
    return { settings };
  });

  ipcMain.handle('pet:reset-image', (e) => {
    if (!isFrom(e, settingsWin)) return null;
    applySettings({ ...settings, pet: { ...settings.pet, image: 'default' } });
    sendTo(petWin, 'pet:image-changed');
    return { settings };
  });

  ipcMain.handle('app:pause', (e, minutes) => {
    if (!isFrom(e, settingsWin)) return null;
    const m = Number(minutes);
    pauseFor(m < 0 ? -1 : clamp(Math.round(m) || 30, 1, 24 * 60));
    return statusPayload();
  });

  ipcMain.handle('app:resume', (e) => {
    if (!isFrom(e, settingsWin)) return null;
    resume();
    return statusPayload();
  });

  ipcMain.handle('planner:status', (e) => (isFrom(e, settingsWin) ? plannerStatus() : null));
  ipcMain.handle('planner:unlink', (e) => {
    if (!isFrom(e, settingsWin) || !link) return false;
    link.unlinkAll();
    plannerItems.clear();
    pet.studyUntil = 0;
    rescheduleAll();
    return true;
  });
  ipcMain.handle('pet:bring-here', (e) => { if (isFrom(e, settingsWin)) bringPetHere(); return true; });

  // ----- quick add box -----
  ipcMain.on('quick:submit', (e, text) => {
    if (!isFrom(e, quickWin)) return;
    const t = String(text || '').trim().slice(0, 300);
    quickWin.close();
    if (t) sendPlanner('planner:quick-add', t);
  });
  ipcMain.on('quick:close', (e) => { if (isFrom(e, quickWin)) quickWin.close(); });

  // ----- planner (built in) -----
  ipcMain.on('planner:ready', (e) => {
    if (!isFrom(e, plannerWin)) return;
    plannerReady = true;
    plannerEverRan = true;
    for (const [ch, data] of plannerOutbox.splice(0)) sendTo(plannerWin, ch, data);
  });
  ipcMain.handle('planner:sync', (e, body) => {
    if (!isFrom(e, plannerWin) || !link) return null;
    const res = link.applySync(isObj(body) ? body : {});
    return { ...res, calendar: calendar?.status() };
  });
  ipcMain.handle('planner:info', (e) => (isFrom(e, plannerWin) ? {
    version: app.getVersion(), quickAddShortcut: settings.general.quickAddShortcut, updateReady, calendar: calendar?.status()
  } : null));
  ipcMain.handle('planner:check-updates', (e) => (isFrom(e, plannerWin) ? checkForUpdates(true) : null));
  ipcMain.handle('planner:calendar-set', async (e, url) => {
    if (!isFrom(e, plannerWin) || !calendar) return null;
    try { return await calendar.setUrl(String(url || '').slice(0, 2000)); } catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('planner:calendar-refresh', async (e) => { if (!isFrom(e, plannerWin) || !calendar) return null; await calendar.refresh(); return calendar.status(); });
  ipcMain.handle('planner:join', (e, id) => {
    if (!isFrom(e, plannerWin) || !calendar) return false;
    const url = calendar.joinLink(String(id));
    if (!/^https:\/\//.test(url)) return false;
    shell.openExternal(url);
    return true;
  });
  ipcMain.on('planner:show', (e) => { if (isFrom(e, plannerWin)) openPlanner(); });
  ipcMain.on('planner:pet-settings', (e) => { if (isFrom(e, plannerWin)) openSettings('pet'); });
  ipcMain.on('planner:quick-add-box', (e) => { if (isFrom(e, plannerWin)) openQuickAdd(); });
  ipcMain.on('planner:restart-update', (e) => { if (isFrom(e, plannerWin)) installUpdate(); });
  ipcMain.handle('app:open-data-folder', (e) => { if (isFrom(e, settingsWin)) shell.openPath(USER_DIR); return true; });
}

// ============================================================================
// App lifecycle
// ============================================================================
function quitApp() {
  app.isQuitting = true;
  app.quit();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (handleProtocolArgs(argv)) return;
    if (!settings.pet.visible) setPetVisible(true);
    openPlanner();
  });

  app.setAppUserModelId(APP_ID);

  app.whenReady().then(() => {
    appIcon = loadAppIcon();
    registerAppProtocol();
    registerIpc();
    createPetWindow();
    createTray();
    applyShortcut();
    applyLoginItem();
    startPlannerLink();
    startCalendar();
    startAutoUpdate();
    pruneStats();
    const firstRun = !fs.existsSync(SETTINGS_FILE);
    // The planner runs from the start (hidden), so reminders, timers and quick add work right away.
    createPlannerWindow(firstRun);

    setInterval(tick, TICK_MS);
    setInterval(checkReminders, CHECK_MS);
    setInterval(everySecond, 1000);
    setInterval(() => sendTo(settingsWin, 'app:status', statusPayload()), 60 * 1000);
    checkReminders();

    const launchedByLink = process.argv.some((a) => String(a).startsWith(PROTOCOL + '://'));
    petWin.webContents.once('did-finish-load', () => setTimeout(() => { if (!launchedByLink || !handleProtocolArgs(process.argv)) say(greeting(), 5000); }, 1200));

    screen.on('display-metrics-changed', ensureOnScreen);
    screen.on('display-removed', ensureOnScreen);
    screen.on('display-added', ensureOnScreen);

    // After sleep or lock, start interval timers fresh so reminders don't pile up.
    powerMonitor.on('resume', rescheduleAll);
    powerMonitor.on('unlock-screen', () => {
      rescheduleAll();
      pet.wakeUntil = Date.now() + 60 * 1000;
      if (!inQuietHours()) say(`Welcome back! ${settings.petName} missed you. 💙`, 4000);
    });

    // First run: start with Windows (so reminders never depend on remembering to open it), and say hello in the planner.
    if (firstRun) {
      settings.general.launchAtStartup = true;
      saveSettings();
      applyLoginItem();
    }
  });

  // Stay alive in the tray when all windows are closed.
  app.on('window-all-closed', () => { /* keep running */ });

  app.on('before-quit', () => {
    app.isQuitting = true;
    link?.stop();
    calendar?.stop();
    flushStats();
    saveSettings();
  });

  app.on('will-quit', () => globalShortcut.unregisterAll());
}
