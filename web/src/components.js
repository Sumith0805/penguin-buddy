import { h, icon, dueInfo } from './util.js';
import { store } from './store.js';
import { openTaskDrawer } from './ui.js';

const PRIO = ['', 'low', 'med', 'high'];

/** One task row. ctx.completeTask(id, checkboxEl) handles completion effects. */
export function taskRow(task, ctx, { showList = true, index = 0, draggable = false } = {}) {
  const s = store.get();
  const list = s.lists.find((l) => l.id === task.listId);
  const due = dueInfo(task);
  const subsDone = task.subtasks.filter((x) => x.done).length;

  const check = h('button', {
    class: 'check' + (task.done ? ' on' : ''), 'aria-label': task.done ? 'Mark as not done' : 'Mark as done',
    onclick: (e) => { e.stopPropagation(); ctx.completeTask(task.id, check); }
  }, h('svg:svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('svg:path', { d: 'M5 12.5l4.5 4.5L19 7.5' })));

  const meta = h('div', { class: 'task-meta' },
    due ? h('span', { class: `chip due ${due.tone}` }, icon('calendar', 'icon xs'), due.label) : null,
    task.repeat !== 'none' ? h('span', { class: 'chip' }, icon('repeat', 'icon xs'), task.repeat) : null,
    showList && list && list.id !== 'inbox' ? h('span', { class: 'chip list-chip', style: { '--c': list.color } }, `${list.emoji} ${list.name}`) : null,
    task.subtasks.length ? h('span', { class: 'chip' }, icon('list', 'icon xs'), `${subsDone}/${task.subtasks.length}`) : null,
    task.notes ? h('span', { class: 'chip', title: 'Has notes' }, icon('note', 'icon xs')) : null,
    ...task.tags.map((t) => h('span', { class: 'chip tag', text: '#' + t }))
  );

  const row = h('div', {
    class: `task glass-row ${task.done ? 'done' : ''} prio-${PRIO[task.priority] || 'none'}`,
    style: { '--i': index }, tabindex: 0, role: 'button', dataset: { id: task.id },
    onclick: () => openTaskDrawer(task.id),
    onkeydown: (e) => {
      if (e.key === 'Enter') openTaskDrawer(task.id);
      if (e.key === ' ') { e.preventDefault(); ctx.completeTask(task.id, check); }
    }
  },
  draggable ? h('span', { class: 'grip', title: 'Drag to reorder' }, icon('grip')) : null,
  check,
  h('div', { class: 'task-main' },
    h('div', { class: 'task-title', text: task.title }),
    meta.childElementCount ? meta : null),
  task.priority ? h('span', { class: `prio-flag p${task.priority}`, title: ['', 'Low', 'Medium', 'High'][task.priority] + ' priority' }, icon('flag')) : null);

  if (draggable) {
    row.draggable = true;
    row.addEventListener('dragstart', (e) => { row.classList.add('dragging'); e.dataTransfer.setData('text/plain', task.id); e.dataTransfer.effectAllowed = 'move'; });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
  }
  return row;
}

/** Circular progress ring (SVG) with animated stroke. */
export function ring(progress, { size = 64, stroke = 7, color = 'var(--ice)', label = null } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const fg = h('svg:circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: color, 'stroke-width': stroke, 'stroke-linecap': 'round',
    'stroke-dasharray': c, 'stroke-dashoffset': c, class: 'ring-fg' });
  const svg = h('svg:svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'ring' },
    h('svg:circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'var(--ring-bg)', 'stroke-width': stroke }),
    fg);
  const wrap = h('div', { class: 'ring-wrap', style: { width: size + 'px', height: size + 'px' } }, svg, label);
  const set = (p) => { fg.style.strokeDashoffset = String(c * (1 - Math.max(0, Math.min(1, p)))); };
  requestAnimationFrame(() => requestAnimationFrame(() => set(progress)));
  wrap.setProgress = set;
  return wrap;
}

/** Sparkline that draws itself in. */
export function sparkline(values, { w = 120, h: hgt = 36, color = 'var(--ice)' } = {}) {
  const max = Math.max(1, ...values);
  const step = w / Math.max(1, values.length - 1);
  const pts = values.map((v, i) => [i * step, hgt - 4 - (v / max) * (hgt - 8)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = d + ` L ${w} ${hgt} L 0 ${hgt} Z`;
  const id = 'g' + Math.random().toString(36).slice(2, 7);
  return h('svg:svg', { viewBox: `0 0 ${w} ${hgt}`, class: 'spark', preserveAspectRatio: 'none' },
    h('svg:defs', {}, h('svg:linearGradient', { id, x1: 0, x2: 0, y1: 0, y2: 1 },
      h('svg:stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '.35' }),
      h('svg:stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0' }))),
    h('svg:path', { d: area, fill: `url(#${id})`, class: 'spark-area' }),
    h('svg:path', { d, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'spark-line', pathLength: 1 }),
    h('svg:circle', { cx: pts[pts.length - 1][0], cy: pts[pts.length - 1][1], r: 3, fill: color, class: 'spark-dot' }));
}

export function emptyState(emoji, title, text) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-emoji' }, emoji), h('div', { class: 'empty-title', text: title }), h('div', { class: 'muted', text }));
}
