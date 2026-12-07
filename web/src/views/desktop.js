// The Penguin page.
// Inside the app: set up your desktop penguin, meeting alerts, calendar and quick add, all on one page.
// In a browser: install, open and link the desktop penguin first.
import { h, icon, fmtTime, dayKey } from '../util.js';
import { store } from '../store.js';
import { switchEl, segmented, toast } from '../ui.js';
import { desktop, DOWNLOAD_URL } from '../desktop.js';

const STATUS = {
  checking: ['⏳', 'Looking for your penguin…', 'One moment.'],
  offline: ['💤', 'Penguin isn’t running', 'Install it, or open it if it’s already installed.'],
  found: ['👀', 'Penguin found!', 'It’s running on this computer. Connect to link it with your planner.'],
  pairing: ['🔗', 'Check your desktop', 'Your penguin is asking to connect. Click Allow in its speech bubble.'],
  denied: ['🙅', 'Not connected', 'The request was declined or timed out. You can try again.'],
  linked: ['💙', 'Linked to your desktop', 'Your penguin is following this planner.']
};

const DEMO = [
  ['💧', 'Drink water', 'A glass keeps the brain happy'],
  ['📞', 'Team call', 'Starts in 10 min · Join'],
  ['🍽️', 'Lunch time', 'Step away from the screen'],
  ['🏆', 'All done today!', 'So proud of you']
];

function demoScreen() {
  const demoBubble = h('div', { class: 'demo-bubble' });
  const walker = h('div', { class: 'demo-walker' }, h('span', { class: 'demo-flip' }, h('span', { class: 'demo-penguin' }, h('i', { class: 'dp-foot l' }), h('i', { class: 'dp-foot r' }))), demoBubble);
  const el = h('div', { class: 'demo-screen', 'aria-hidden': 'true' },
    h('div', { class: 'demo-window' }, h('div', { class: 'dw-bar' }, h('i'), h('i'), h('i')), h('div', { class: 'dw-line w1' }), h('div', { class: 'dw-line w2' }), h('div', { class: 'dw-line w3' })),
    walker,
    h('div', { class: 'demo-taskbar' }, h('i'), h('i'), h('i'), h('span', { class: 'demo-clock', text: '9:41' })));
  let i = 0;
  const paint = () => {
    const [e, t, sub] = DEMO[i++ % DEMO.length];
    demoBubble.classList.remove('pop'); void demoBubble.offsetWidth;
    demoBubble.replaceChildren(h('b', {}, `${e} ${t}`), h('span', { text: sub }));
    demoBubble.classList.add('pop');
  };
  paint();
  const timer = setInterval(paint, 3200);
  return { el, stop: () => clearInterval(timer) };
}

// ---------- shared: the penguin's own settings ----------
function petControls(p) {
  const set = (patch) => desktop.setPet(patch);
  const nameIn = h('input', { class: 'field', value: p.name, maxlength: 30, 'aria-label': 'Penguin name', onchange: (e) => e.target.value.trim() && set({ name: e.target.value.trim() }) });
  const range = (label, key, min, max, step, fmt) => {
    const out = h('span', { class: 'range-val' }, fmt(p[key]));
    const input = h('input', { type: 'range', class: 'range', min, max, step, value: p[key], 'aria-label': label,
      oninput: (e) => { out.textContent = fmt(Number(e.target.value)); },
      onchange: (e) => set({ [key]: Number(e.target.value) }) });
    return { key, row: h('label', { class: 'form-row' }, h('span', { text: label }), h('div', { class: 'range-wrap' }, input, out)), input, out, fmt };
  };
  const size = range('Size', 'size', 36, 150, 2, (v) => `${v}px`);
  const speed = range('Walking speed', 'speed', 1, 5, 1, (v) => ['', 'Slow', 'Easy', 'Normal', 'Brisk', 'Zoomy'][v] || v);
  const sw = (label, key, sub) => h('div', { class: 'form-row' }, h('span', {}, label, sub ? h('small', { class: 'muted', text: ' ' + sub }) : ''), switchEl(!!p[key], (v) => set({ [key]: v }), label));
  const chatter = segmented([['0', 'Off'], ['15', '15m'], ['30', '30m'], ['60', '1h']], String([0, 15, 30, 60].includes(p.chatterMinutes) ? p.chatterMinutes : 15), (v) => set({ chatterMinutes: Number(v) }));
  const el = h('div', { class: 'settings' },
    h('label', { class: 'form-row' }, h('span', { text: 'Name' }), nameIn),
    sw('Show on desktop', 'visible'),
    sw('Walk around', 'walking'),
    size.row, speed.row,
    h('div', { class: 'form-row' }, h('span', {}, 'Chats & jokes', h('small', { class: 'muted', text: ' every' })), chatter),
    sw('Sounds', 'sound'),
    sw('Sleep at night', 'quietHours', '(quiet hours)'),
    sw('Windows notifications too', 'notifications'),
    sw('Start with Windows', 'launchAtStartup', '(recommended)'));
  return {
    el,
    // The penguin may also be changed from its own window: keep the sliders in step.
    refresh(next) {
      for (const r of [size, speed]) {
        if (document.activeElement !== r.input && Number(r.input.value) !== next[r.key]) { r.input.value = next[r.key]; r.out.textContent = r.fmt(next[r.key]); }
      }
      if (document.activeElement !== nameIn && nameIn.value !== next.name) nameIn.value = next.name;
    }
  };
}

