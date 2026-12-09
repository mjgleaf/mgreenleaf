// DEV ONLY: a fake window.electronAPI so the UI can be exercised in a plain
// browser (`npm run dev`) without Electron or a T24 dongle. Loaded from
// main.jsx only when import.meta.env.DEV and no real electronAPI exists.
// Simulates 3 transmitters ramping a load, plus in-memory storage.

const listeners = {};
const on = (ch) => (cb) => { (listeners[ch] ||= new Set()).add(cb); return () => listeners[ch].delete(cb); };
const emit = (ch, v) => listeners[ch]?.forEach(cb => cb(v));
const mem = JSON.parse(localStorage.getItem('oscar-mock') || '{}');
const persist = () => localStorage.setItem('oscar-mock', JSON.stringify(mem));
const tares = {};
const tags = ['58E3', '6762', '2075'];
const t0 = Date.now();
let sessions = mem.sessions || [];

setTimeout(() => emit('device-status-changed', 'connected'), 300);
setInterval(() => {
  const s = (Date.now() - t0) / 1000;
  const base = Math.min(1, s / 40) * 27000 + Math.sin(s / 3) * 300;
  tags.forEach((tag, i) => {
    if ((window.__mockSilent || []).includes(tag)) return; // dev: simulate a cell that stops reporting
    const raw = base * (1 + i * 0.03) + Math.random() * 80 + 450;
    emit('live-data-packet', { tag, value: raw - (tares[tag] || 0), tareOffset: tares[tag] || 0, timestamp: Date.now() });
  });
}, 200);

const ok = (x = {}) => Promise.resolve({ success: true, ...x });
const sampleJobs = [
  { id: 1, QuoteNum: 'HWI-26-498', Customer: 'Technip FMC', LeadCompany: 'Technip FMC', PODate: '2026-11-21', ProjType: 'Service', Status: 'PO Received', PONumber: 'Verbal', ContactEmail: 'buyer@example.com', CompanyAddress: '11740 Katy Fwy, Houston TX' },
  { id: 2, QuoteNum: 'HWI-26-493', Customer: 'Bradford Marine', LeadCompany: 'Bradford Marine', PODate: '2026-11-18', ProjType: 'Service', Status: 'Awarded', PONumber: '55120' },
  { id: 3, QuoteNum: 'HWI-26-348', Customer: 'General Motors', LeadCompany: 'Michigan Industrial Systems', PODate: '2026-11-12', ProjType: 'Service', Status: 'PO Received', PONumber: '4410022' },
];

// Stateful companion + templates for dev (no real server or SharePoint).
const MOCK_IPS = [{ name: 'Wi-Fi', address: '192.168.1.40' }];
const MOCK_PIXEL = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#5b7a99"/><circle cx="200" cy="150" r="60" fill="#9fc2e0"/></svg>');
const mockCompanion = {
  running: false,
  photos: [{ dataUrl: MOCK_PIXEL, timestamp: Date.now() - 600000, gps: { lat: 29.66421, lng: -95.27713 } }, { dataUrl: MOCK_PIXEL, timestamp: Date.now() - 120000, gps: null }],
  leaks: [
    { id: 'leak-1', dataUrl: MOCK_PIXEL, severity: 'severe', serial: 'WB-35T-0142', description: 'Split seam near lifting lug, losing water fast.', timestamp: Date.now() - 3600000, gps: { lat: 29.66421, lng: -95.27713 } },
    { id: 'leak-2', dataUrl: MOCK_PIXEL, severity: 'minor', serial: 'WB-10T-0031', description: 'Slow drip at fill valve.', timestamp: Date.now() - 7200000 },
  ],
};
const mockTemplates = [
  { id: 'tpl-a', name: 'Vessel 11-test proof load', description: 'Pad-eye series, 125% static hold', jobNumber: 'HWI-26-179', updatedBy: 'Demo User', updatedAt: new Date(Date.now() - 86400000 * 3).toISOString(), certLayout: 'crane-hook', formData: { procedureSummary: 'Static proof load to 125% WLL.', numTests: 2 } },
  { id: 'tpl-b', name: 'Spreader beam 50 t', description: '', jobNumber: '', updatedBy: 'Demo User', updatedAt: new Date(Date.now() - 86400000 * 10).toISOString(), certLayout: 'spreader-beam', formData: {} },
];

