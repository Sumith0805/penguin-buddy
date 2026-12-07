'use strict';
// The planner window's bridge to the app: a small, fixed API (no Node, no raw IPC).
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (callback) => {
  const handler = (_event, data) => callback(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('penguinApp', {
  embedded: true,
  ready: () => ipcRenderer.send('planner:ready'),
  show: () => ipcRenderer.send('planner:show'),
  sync: (body) => ipcRenderer.invoke('planner:sync', body),
  info: () => ipcRenderer.invoke('planner:info'),
  setCalendar: (url) => ipcRenderer.invoke('planner:calendar-set', String(url || '')),
  refreshCalendar: () => ipcRenderer.invoke('planner:calendar-refresh'),
  join: (id) => ipcRenderer.invoke('planner:join', String(id)),
  openPetSettings: () => ipcRenderer.send('planner:pet-settings'),
  openQuickAdd: () => ipcRenderer.send('planner:quick-add-box'),
  restartToUpdate: () => ipcRenderer.send('planner:restart-update'),
  checkUpdates: () => ipcRenderer.invoke('planner:check-updates'),
  onPoke: on('planner:poke'),
  onNavigate: on('planner:navigate'),
  onQuickAdd: on('planner:quick-add'),
  onCalendar: on('planner:calendar')
});