function behaviour({ unlink }) {
  const prefs = desktop.prefs();
  const sw = (label, key, sub) => h('div', { class: 'form-row' }, h('span', {}, label, h('br'), h('small', { class: 'muted', text: sub })), switchEl(!!prefs[key], (v) => desktop.setPref(key, v), label));
  return h('div', { class: 'settings' },
    sw('Study with me', 'focusBuddy', 'Reads along during focus sessions and cheers when they end'),
    sw('Celebrate', 'celebrate', 'Dances when you finish tasks or reach habit goals'),
    sw('Notice new tasks', 'taskAdded', 'Says “Got it!” when you add one'),
    h('div', { class: 'modal-foot' },
      h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { desktop.signal({ type: 'poke', name: store.get().user.name }); toast({ emoji: '👋', title: 'Look at your desktop!', timeout: 2500 }); } }, '👋 Wave at me'),
      h('span', { class: 'spacer' }),
      desktop.bridge ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => desktop.bridge.openPetSettings() }, icon('cog', 'icon xs'), 'More penguin settings') : '',
      unlink ? h('button', { class: 'btn btn-danger btn-sm', onclick: unlink }, 'Unlink') : ''));
}

// ============================================================================
// Inside the app
// ============================================================================
function inAppView(root, ctx) {
  const app = desktop.bridge;
  const demo = demoScreen();
  const shortcut = h('kbd', { text: 'Ctrl + Alt + N' });
  app.info().then((i) => { if (i?.quickAddShortcut) shortcut.textContent = i.quickAddShortcut.replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + '); });

  // ---------- meetings & calls ----------
  const lead = segmented([['0', 'Off'], ['5', '5 min'], ['10', '10 min'], ['15', '15 min']], String(desktop.prefs().meetingLead ?? 10),
    (v) => desktop.setPref('meetingLead', Number(v)));
  const meetings = h('section', { class: 'card glass rise', style: { '--i': 2 } },
    h('div', { class: 'card-head' }, h('h3', { text: '📞 Meetings & calls' })),
    h('p', { class: 'muted small', text: 'Anything with words like meeting, call, standup, interview, appointment, Zoom or Teams gets the loud treatment: a heads-up before it starts, then the penguin drops into the middle of your screen and keeps nudging until you answer. It still comes through during quiet hours and pauses.' }),
    h('div', { class: 'settings' }, h('div', { class: 'form-row' }, h('span', { text: 'Heads-up before it starts' }), lead)));

  // ---------- calendar ----------
  const calBody = h('div', { class: 'cal-body' });
  const calendarCard = h('section', { class: 'card glass rise', style: { '--i': 3 } },
    h('div', { class: 'card-head' }, h('h3', { text: '📅 Your calendar' })), calBody);
  let calEditing = false;
  function paintCalendar() {
    const c = desktop.calendar();
    if (!c?.connected || calEditing) { calBody.replaceChildren(calendarForm(c)); return; }
    const now = Date.now();
    const soon = (c.events || []).filter((e) => !e.allDay && e.end > now && e.start < now + 2 * 86400000).slice(0, 8);
    const dayLabel = (t) => (dayKey(new Date(t)) === dayKey() ? 'Today' : dayKey(new Date(t)) === dayKey(new Date(now + 86400000)) ? 'Tomorrow' : new Date(t).toLocaleDateString([], { weekday: 'short' }));
    calBody.replaceChildren(
      h('div', { class: 'cal-status muted small' }, c.error ? h('span', { class: 'warn-text', text: '⚠️ ' + c.error }) : `✅ Connected (${c.host}). Checked ${c.fetchedAt ? fmtTime(new Date(c.fetchedAt)) : 'just now'}.`),
      soon.length
        ? h('ul', { class: 'cal-list' }, soon.map((e) => h('li', { class: 'cal-item' + (e.start <= now ? ' live' : '') },
          h('span', { class: 'cal-when' }, h('b', { text: fmtTime(new Date(e.start)) }), h('small', { class: 'muted', text: dayLabel(e.start) })),
          h('span', { class: 'cal-title' }, e.title, e.where ? h('small', { class: 'muted', text: e.where }) : ''),
          e.join ? h('button', { class: 'btn btn-primary btn-sm', onclick: () => app.join(e.id) }, 'Join') : '')))
        : h('p', { class: 'muted small', text: 'Nothing on your calendar in the next two days.' }),
      h('div', { class: 'modal-foot' },
        h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => { const s = await app.refreshCalendar(); if (s) desktop.setCalendar(s); } }, icon('reset', 'icon xs'), 'Refresh'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { calEditing = true; paintCalendar(); } }, 'Change link'),
        h('button', { class: 'btn btn-danger btn-sm', onclick: async () => { const s = await app.setCalendar(''); desktop.setCalendar(s); toast({ emoji: '📅', title: 'Calendar disconnected' }); } }, 'Disconnect')));
  }
  function calendarForm(c) {
    const err = h('div', { class: 'form-error', role: 'alert', text: c?.error && !c.connected ? c.error : '' });
    const input = h('input', { class: 'field', type: 'url', placeholder: 'Paste your calendar’s secret iCal link (https://…ics)', 'aria-label': 'Calendar link', spellcheck: 'false' });
    const btn = h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Connect');
    const form = h('form', { class: 'cal-form', onsubmit: async (e) => {
      e.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      btn.disabled = true; btn.textContent = 'Connecting…'; err.textContent = '';
      const s = await app.setCalendar(input.value.trim());
      btn.disabled = false; btn.textContent = 'Connect';
      if (!s || s.error) { err.textContent = s?.error || 'That didn’t work. Check the link and try again.'; return; }
      desktop.setCalendar(s);
      if (s.error) { err.textContent = s.error; return; }
      calEditing = false;
      paintCalendar();
      ctx.sound('goal');
      toast({ emoji: '📅', title: 'Calendar connected!', text: 'Your meetings will now pop up on the penguin, with a Join button when there’s a link.', timeout: 5000 });
    } }, h('div', { class: 'row-inline' }, input, btn), err);
    return h('div', {},
      h('p', { class: 'muted small', text: 'Connect once and your meetings show up by themselves: a heads-up before each one, and a Join button for Zoom, Teams and Meet.' }),
      form,
      h('details', { class: 'cal-help' }, h('summary', { text: 'Where do I find this link?' }),
        h('ul', {},
          h('li', {}, h('b', { text: 'Google Calendar: ' }), 'open calendar.google.com, then Settings ⚙ → click your calendar on the left → “Integrate calendar” → copy “Secret address in iCal format”.'),
          h('li', {}, h('b', { text: 'Outlook / Microsoft 365: ' }), 'Settings ⚙ → Calendar → Shared calendars → “Publish a calendar” → choose “Can view all details” → Publish → copy the ICS link.'),
          h('li', {}, h('b', { text: 'Apple iCloud: ' }), 'in the Calendar app, share the calendar as a Public Calendar and copy the link.')),
        h('p', { class: 'muted small', text: 'The link stays on this computer. Penguin Buddy only reads your calendar; it never changes it.' })),
      c?.connected ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { calEditing = false; paintCalendar(); } }, 'Cancel') : '');
  }

  // ---------- quick add ----------
  const quick = h('section', { class: 'card glass rise', style: { '--i': 4 } },
    h('div', { class: 'card-head' }, h('h3', { text: '⚡ Add from anywhere' })),
    h('p', { class: 'muted small' }, 'Press ', shortcut, ' in any app (or right-click the penguin) and type it like you’d say it: “Call Ravi at 3pm”, “Lunch in 20 min”, “Team meeting tomorrow 10am”.'),
    h('div', { class: 'modal-foot' }, h('button', { class: 'btn btn-primary btn-sm', onclick: () => app.openQuickAdd() }, '⚡ Try it now')));

  // ---------- version & updates ----------
  const verText = h('p', { class: 'muted small', text: 'Checking…' });
  const verBtn = h('button', { class: 'btn btn-ghost btn-sm' }, '🔄 Check for updates');
  let ready = '';
  const showReady = (v) => { ready = v; verBtn.textContent = `⬆️ Restart to update to ${v}`; verBtn.className = 'btn btn-primary btn-sm'; };
  app.info().then((i) => {
    verText.textContent = `You’re using Penguin Buddy ${i?.version || ''}. It updates itself; this is just to check now.`;
    if (i?.updateReady) showReady(i.updateReady);
  });
  verBtn.onclick = async () => {
    if (ready) { app.restartToUpdate(); return; }
    verBtn.disabled = true; verBtn.textContent = 'Checking…';
    const r = await app.checkUpdates().catch(() => null);
    verBtn.disabled = false; verBtn.textContent = '🔄 Check for updates';
    const msg = { latest: '✅ You’re on the latest version.', downloading: `⬇️ Version ${r?.version} found. Downloading; your penguin will ask to restart in a moment.`,
      ready: '', dev: 'Updates only work in the installed app.', error: '🌐 Couldn’t reach the update server. Check your internet and try again.' }[r?.state] ?? '🌐 Couldn’t check right now.';
    if (r?.state === 'ready') showReady(r.version);
    if (msg) verText.textContent = msg;
  };
  const verCard = h('section', { class: 'card glass rise', style: { '--i': 7 } },
    h('div', { class: 'card-head' }, h('h3', { text: 'ℹ️ Version' })), verText, h('div', { class: 'modal-foot' }, verBtn));

  // ---------- penguin ----------
  const petCard = h('section', { class: 'card glass rise', style: { '--i': 5 } }, h('div', { class: 'card-head' }, h('h3', { text: '🐧 Your penguin' })));
  const whatCard = h('section', { class: 'card glass rise', style: { '--i': 6 } }, h('div', { class: 'card-head' }, h('h3', { text: '✨ What it does' })), behaviour({}));
  let petCtl = null;
  function paintPet() {
    const p = desktop.pet();
    if (!p) return;
    if (petCtl) { petCtl.refresh(p); return; }
    petCtl = petControls(p);
    petCard.append(petCtl.el);
  }

  root.append(h('div', { class: 'page desktop-page' },
    h('header', { class: 'page-head rise', style: { '--i': 0 } },
      h('div', {}, h('h2', { text: 'Your penguin' }),
        h('p', { class: 'muted', text: 'It lives on your desktop and makes sure you don’t miss meals, water, meetings or calls, even when this window is closed.' }))),
    h('section', { class: 'dk-hero glass rise', style: { '--i': 1 } }, demo.el,
      h('div', { class: 'dk-side' },
        h('div', { class: 'dk-status s-linked' }, h('span', { class: 'dk-status-emoji' }, '💙'),
          h('div', {}, h('b', { text: 'On your desktop' }), h('div', { class: 'muted small', text: 'Close this window any time: your penguin keeps watch from the taskbar. Click it to come back here.' }))),
        h('div', { class: 'dk-always' },
          h('div', {}, '⏰ ', h('b', { text: 'Reminders & tasks' }), h('div', { class: 'muted small', text: 'Pop up on the penguin. Done and Snooze right there.' })),
          h('div', {}, '👋 ', h('b', { text: 'While you were away' }), h('div', { class: 'muted small', text: 'Step away and it holds everyday reminders, then shows one short summary when you’re back.' }))))),
    h('div', { class: 'dk-grid' }, meetings, calendarCard, quick, petCard, whatCard, verCard)));

  const paint = () => { paintPet(); if (!calBody.contains(document.activeElement)) paintCalendar(); };
  paint();
  const off = desktop.subscribe(paint);
  return { update() {}, destroy() { off(); demo.stop(); } };
}

