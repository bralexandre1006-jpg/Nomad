/* widget : la Terre posée sur le bureau, dans sa propre fenêtre transparente */
const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const SIZES = { s: [340, 400], m: [440, 510], l: [600, 670] }, WINDOWS = process.platform === 'win32', START = { args: ['--widget'] };
const file = () => path.join(app.getPath('userData'), 'widget.json');
let cfg = null, w = null, grab = null, ending = false, api = null, pinned = false;

const load = () => { if (!cfg) { cfg = { on: false, size: 'm', top: false, lock: false }; try { Object.assign(cfg, JSON.parse(fs.readFileSync(file(), 'utf8'))); } catch {} if (!SIZES[cfg.size]) cfg.size = 'm'; } return cfg; };
const store = () => { try { fs.writeFileSync(file(), JSON.stringify(cfg)); } catch {} };
const boot = () => (app.isPackaged && WINDOWS ? app.getLoginItemSettings(START).openAtLogin : false);
const setBoot = on => { if (app.isPackaged && WINDOWS && !process.env.NOMAD_DATA) app.setLoginItemSettings({ ...START, openAtLogin: on }); };
const state = () => ({ on: load().on, size: cfg.size, top: cfg.top, lock: cfg.lock, boot: boot(), pinned });

/* Windows : attaché au bureau pour rester visible après Win+D, et rangé derrière les autres fenêtres */
function pin() {
  if (!WINDOWS || !w) return;
  try {
    if (!api) { const u = require('koffi').load('user32.dll'); api = { find: u.func('intptr_t __stdcall FindWindowW(str16 a, str16 b)'), own: u.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t h, int i, intptr_t v)'), pos: u.func('bool __stdcall SetWindowPos(intptr_t h, intptr_t a, int x, int y, int cx, int cy, uint f)') }; }
    const h = w.getNativeWindowHandle().readBigInt64LE(0), desk = api.find('Progman', null); if (desk) { api.own(h, -8, desk); pinned = true; }
    if (!cfg.top) api.pos(h, 1, 0, 0, 0, 0, 0x13);
  } catch (e) { console.error('widget', e.message); }
}

function place() {
  const [width, height] = SIZES[cfg.size], c = Number.isFinite(cfg.x) ? { x: cfg.x + (width >> 1), y: cfg.y + (height >> 1) } : null, a = (c ? screen.getDisplayNearestPoint(c) : screen.getPrimaryDisplay()).workArea, b = c ? { x: cfg.x, y: cfg.y } : { x: a.x + a.width - width - 40, y: a.y + 40 };
  const fit = (v, lo, len, size) => Math.round(Math.max(lo - size / 3, Math.min(lo + len - size * 2 / 3, v)));
  return { x: fit(b.x, a.x, a.width, width), y: fit(b.y, a.y, a.height, height), width, height };
}

function show() {
  if (w || !load().on) return;
  w = new BrowserWindow({ ...place(), frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, show: false, alwaysOnTop: cfg.top, title: 'Nomad, widget', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false } });
  const me = w; let up = false;
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', e => e.preventDefault());
  w.once('ready-to-show', () => { up = true; me.showInactive(); pin(); });
  /* le bureau de Windows a redémarré : le widget revient */
  w.on('closed', () => { if (w !== me) return; w = null; grab = null; if (up && !ending && cfg.on) setTimeout(show, 3000); });
  w.loadURL('nomad://app/widget.html');
}
const hide = () => { const o = w; w = null; grab = null; if (o) o.destroy(); };

function set(k, v) {
  load(); if (k === 'size' && !SIZES[v]) return state(); if (['top', 'lock', 'on'].includes(k)) v = !!v; else if (!['size', 'boot'].includes(k)) return state();
  if (k === 'boot') { setBoot(!!v); return state(); }
  if (k === 'size' && w) { const b = w.getBounds(), [nw, nh] = SIZES[v]; cfg.x = b.x + b.width - nw; cfg.y = b.y; }
  const was = cfg[k]; cfg[k] = v; store();
  if (k === 'on' && was !== v) { setBoot(v); v ? show() : hide(); }
  if (k === 'size' && w) { w.setBounds(place()); pin(); }
  if (k === 'top' && w) { w.setAlwaysOnTop(v); pin(); }
  return state();
}
/* déplacement et zones vides, qui laissent passer les clics vers le bureau */
function mouse(a) {
  if (!w) return;
  if (a === 'grab' && !cfg.lock) { const p = screen.getCursorScreenPoint(), b = w.getBounds(); grab = [p.x - b.x, p.y - b.y]; }
  if (a === 'move' && grab) { const p = screen.getCursorScreenPoint(), [width, height] = SIZES[cfg.size]; w.setBounds({ x: p.x - grab[0], y: p.y - grab[1], width, height }); }
  if (a === 'drop' && grab) { grab = null; const b = w.getBounds(); cfg.x = b.x; cfg.y = b.y; store(); w.setBounds(place()); }
  if (WINDOWS && (a === 'in' || a === 'out')) w.setIgnoreMouseEvents(a === 'out', { forward: true });
}
const end = () => { ending = true; };
const watch = () => ['display-removed', 'display-metrics-changed'].forEach(e => screen.on(e, () => { if (w && !grab) { w.setBounds(place()); pin(); } }));
module.exports = { show, set, state, mouse, end, watch, alive: () => !!w };
