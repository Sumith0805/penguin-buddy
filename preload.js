'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Subscribe helper: returns an unsubscribe function.
const on = (channel) => (callback) => {
  const handler = (_event, data) => callback(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('buddy', {
  // ---------- shared ----------
  getPetImage: () => ipcRenderer.invoke('pet:get-image'),
  onSettings: on('settings:changed'),
  onImageChanged: on('pet:image-changed'),

  // ---------- pet window ----------
  petReady: () => ipcRenderer.send('pet:ready'),
  setIgnoreMouse: (ignore) => ipcRenderer.send('pet:set-ignore', !!ignore),
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
  petClicked: () => ipcRenderer.send('pet:clicked'),
  petPetted: () => ipcRenderer.send('pet:petted'),
  petDoubleClicked: () => ipcRenderer.send('pet:double-clicked'),
  petContextMenu: () => ipcRenderer.send('pet:context-menu'),
  bubbleAction: (id, action) => ipcRenderer.send('pet:bubble-action', { id: String(id), action: String(action) }),
  onPetState: on('pet:state'),
  onBubble: on('pet:bubble'),
  onBubbleHide: on('pet:bubble-hide'),
  onEffect: on('pet:effect'),

  // ---------- quick add box ----------
  quickSubmit: (text) => ipcRenderer.send('quick:submit', String(text || '')),
  quickClose: () => ipcRenderer.send('quick:close'),

  // ---------- settings window ----------
  getAll: () => ipcRenderer.invoke('settings:get-all'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  resetSettings: () => ipcRenderer.invoke('settings:reset'),
  adjustStat: (id, delta) => ipcRenderer.invoke('stats:adjust', { id: String(id), delta: Number(delta) }),
  clearToday: () => ipcRenderer.invoke('stats:clear-today'),
  testReminder: (id) => ipcRenderer.invoke('reminder:test', String(id)),
  sayNow: (kind) => ipcRenderer.invoke('pet:say-now', String(kind)),
  choosePetImage: () => ipcRenderer.invoke('pet:choose-image'),
  resetPetImage: () => ipcRenderer.invoke('pet:reset-image'),
  pause: (minutes) => ipcRenderer.invoke('app:pause', Number(minutes)),
  resume: () => ipcRenderer.invoke('app:resume'),
  bringPetHere: () => ipcRenderer.invoke('pet:bring-here'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  plannerStatus: () => ipcRenderer.invoke('planner:status'),
  plannerUnlink: () => ipcRenderer.invoke('planner:unlink'),
  onPlanner: on('planner:status'),
  onStats: on('stats:changed'),
  onStatus: on('app:status'),
  onGoto: on('settings:goto')
});