// ============================================================================
// In a browser: install, open and link
// ============================================================================
export function desktopView(root, ctx) {
  if (desktop.embedded) return inAppView(root, ctx);
  const demo = demoScreen();

  const statusEl = h('div', { class: 'dk-status' });
  const steps = h('ol', { class: 'dk-steps' });
  const linkedArea = h('div', { class: 'dk-linked' });
  let installer = null;   // true / false once checked
  fetch(DOWNLOAD_URL, { method: 'HEAD', cache: 'no-store' })
    .then((r) => { installer = r.ok && !(r.headers.get('content-type') || '').includes('text/html'); paint(); })
    .catch(() => { installer = false; paint(); });

  root.append(h('div', { class: 'page desktop-page' },
    h('header', { class: 'page-head rise', style: { '--i': 0 } },
      h('div', {}, h('h2', { text: 'Desktop buddy' }),
        h('p', { class: 'muted', text: 'Your penguin walks on your desktop and brings this planner with it: reminders, tasks due, focus sessions and cheers. It works even when this tab is closed.' }))),
    h('section', { class: 'dk-hero glass rise', style: { '--i': 1 } }, demo.el, h('div', { class: 'dk-side' }, statusEl, steps)),
    linkedArea));

  function step(n, done, title, body, action) {
    return h('li', { class: 'dk-step' + (done ? ' done' : ''), style: { '--i': n } },
      h('span', { class: 'dk-num' }, done ? icon('check') : String(n)),
      h('div', { class: 'dk-step-body' }, h('b', { text: title }), h('p', { class: 'muted small', text: body }), action || ''));
  }

  function paint() {
    const st = desktop.status();
    const [emoji, title, text] = STATUS[st] || STATUS.checking;
    statusEl.className = `dk-status s-${st}`;
    statusEl.replaceChildren(h('span', { class: 'dk-status-emoji' }, emoji),
      h('div', {}, h('b', { text: title }), h('div', { class: 'muted small', text })),
      st === 'offline' || st === 'denied' ? h('button', { class: 'icon-btn', title: 'Check again', 'aria-label': 'Check again', onclick: () => desktop.recheck() }, icon('reset')) : '');

    const running = st === 'found' || st === 'pairing' || st === 'linked';
    const linked = st === 'linked';
    const dl = installer
      ? h('a', { class: 'btn btn-primary btn-sm', href: DOWNLOAD_URL, download: 'PenguinBuddySetup.exe' }, icon('download', 'icon xs'), 'Download for Windows')
      : h('span', { class: 'muted small', text: installer === null ? 'Checking…' : 'The installer isn’t in this build yet.' });
    steps.replaceChildren(
      step(1, running, 'Install Penguin Buddy for Windows', 'One app with the penguin and this planner built in. Install it once.', running ? '' : dl),
      step(2, running, 'Open your penguin', 'It starts in the system tray and walks along your taskbar.',
        running ? '' : h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { desktop.open(); toast({ emoji: '🐧', title: 'Opening your penguin…', text: 'If your browser asks, allow it to open Penguin Buddy.', timeout: 4500 }); } }, '🐧 Open penguin')),
      step(3, linked, 'Connect it to this planner', 'Your penguin asks on the desktop first. Click Allow there.',
        linked ? '' : h('button', { class: 'btn btn-primary btn-sm', disabled: !running || st === 'pairing', onclick: connect }, st === 'pairing' ? 'Waiting for Allow…' : '🔗 Connect')));
    paintLinked(linked);
  }

  async function connect() {
    const ok = await desktop.pair();
    if (ok) { ctx.sound('goal'); ctx.scene?.celebrate(); toast({ emoji: '💙', title: 'Linked!', text: 'Your penguin now follows this planner.', timeout: 4000 }); }
    else if (desktop.status() === 'denied') toast({ emoji: '🙅', title: 'Not connected', text: 'The penguin didn’t get an Allow. Try again any time.', tone: 'warn' });
  }

  let linkedBuilt = false, petCtl = null;
  function paintLinked(linked) {
    if (!linked) { linkedArea.replaceChildren(); linkedBuilt = false; return; }
    const p = desktop.pet();
    if (!p) return;
    if (linkedBuilt) { petCtl?.refresh(p); return; }
    linkedBuilt = true;
    petCtl = petControls(p);
    linkedArea.replaceChildren(
      h('div', { class: 'dk-grid' },
        h('section', { class: 'card glass rise', style: { '--i': 2 } }, h('div', { class: 'card-head' }, h('h3', { text: '🐧 Your penguin' })), petCtl.el),
        h('section', { class: 'card glass rise', style: { '--i': 3 } }, h('div', { class: 'card-head' }, h('h3', { text: '✨ What it does' })), behaviour({ unlink: () => {
          if (!confirm('Unlink the desktop penguin? It goes back to its own reminders.')) return;
          desktop.unlink();
          toast({ emoji: '🔌', title: 'Unlinked' });
        } }))));
  }

  paint();
  const off = desktop.subscribe(paint);
  return { update() {}, destroy() { off(); demo.stop(); } };
}
