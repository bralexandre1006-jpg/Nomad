const { app, BrowserWindow, ipcMain, net, protocol, screen, shell } = require('electron');
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');

const UI = path.join(__dirname, 'ui'), WWW = app.isPackaged ? path.join(process.resourcesPath, 'www') : path.join(__dirname, '..', 'www');
const SHARED = /^\/((data|flags|fonts|img|vendor)\/|sync\.js$)/;
const CSP = "default-src 'self'; img-src 'self' data: blob: https://upload.wikimedia.org https://thumb.wikimedia.org https://commons.wikimedia.org; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob: https://api.open-meteo.com https://archive-api.open-meteo.com https://commons.wikimedia.org; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'";
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const drive = require('./drive'), widget = require('./widget');
let win = null;

app.commandLine.appendSwitch('lang', 'fr');
if (process.env.NOMAD_DATA) app.setPath('userData', process.env.NOMAD_DATA);
protocol.registerSchemesAsPrivileged([{ scheme: 'nomad', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();
const front = () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } };
app.on('second-instance', (e, args) => { if (!args.includes('--widget')) front(); });
let ending = false; app.on('before-quit', () => { ending = true; widget.end(); });

async function serve(req) {
  const p = decodeURIComponent(new URL(req.url).pathname), root = SHARED.test(p) ? WWW : UI, file = path.join(root, p === '/' ? 'index.html' : p);
  if (!file.startsWith(root + path.sep)) return new Response('', { status: 403 });
  try {
    const r = await net.fetch(pathToFileURL(file).toString()), h = new Headers(r.headers);
    h.set('Content-Security-Policy', CSP);
    return new Response(r.body, { status: r.status, headers: h });
  } catch { return new Response('', { status: 404 }); }
}

const boundsFile = () => path.join(app.getPath('userData'), 'fenetre.json');
function bounds() {
  const a = screen.getPrimaryDisplay().workArea, w = Math.min(1600, Math.round(a.width * .9)), h = Math.min(900, Math.round(a.height * .9)), d = { width: w, height: h };
  try {
    const s = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    const on = screen.getAllDisplays().some(({ workArea: q }) => s.x + s.width > q.x + 80 && s.x < q.x + q.width - 80 && s.y >= q.y - 10 && s.y < q.y + q.height - 60);
    return on && s.width > 300 && s.height > 200 ? s : { ...d, max: s.max };
  } catch { return d; }
}

function open() {
  const { max, ...b } = bounds();
  win = new BrowserWindow({ ...b, minWidth: 1000, minHeight: 600, frame: false, show: false, backgroundColor: '#000000', title: 'Nomad', icon: path.join(WWW, 'img/logo.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false } });
  win.once('ready-to-show', () => { if (process.argv.includes('--widget') && widget.state().on) { if (max) win.once('show', () => win.maximize()); return; } if (max) win.maximize(); win.show(); });
  win.on('close', () => { try { fs.writeFileSync(boundsFile(), JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() })); } catch {} });
  /* widget affiché : Nomad reste ouvert en arrière-plan pour garder la synchro */
  win.on('close', e => { if (!ending && widget.alive()) { e.preventDefault(); win.hide(); } });
  const tell = () => win.webContents.send('max', win.isMaximized() || win.isFullScreen());
  ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'].forEach(e => win.on(e, tell));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.webContents.on('before-input-event', (e, k) => { if (k.type === 'keyDown' && k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  win.loadURL('nomad://app/');
}

ipcMain.on('win', (e, a) => {
  if (!win) return;
  if (a === 'min') win.minimize();
  if (a === 'max') win.isFullScreen() ? win.setFullScreen(false) : win.isMaximized() ? win.unmaximize() : win.maximize();
  if (a === 'close') win.close();
});

/* aperçu public d'une page de logement : son titre et son image, que le navigateur seul n'a pas le droit de lire */
async function get(url, limit) {
  if (!/^https:\/\//i.test(url)) throw new Error('adresse refusée');
  const r = await net.fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok || +r.headers.get('content-length') > limit) throw new Error('indisponible');
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > limit) throw new Error('trop lourd');
  return { b, type: (r.headers.get('content-type') || '').split(';')[0] };
}
ipcMain.handle('page', async (e, url) => { try { return (await get(String(url), 6e6)).b.toString('utf8'); } catch { return ''; } });
ipcMain.handle('image', async (e, url) => { try { const { b, type } = await get(String(url), 15e6); return /^image\/(jpeg|png|webp|avif)$/.test(type) ? `data:${type};base64,${b.toString('base64')}` : ''; } catch { return ''; } });

/* l'erreur voyage dans la réponse pour garder un message propre */
ipcMain.handle('drive', async (e, f, ...a) => { try { if (!Object.hasOwn(drive, f)) throw new Error('inconnu'); const v = await drive[f](...a); if (f === 'connect' && win) win.focus(); return { v }; } catch (x) { return { e: /net::|abort|timeout/i.test(x.message + x.name) ? 'HORS_LIGNE' : x.message }; } });

ipcMain.handle('widget', (e, a, k, v) => { if (a === 'open') front(); if (a === 'mouse') return widget.mouse(k, v); if (a === 'set') widget.set(k, v); if (a === 'hide') { widget.set('on', false); if (win && !win.isVisible()) app.quit(); else win.webContents.send('widget'); } return widget.state(); });

app.whenReady().then(() => { protocol.handle('nomad', serve); open(); widget.watch(); widget.show(); });
app.on('window-all-closed', () => app.quit());