window.electronAPI = new Proxy({
  getDeviceStatus: () => Promise.resolve('connected'),
  onDeviceStatusChanged: on('device-status-changed'),
  onLiveData: on('live-data-packet'),
  onSafetyLogError: on('safety-log-error'),
  onUnitAutodetected: on('unit-autodetected'),
  onUpdaterStatus: on('updater-status'),
  onAuthMessage: on('auth-message'),
  onCompanionPhoto: on('x'), onCompanionLeak: on('y'), onCompanionMarkerToggle: on('z'),
  getPendingNotices: () => Promise.resolve({ unitNotices: [{ tag: '2075', unit: 'tonnes', label: 'tonnes' }] }),
  loadSettings: () => Promise.resolve(mem.settings || {}),
  saveSettings: (s) => { mem.settings = s; persist(); return ok(); },
  loadData: (f) => Promise.resolve(mem[f] || null),
  saveData: (d, f) => { mem[f] = d; persist(); return ok(); },
  tare: (tag) => { tares[tag] = (tares[tag] || 0) + 450; return ok(); },
  clearTare: (tag) => { delete tares[tag]; return ok(); },
  getKeepStatus: () => Promise.resolve(false),
  checkRecovery: () => Promise.resolve(false),
  saveSession: (p) => { sessions = [{ id: `${Date.now()}`, savedAt: new Date().toISOString(), sampleCount: p.data.length, ...p }, ...sessions]; mem.sessions = sessions; persist(); return ok(); },
  listSessions: () => Promise.resolve(sessions.map(({ data, ...s }) => s)),
  loadSession: (id) => Promise.resolve(sessions.find(s => s.id === id)),
  deleteSession: (id) => { sessions = sessions.filter(s => s.id !== id); mem.sessions = sessions; persist(); return ok(); },
  saveCSV: () => ok(),
  // Record what would be printed, so the print-host isolation can be checked in dev.
  savePDF: (title) => { window.__lastPrint = { title, printing: document.documentElement.classList.contains('o-printing'), hostHTML: document.querySelector('.o-print-host')?.innerHTML.length || 0 }; return ok({ filePath: `C:\Users\demo\Documents\${title}.pdf` }); },
  sendCertificateEmail: (o) => { window.__lastEmail = { ...o, printing: document.documentElement.classList.contains('o-printing'), host: !!document.querySelector('.o-print-host .cert-doc') }; return new Promise(r => setTimeout(() => r({ success: true }), 500)); },
  certRegister: () => ok(),
  saveTemplate: (t) => {
    const item = { ...t, id: t.id || `tpl-${Date.now()}`, updatedBy: 'Demo User', updatedAt: new Date().toISOString() };
    const i = mockTemplates.findIndex(x => x.id === item.id);
    if (i > -1) mockTemplates[i] = item; else mockTemplates.unshift(item);
    return ok({ item });
  },
  determineStandard: () => new Promise(r => setTimeout(() => r({ generalExplanation: 'Demo result.', standards: [{ referenceId: 'ASME B30.2', explanation: 'Overhead and gantry cranes.' }, { referenceId: 'OSHA 29 CFR 1910.179', explanation: 'Overhead and gantry cranes (OSHA).' }] }), 500)),
  generateCertTemplate: (msg, history) => new Promise(r => setTimeout(() => r(history ? { ready: true, summary: 'Updated.', formData: { procedureSummary: 'Updated by AI: ' + msg.slice(0, 40) } } : { ready: true, summary: 'Built a 2-test crane certificate.', certLayout: 'crane-hook', formData: { procedureSummary: 'Static proof load to 110% WLL held 10 minutes.', referenceStandards: 'ASME B30', numTests: 2, equipmentWll: '150 Tons' } }), 700)), exportCustomerPackage: () => ok({ path: 'C:\\Users\\demo\\Desktop\\export' }),
  getJobsCache: () => Promise.resolve({ timestamp: Date.now() - 3600000, jobs: sampleJobs }),
  fetchJobs: () => new Promise(r => setTimeout(() => r(sampleJobs), 600)),
  fetchEquipmentForJob: () => Promise.resolve([]),
  companionStatus: () => Promise.resolve(mockCompanion.running ? { running: true, clients: 1, ips: MOCK_IPS, port: 3001, token: 'demo-token' } : { running: false, clients: 0, ips: [] }),
  companionStart: () => { mockCompanion.running = true; return ok({ ips: MOCK_IPS, port: 3001, token: 'demo-token' }); },
  companionStop: () => { mockCompanion.running = false; return ok(); },
  companionGetPhotos: () => Promise.resolve(mockCompanion.photos),
  companionClearPhotos: () => { mockCompanion.photos = []; return ok(); },
  companionGetLeaks: () => Promise.resolve(mockCompanion.leaks),
  companionDeleteLeak: (id) => { mockCompanion.leaks = mockCompanion.leaks.filter(l => l.id !== id); return ok(); },
  companionClearLeaks: () => { mockCompanion.leaks = []; return ok(); },
  openBundledDoc: (f) => { window.__lastDoc = f; return ok(); },
  openExternal: (u) => { window.__lastExternal = u; return ok(); },
  getTemplatesCache: () => Promise.resolve({ timestamp: Date.now() - 86400000, templates: mockTemplates }),
  listTemplates: () => new Promise(r => setTimeout(() => r([...mockTemplates]), 400)),
  deleteTemplate: (id) => { const i = mockTemplates.findIndex(t => t.id === id); if (i > -1) mockTemplates.splice(i, 1); return ok(); },
  certNextNumber: () => Promise.resolve('HW-2026-0188'),
}, {
  get(target, prop) {
    if (prop in target) return target[prop];
    if (String(prop).startsWith('on')) return () => () => {};
    return () => Promise.resolve(null);
  },
});
