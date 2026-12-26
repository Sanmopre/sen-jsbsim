// What the page gets from the program around it. In a browser there is no `fleetApp`.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fleetApp', {
    languages: ['en', 'es', 'de', 'fr'], // that ears.js understands
    wakeEars: () => ipcRenderer.invoke('wake'),
    // samples: Float32Array, 16000 a second. Answers { text } or { error }.
    understand: (samples, language) => ipcRenderer.invoke('understand', samples, language),
});
