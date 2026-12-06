import { h, icon, dueInfo, parseQuickAdd } from '../util.js';
import { store, actions } from '../store.js';
import { taskRow, emptyState } from '../components.js';
import { emojiPicker, toast } from '../ui.js';

const SMART = [
  { id: ':today', name: 'Today', emoji: '☀️', icon: 'sun' },
  { id: ':upcoming', name: 'Upcoming', emoji: '📅', icon: 'calendar' },
  { id: ':all', name: 'All tasks', emoji: '🗂️', icon: 'list' },
  { id: ':done', name: 'Completed', emoji: '✅', icon: 'check' }
];
const COLORS = ['#7dd3fc', '#f9a8d4', '#a5b4fc', '#86efac', '#fde68a', '#fdba74', '#c4b5fd', '#5eead4'];

let current = sessionStorage.getItem('pb.list') || ':today';
let showDone = false;

function tasksFor(id, all) {
  switch (id) {
    case ':today': return all.filter((t) => !t.done && t.due && dueInfo(t).diffDays <= 0);
    case ':upcoming': return all.filter((t) => !t.done && t.due && dueInfo(t).diffDays > 0);
    case ':all': return all.filter((t) => !t.done);
    case ':done': return all.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    default: return all.filter((t) => t.listId === id && !t.done);
  }
}

function groupOf(t) {
  const d = dueInfo(t);
  if (!d) return 'No date';
  if (d.overdue) return 'Overdue';
  if (d.diffDays === 0) return 'Today';
  if (d.diffDays === 1) return 'Tomorrow';
  if (d.diffDays < 7) return 'This week';
  return 'Later';
}
const GROUP_ORDER = ['Overdue', 'Today', 'Tomorrow', 'This week', 'Later', 'No date'];
const sortTasks = (a, b) => (b.priority - a.priority) || ((a.due ?? Infinity) - (b.due ?? Infinity)) || (a.order - b.order);

