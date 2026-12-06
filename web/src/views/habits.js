import { h, icon, uid, dayKey, addDays, startOfDay, DAY_LETTER } from '../util.js';
import { store, actions } from '../store.js';
import { ring } from '../components.js';
import { tilt } from '../fx.js';
import { modal, emojiPicker, toast } from '../ui.js';

const COLORS = ['#38bdf8', '#f472b6', '#a78bfa', '#34d399', '#fbbf24', '#fb923c', '#5eead4', '#f87171'];

export function habitsView(root, ctx) {
  const grid = h('div', { class: 'habit-grid' });
  root.append(h('div', { class: 'page habits-page' },
    h('header', { class: 'page-head rise', style: { '--i': 0 } },
      h('div', {}, h('h2', { text: 'Habits' }), h('p', { class: 'muted', text: 'Small daily goals. Tap + every time you do one. Keep the streak alive!' })),
      h('button', { class: 'btn btn-primary', onclick: () => editHabit(null) }, icon('plus', 'icon xs'), 'New habit')),
    grid));

  const rings = new Map();

  function card(hb, i) {
    const today = dayKey();
    const n = hb.log[today] || 0;
    const streak = actions.streak(hb);
    const countEl = h('span', { class: 'hc-count', text: String(n) });
    const r = ring(n / hb.goal, { size: 132, stroke: 11, color: hb.color,
      label: h('div', { class: 'ring-label' }, h('span', { class: 'hc-emoji' }, hb.emoji), countEl, h('span', { class: 'muted small', text: `of ${hb.goal}` })) });
    rings.set(hb.id, { r, countEl });
    const week = [...Array(7)].map((_, k) => {
      const d = addDays(startOfDay(), k - 6);
      const v = hb.log[dayKey(d)] || 0;
      return h('div', { class: 'wk' + (k === 6 ? ' today' : ''), title: `${d.toLocaleDateString()} · ${v}/${hb.goal}` },
        h('i', { style: { height: Math.min(100, (v / hb.goal) * 100) + '%', background: hb.color } }),
        h('span', { text: DAY_LETTER[d.getDay()] }));
    });
    const el = h('div', { class: 'habit glass' + (n >= hb.goal ? ' complete' : ''), style: { '--i': i + 1, '--c': hb.color } },
      h('div', { class: 'hc-top' },
        h('div', {}, h('div', { class: 'hc-name', text: hb.name }), h('div', { class: 'muted small', text: `${hb.goal} ${hb.unit} a day` })),
        h('button', { class: 'icon-btn', 'aria-label': 'Edit habit', onclick: () => editHabit(hb) }, icon('edit'))),
      r,
      h('div', { class: 'hc-actions' },
        h('button', { class: 'btn btn-ghost round', 'aria-label': 'Remove one', onclick: () => ctx.bumpHabit(hb.id, -1) }, icon('minus')),
        h('button', { class: 'btn btn-primary round big', 'aria-label': 'Add one', onclick: (e) => ctx.bumpHabit(hb.id, 1, e.currentTarget) }, icon('plus'))),
      h('div', { class: 'hc-foot' },
        h('span', { class: 'streak' + (streak ? ' hot' : '') }, icon('flame', 'icon xs'), streak ? `${streak}-day streak` : 'No streak yet'),
        h('div', { class: 'week' }, week)));
    return tilt(el, { max: 7, lift: 8 });
  }

  function paint() {
    rings.clear();
    const list = store.get().habits;
    grid.replaceChildren(...list.map(card),
      h('button', { class: 'habit add-card', style: { '--i': list.length + 1 }, onclick: () => editHabit(null) },
        h('span', { class: 'add-plus' }, icon('plus')), h('span', { text: 'New habit' })));
  }

  /** Update rings in place so the stroke animates instead of re-rendering. */
  function soft() {
    const st = store.get();
    const today = dayKey();
    if (st.habits.length !== rings.size) return paint();
    for (const hb of st.habits) {
      const x = rings.get(hb.id);
      if (!x) return paint();
      const n = hb.log[today] || 0;
      x.r.setProgress(n / hb.goal);
      x.countEl.textContent = String(n);
    }
    // repaint footers (streak / week) after the ring animation
    clearTimeout(soft.t);
    soft.t = setTimeout(paint, 700);
  }

  function editHabit(hb) {
    const draft = hb ? { ...hb } : { id: uid(), emoji: '⭐', name: '', unit: 'times', goal: 1, color: COLORS[0], log: {} };
    const dots = h('div', { class: 'color-dots' }, COLORS.map((c) => h('button', {
      type: 'button', class: 'dot' + (c === draft.color ? ' on' : ''), style: { background: c }, 'aria-label': 'Colour',
      onclick: (e) => { draft.color = c; [...dots.children].forEach((d) => d.classList.toggle('on', d === e.currentTarget)); }
    })));
    const m = modal(h('form', { class: 'habit-form', onsubmit: (e) => {
      e.preventDefault();
      if (!draft.name.trim()) { toast({ emoji: '✏️', title: 'Give your habit a name' }); return; }
      store.update((s) => {
        const i = s.habits.findIndex((x) => x.id === draft.id);
        if (i >= 0) s.habits[i] = draft; else s.habits.push(draft);
      }, 'habits');
      m.close();
      paint();
    } },
    h('div', { class: 'modal-head' }, h('h2', { text: hb ? 'Edit habit' : 'New habit' }), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => m.close() }, icon('x'))),
    h('div', { class: 'row-inline' }, emojiPicker(draft.emoji, (v) => { draft.emoji = v; }),
      h('input', { class: 'field grow', value: draft.name, placeholder: 'e.g. Meditate', maxlength: 30, oninput: (e) => { draft.name = e.target.value; } })),
    h('div', { class: 'row-inline' },
      h('span', { class: 'muted small', text: 'Goal' }),
      h('input', { type: 'number', class: 'field num', min: 1, max: 50, value: draft.goal, onchange: (e) => { draft.goal = Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))); } }),
      h('input', { class: 'field', value: draft.unit, placeholder: 'times', maxlength: 16, oninput: (e) => { draft.unit = e.target.value || 'times'; } }),
      h('span', { class: 'muted small', text: 'a day' })),
    dots,
    h('div', { class: 'modal-foot' },
      hb ? h('button', { type: 'button', class: 'btn btn-danger btn-sm', onclick: () => {
        if (!confirm(`Delete "${hb.name}" and its history?`)) return;
        store.update((s) => { s.habits = s.habits.filter((x) => x.id !== hb.id); }, 'habits');
        m.close(); paint();
      } }, icon('trash', 'icon xs'), 'Delete') : null,
      h('span', { class: 'spacer' }),
      h('button', { type: 'submit', class: 'btn btn-primary' }, hb ? 'Save' : 'Create habit'))), { cls: 'small-modal' });
    setTimeout(() => m.panel.querySelector('input.field')?.focus(), 50);
  }

  paint();
  return {
    update(topic) { if (topic === 'habits') soft(); else if (topic === 'all') paint(); },
    destroy() { clearTimeout(soft.t); }
  };
}
