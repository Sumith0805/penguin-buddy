import { h, icon, uid, dayKey, fmtHHMM, relTime, DAY_LETTER, DAY_SHORT } from '../util.js';
import { store } from '../store.js';
import { nextFire, askNotificationPermission } from '../scheduler.js';
import { switchEl, segmented, emojiPicker, toast } from '../ui.js';
import { tilt } from '../fx.js';

function describe(r) {
  const days = r.days.length === 7 ? 'Every day'
    : r.days.join() === '1,2,3,4,5' ? 'Weekdays'
    : r.days.join() === '0,6' ? 'Weekends'
    : r.days.map((d) => DAY_SHORT[d]).join(', ');
  if (r.type === 'once') return `Once · ${new Date(r.date + 'T00:00').toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${fmtHHMM(r.at)}`;
  if (r.type === 'daily') return `${days} at ${fmtHHMM(r.at)}`;
  return `Every ${r.every} min · ${fmtHHMM(r.from)}–${fmtHHMM(r.to)} · ${days}`;
}

export function remindersView(root, ctx) {
  const grid = h('div', { class: 'rem-grid' });
  const banner = h('div', { class: 'banner glass rise', style: { '--i': 1 } });
  root.append(h('div', { class: 'page reminders-page' },
    h('header', { class: 'page-head rise', style: { '--i': 0 } },
      h('div', {}, h('h2', { text: 'Reminders' }), h('p', { class: 'muted', text: 'Gentle nudges for water, breaks, bedtime, and anything else. Click a card to edit it.' })),
      h('button', { class: 'btn btn-primary', onclick: () => addNew() }, icon('plus', 'icon xs'), 'New reminder')),
    banner, grid));

  let editing = null;            // id of the card being edited (its back face is showing)
  const countdowns = new Map();  // id -> element

  function paintBanner() {
    const supported = 'Notification' in window;
    const perm = supported ? Notification.permission : 'unsupported';
    const on = store.get().settings.notifications && perm === 'granted';
    banner.hidden = on || perm === 'unsupported';
    banner.replaceChildren(
      h('span', { class: 'banner-emoji' }, '🔔'),
      h('div', { class: 'banner-text' },
        h('b', { text: 'Get reminders even when this tab is in the background' }),
        h('span', { class: 'muted small', text: perm === 'denied' ? 'Notifications are blocked. Allow them in your browser’s site settings.' : 'The penguin will still pop up here, and your system will show a notification too.' })),
      perm !== 'denied' ? h('button', { class: 'btn btn-primary btn-sm', onclick: async () => {
        const res = await askNotificationPermission();
        store.update((s) => { s.settings.notifications = res === 'granted'; }, 'settings');
        paintBanner();
        if (res === 'granted') toast({ emoji: '🔔', title: 'Notifications on', text: 'You’ll get a ping when a reminder is due.' });
      } }, 'Turn on') : null);
  }

  function card(r, i) {
    const front = h('div', { class: 'face front' },
      h('div', { class: 'rc-top' },
        h('span', { class: 'rc-emoji' }, r.emoji),
        switchEl(r.enabled, (v) => store.update((s) => { const x = s.reminders.find((y) => y.id === r.id); x.enabled = v; x.snoozeUntil = 0; if (v) x.lastFired = Date.now(); }, 'reminders'), 'Enabled')),
      h('div', { class: 'rc-title', text: r.title }),
      h('div', { class: 'rc-when', text: describe(r) }),
      r.note ? h('div', { class: 'rc-note muted small', text: r.note }) : null,
      h('div', { class: 'rc-foot' },
        (() => { const el = h('span', { class: 'rc-next' }); countdowns.set(r.id, el); return el; })(),
        h('div', { class: 'row-inline' },
          h('button', { class: 'icon-btn', title: 'Edit', 'aria-label': 'Edit reminder', onclick: (e) => { e.stopPropagation(); flip(r.id); } }, icon('edit')),
          h('button', { class: 'icon-btn', title: 'Delete', 'aria-label': 'Delete reminder', onclick: (e) => { e.stopPropagation(); remove(r.id); } }, icon('trash')))));

    const el = h('div', { class: 'rem-card' + (r.enabled ? '' : ' off') + (editing === r.id ? ' flipped' : ''), style: { '--i': i }, dataset: { id: r.id } },
      h('div', { class: 'flip-inner' }, h('div', { class: 'face-wrap glass' }, front), h('div', { class: 'face-wrap back glass' }, editor(r))));
    front.addEventListener('click', (e) => { if (!e.target.closest('button, label, input')) flip(r.id); });
    return tilt(el, { max: 6, lift: 4 });
  }

  function editor(r) {
    const draft = JSON.parse(JSON.stringify(r));
    const fields = h('div', { class: 'type-fields' });
    const paintFields = () => {
      const t = draft.type;
      const timeIn = (key) => h('input', { type: 'time', class: 'field', value: draft[key], onchange: (e) => { if (e.target.value) draft[key] = e.target.value; } });
      fields.replaceChildren(
        t === 'once' ? h('div', { class: 'row-inline' },
          h('input', { type: 'date', class: 'field', value: draft.date, onchange: (e) => { if (e.target.value) draft.date = e.target.value; } }), timeIn('at')) : null,
        t === 'daily' ? h('div', { class: 'row-inline' }, h('span', { class: 'muted small', text: 'At' }), timeIn('at')) : null,
        t === 'interval' ? h('div', { class: 'row-inline wrap' },
          h('span', { class: 'muted small', text: 'Every' }),
          h('input', { type: 'number', class: 'field num', min: 1, max: 720, value: draft.every, onchange: (e) => { draft.every = Math.max(1, Math.min(720, Math.round(Number(e.target.value) || 60))); } }),
          h('span', { class: 'muted small', text: 'min, from' }), timeIn('from'), h('span', { class: 'muted small', text: 'to' }), timeIn('to')) : null,
        t !== 'once' ? h('div', { class: 'days' }, DAY_LETTER.map((L, d) => h('button', {
          type: 'button', class: 'day' + (draft.days.includes(d) ? ' on' : ''), title: DAY_SHORT[d],
          onclick: (e) => {
            const set = new Set(draft.days);
            set.has(d) ? set.delete(d) : set.add(d);
            draft.days = [...set].sort();
            e.currentTarget.classList.toggle('on', set.has(d));
          }
        }, L))) : null);
    };
    paintFields();
    return h('form', { class: 'face back-form', onsubmit: (e) => {
      e.preventDefault();
      if (!draft.title.trim()) draft.title = 'Reminder';
      if (draft.type !== 'once' && !draft.days.length) draft.days = [0, 1, 2, 3, 4, 5, 6];
      store.update((s) => {
        const i = s.reminders.findIndex((x) => x.id === r.id);
        // Don't fire past slots of the new schedule right away.
        draft.lastFired = Date.now();
        draft.snoozeUntil = 0;
        if (draft.type === 'once') draft.enabled = true;
        if (i >= 0) s.reminders[i] = draft;
      }, 'reminders');
      editing = null;
      paint();
    } },
    h('div', { class: 'row-inline' }, emojiPicker(draft.emoji, (v) => { draft.emoji = v; }),
      h('input', { class: 'field grow', value: draft.title, placeholder: 'Title', maxlength: 60, oninput: (e) => { draft.title = e.target.value; } })),
    h('input', { class: 'field', value: draft.note, placeholder: 'Message (optional)', maxlength: 140, oninput: (e) => { draft.note = e.target.value; } }),
    segmented([['once', 'Once'], ['daily', 'Daily'], ['interval', 'Repeat']], draft.type, (v) => { draft.type = v; paintFields(); }),
    fields,
    h('div', { class: 'row-inline end' },
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => {
        if (r.title === '' ) { remove(r.id, true); return; }
        editing = null; paint();
      } }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Save')));
  }

  function flip(id) {
    editing = editing === id ? null : id;
    grid.querySelectorAll('.rem-card').forEach((c) => c.classList.toggle('flipped', c.dataset.id === editing));
  }

  function addNew() {
    const now = new Date();
    const r = {
      id: uid(), emoji: '⏰', title: '', note: '', type: 'daily', every: 60, from: '09:00', to: '21:00',
      at: `${String((now.getHours() + 1) % 24).padStart(2, '0')}:00`, date: dayKey(now),
      days: [0, 1, 2, 3, 4, 5, 6], enabled: true, lastFired: Date.now(), snoozeUntil: 0
    };
    store.update((s) => { s.reminders.unshift(r); }, 'reminders-silent');
    editing = r.id;
    paint();
    setTimeout(() => grid.querySelector(`.rem-card[data-id="${r.id}"] .back input.field`)?.focus(), 450);
  }

  function remove(id, silent = false) {
    let removed = null, index = 0;
    store.update((s) => { index = s.reminders.findIndex((x) => x.id === id); if (index >= 0) removed = s.reminders.splice(index, 1)[0]; }, 'reminders');
    if (editing === id) editing = null;
    paint();
    if (removed && !silent) toast({ emoji: '🗑️', title: 'Reminder deleted', text: removed.title, timeout: 6000,
      actions: [{ label: 'Undo', primary: true, onClick: () => { store.update((s) => { s.reminders.splice(index, 0, removed); }, 'reminders'); paint(); } }] });
  }

  function paint() {
    countdowns.clear();
    const list = store.get().reminders;
    grid.replaceChildren(
      ...list.map(card),
      h('button', { class: 'rem-card add-card', style: { '--i': list.length }, onclick: () => addNew() },
        h('span', { class: 'add-plus' }, icon('plus')), h('span', { text: 'New reminder' })));
    tickCountdowns();
  }

  function tickCountdowns() {
    const now = Date.now();
    for (const r of store.get().reminders) {
      const el = countdowns.get(r.id);
      if (!el) continue;
      const at = nextFire(r, now);
      el.textContent = !r.enabled ? 'Off' : at ? (r.snoozeUntil > now ? 'Snoozed · ' : 'Next in ') + relTime(at - now) : 'Done';
      el.classList.toggle('soon', !!at && at - now < 5 * 60000);
    }
  }

  paintBanner();
  paint();
  const timer = setInterval(tickCountdowns, 1000);

  return {
    update(topic) {
      if (topic === 'tick' || topic === 'reminders-silent') return;
      if (topic === 'settings') { paintBanner(); return; }
      if (!editing) paint();
    },
    destroy() {
      clearInterval(timer);
      // Drop a brand-new reminder that was never named.
      store.update((s) => { s.reminders = s.reminders.filter((r) => r.title !== '' || r.id !== editing); }, 'reminders-silent');
    }
  };
}