export function tasksView(root, ctx) {
  const listsNav = h('nav', { class: 'lists-nav' });
  const headTitle = h('h2', { class: 'tasks-title' });
  const headCount = h('span', { class: 'count-pill' });
  const headActions = h('div', { class: 'row-inline' });
  const search = h('input', { class: 'field search', type: 'search', placeholder: 'Search tasks', 'aria-label': 'Search tasks', oninput: () => paintTasks() });
  const addIn = h('input', { class: 'qa-input', placeholder: 'Add a task… try “Email Sam friday 10am !high”', 'aria-label': 'Add a task' });
  const addForm = h('form', { class: 'quick-add glass compact', onsubmit: (e) => {
    e.preventDefault();
    if (!addIn.value.trim()) return;
    const text = addIn.value;
    addIn.value = '';
    const parsed = parseQuickAdd(text, store.get().lists);
    // Adding inside a list puts it in that list; adding in Today defaults the due date to today.
    if (!current.startsWith(':') && !parsed.listId) parsed.listId = current;
    if (current === ':today' && !parsed.due) parsed.due = new Date().setHours(0, 0, 0, 0);
    ctx.addParsed(parsed, addForm);
  } }, icon('plus', 'icon qa-icon'), addIn, h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Add'));
  const body = h('div', { class: 'task-groups' });

  root.append(h('div', { class: 'page tasks-page' },
    h('aside', { class: 'lists-panel glass rise', style: { '--i': 0 } }, listsNav),
    h('section', { class: 'tasks-main rise', style: { '--i': 1 } },
      h('header', { class: 'tasks-head' }, h('div', { class: 'row-inline' }, headTitle, headCount), h('div', { class: 'row-inline' }, search, headActions)),
      addForm,
      body)));

  // ---------------------------------------------------------------- lists panel
  function paintLists() {
    const s = store.get();
    const item = (id, emoji, name, count, color) => h('button', {
      class: 'list-item' + (current === id ? ' active' : ''), style: color ? { '--c': color } : null,
      onclick: () => { current = id; sessionStorage.setItem('pb.list', id); paintAll(true); }
    }, h('span', { class: 'li-emoji' }, emoji), h('span', { class: 'li-name', text: name }), count ? h('span', { class: 'li-count', text: String(count) }) : null);

    const addListForm = h('form', { class: 'new-list', hidden: true });
    let em = '📝', color = COLORS[0];
    const nameIn = h('input', { class: 'field', placeholder: 'List name', maxlength: 30 });
    const dots = h('div', { class: 'color-dots' }, COLORS.map((c) => h('button', {
      type: 'button', class: 'dot' + (c === color ? ' on' : ''), style: { background: c }, 'aria-label': 'Colour',
      onclick: (e) => { color = c; [...dots.children].forEach((d) => d.classList.toggle('on', d === e.currentTarget)); }
    })));
    addListForm.append(h('div', { class: 'row-inline' }, emojiPicker(em, (v) => { em = v; }), nameIn), dots,
      h('div', { class: 'row-inline' }, h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Create'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { addListForm.hidden = true; } }, 'Cancel')));
    addListForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!nameIn.value.trim()) return;
      const l = actions.addList(nameIn.value, em, color);
      current = l.id;
      paintAll(true);
    });

    listsNav.replaceChildren(
      h('div', { class: 'section-label', text: 'Smart lists' }),
      ...SMART.map((sl) => item(sl.id, sl.emoji, sl.name, sl.id === ':done' ? 0 : tasksFor(sl.id, s.tasks).length)),
      h('div', { class: 'section-label', text: 'My lists' }),
      ...s.lists.map((l) => item(l.id, l.emoji, l.name, tasksFor(l.id, s.tasks).length, l.color)),
      h('button', { class: 'list-item add', onclick: () => { addListForm.hidden = false; nameIn.focus(); } }, icon('plus', 'icon xs'), 'New list'),
      addListForm);
  }

  // ---------------------------------------------------------------- tasks
  function paintTasks(animate = false) {
    const s = store.get();
    const smart = SMART.find((x) => x.id === current);
    const list = s.lists.find((l) => l.id === current);
    if (!smart && !list) { current = ':today'; return paintAll(true); }
    headTitle.textContent = smart ? `${smart.emoji} ${smart.name}` : `${list.emoji} ${list.name}`;
    headActions.replaceChildren(list && !list.system ? h('button', { class: 'btn btn-ghost btn-sm', onclick: () => {
      if (!confirm(`Delete the list "${list.name}"? Its tasks move to Inbox.`)) return;
      actions.deleteList(list.id);
      current = ':today';
      toast({ emoji: '🗑️', title: 'List deleted' });
    } }, icon('trash', 'icon xs'), 'Delete list') : '');
    addForm.hidden = current === ':done';

    const q = search.value.trim().toLowerCase();
    const match = (t) => !q || t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q) || t.tags.some((g) => g.includes(q));
    let tasks = tasksFor(current, s.tasks).filter(match);
    headCount.textContent = String(tasks.length);
    body.classList.toggle('animate', animate);

    const sections = [];
    let idx = 0;
    if (list) {
      // A real list: manual order with drag & drop.
      tasks.sort((a, b) => a.order - b.order);
      const zone = h('div', { class: 'task-list drop-zone' }, tasks.map((t) => taskRow(t, ctx, { showList: false, index: idx++, draggable: !q })));
      enableReorder(zone);
      sections.push(tasks.length ? zone : emptyState(list.emoji, 'This list is empty', 'Add your first task above.'));
      const done = s.tasks.filter((t) => t.listId === list.id && t.done && match(t));
      if (done.length) {
        sections.push(h('button', { class: 'group-toggle', onclick: () => { showDone = !showDone; paintTasks(); } },
          icon('chevron', 'icon xs' + (showDone ? ' rot' : '')), `Completed (${done.length})`));
        if (showDone) sections.push(h('div', { class: 'task-list' }, done.map((t) => taskRow(t, ctx, { showList: false, index: idx++ }))));
      }
    } else if (current === ':done') {
      sections.push(tasks.length ? h('div', { class: 'task-list' }, tasks.map((t) => taskRow(t, ctx, { index: idx++ })))
        : emptyState('🏁', 'Nothing completed yet', 'Finished tasks show up here.'));
    } else {
      const groups = new Map();
      for (const t of tasks.sort(sortTasks)) {
        const g = groupOf(t);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(t);
      }
      for (const g of GROUP_ORDER) {
        if (!groups.has(g)) continue;
        sections.push(h('div', { class: 'group' },
          h('div', { class: `group-label ${g === 'Overdue' ? 'warn' : ''}` }, g, h('span', { class: 'muted', text: ` ${groups.get(g).length}` })),
          h('div', { class: 'task-list' }, groups.get(g).map((t) => taskRow(t, ctx, { index: idx++ })))));
      }
      if (!tasks.length) {
        sections.push(current === ':today'
          ? emptyState('🌅', q ? 'No matches' : 'All clear for today', q ? 'Try a different search.' : 'Enjoy it, or plan something for tomorrow.')
          : emptyState('🧊', q ? 'No matches' : 'Nothing here yet', q ? 'Try a different search.' : 'Add a task with a date to see it here.'));
      }
    }
    body.replaceChildren(...sections);
  }

  function enableReorder(zone) {
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      const dragging = zone.querySelector('.dragging');
      if (!dragging) return;
      const after = [...zone.querySelectorAll('.task:not(.dragging)')].find((el) => {
        const r = el.getBoundingClientRect();
        return e.clientY < r.top + r.height / 2;
      });
      if (after) zone.insertBefore(dragging, after); else zone.append(dragging);
    });
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      const ids = [...zone.querySelectorAll('.task')].map((el) => el.dataset.id);
      store.update((s) => { ids.forEach((id, i) => { const t = s.tasks.find((x) => x.id === id); if (t) t.order = i; }); }, 'tasks');
    });
  }

  function paintAll(animate = false) { paintLists(); paintTasks(animate); }
  paintAll(true);

  return {
    update(topic) { if (topic === 'tasks' || topic === 'all') paintAll(false); },
    destroy() {}
  };
}
