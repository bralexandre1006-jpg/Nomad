/* compte Google du PC : connexion dans le navigateur, puis accès au seul dossier caché de Nomad dans Drive */
const { app, net, safeStorage, shell } = require('electron');
const crypto = require('node:crypto'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const FAKE = !app.isPackaged && process.env.NOMAD_GOOGLE, API = FAKE || 'https://www.googleapis.com', AUTH = FAKE ? FAKE + '/auth' : 'https://accounts.google.com/o/oauth2/v2/auth', TOKEN = FAKE ? FAKE + '/token' : 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata', file = () => path.join(app.getPath('userData'), 'google.bin');
let acc = null, tok = '', until = 0, wait = null;

const load = () => { if (FAKE && !acc) safeStorage.setUsePlainTextEncryption(true); if (!acc) try { acc = JSON.parse(safeStorage.decryptString(fs.readFileSync(file()))); } catch { acc = {}; } return acc; };
const store = () => { if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows ne permet pas de protéger la connexion'); fs.writeFileSync(file(), safeStorage.encryptString(JSON.stringify(acc))); };
const status = () => { const a = load(); return { key: !!a.id, on: !!a.refresh }; };

function key(text) {
  let d; try { d = JSON.parse(text); } catch { throw new Error('Ce fichier n\'est pas la clé Google'); }
  if (d.web) throw new Error('Cette clé est de type « Web » : choisis « Application de bureau »');
  const k = d.installed; if (!k || !/\.apps\.googleusercontent\.com$/.test(k.client_id) || !k.client_secret) throw new Error('Ce fichier n\'est pas la clé Google');
  acc = { id: k.client_id, secret: k.client_secret }; tok = ''; store(); return status();
}
async function grant(body) {
  const a = load(), r = await net.fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: a.id, client_secret: a.secret, ...body }).toString(), signal: AbortSignal.timeout(20000) }), d = await r.json().catch(() => ({}));
  if (!r.ok) { if (d.error === 'invalid_grant') { delete a.refresh; store(); throw new Error('NEED_SIGNIN'); } throw new Error(d.error === 'invalid_client' ? 'Google refuse cette clé' : `Google : ${d.error || r.status}`); }
  tok = d.access_token; until = Date.now() + (d.expires_in - 120) * 1000; return d;
}

function connect() {
  if (wait) wait(new Error('ANNULE')); const a = load(); if (!a.id) return Promise.reject(new Error('NEED_KEY'));
  const b64 = b => b.toString('base64url'), ver = b64(crypto.randomBytes(48)), state = b64(crypto.randomBytes(24));
  return new Promise((ok, no) => {
    let back; const srv = http.createServer((q, s) => {
      const u = new URL(q.url, 'http://127.0.0.1'); if (u.pathname !== '/' || u.searchParams.get('state') !== state) { s.writeHead(404); return s.end(); }
      const code = u.searchParams.get('code'); s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
      s.end(`<!doctype html><meta charset="utf-8"><title>Nomad</title><body style="margin:0;height:100vh;display:grid;place-content:center;background:#000;color:#fff;font:600 28px system-ui">${code ? 'Nomad est connecté. Tu peux fermer cet onglet.' : 'Connexion annulée. Tu peux fermer cet onglet.'}`);
      code ? end(null, code) : end(new Error('ANNULE'));
    });
    const t = setTimeout(() => end(new Error('ANNULE')), 5 * 60e3);
    const end = (e, code) => { if (!wait) return; clearTimeout(t); wait = null; srv.close(); if (e) return no(e); grant({ grant_type: 'authorization_code', code, code_verifier: ver, redirect_uri: back }).then(d => { if (!d.refresh_token || (d.scope && !d.scope.split(' ').includes(SCOPE))) throw new Error('Coche l\'accès de Nomad à Google Drive'); a.refresh = d.refresh_token; store(); ok(status()); }).catch(no); };
    wait = end; srv.on('error', end);
    srv.listen(0, '127.0.0.1', () => {
      back = `http://127.0.0.1:${srv.address().port}`;
      const url = `${AUTH}?${new URLSearchParams({ client_id: a.id, redirect_uri: back, response_type: 'code', scope: SCOPE, state, code_challenge: b64(crypto.createHash('sha256').update(ver).digest()), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' })}`;
      FAKE ? net.fetch(url).catch(() => {}) : shell.openExternal(url);
    });
  });
}
async function off() { const a = load(); delete a.refresh; tok = ''; store(); return status(); }

async function call(url, o = {}, ms = 30000, retry = true) {
  const a = load(); if (!a.refresh) throw new Error('NEED_SIGNIN'); if (!tok || Date.now() > until) await grant({ grant_type: 'refresh_token', refresh_token: a.refresh });
  const r = await net.fetch(url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + tok }, signal: AbortSignal.timeout(ms) });
  if (r.status === 401 && retry) { tok = ''; return call(url, o, ms, false); }
  if (!r.ok) throw new Error(`Drive ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`);
  return r;
}
async function list() {
  const files = []; let page = '';
  do { const d = await (await call(`${API}/drive/v3/files?${new URLSearchParams({ spaces: 'appDataFolder', pageSize: '1000', fields: 'nextPageToken,files(id,name,md5Checksum,modifiedTime)', ...(page ? { pageToken: page } : {}) })}`)).json(); (d.files || []).forEach(f => files.push({ id: f.id, name: f.name, v: f.md5Checksum || f.modifiedTime })); page = d.nextPageToken || ''; } while (page);
  return { files, metered: false };
}
const media = id => `${API}/drive/v3/files/${encodeURIComponent(id)}?alt=media`;
const read = async id => (await call(media(id))).text(), get = async id => Buffer.from(await (await call(media(id), {}, 15 * 60e3)).arrayBuffer());
async function write(name, id, data, mime = 'application/json') {
  if (!/^[\w-][\w.-]*$/.test(name)) throw new Error('nom refusé'); const body = Buffer.from(data);
  if (id) { await call(`${API}/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': mime }, body }); return; }
  const r = await call(`${API}/upload/drive/v3/files?uploadType=resumable`, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime }, body: JSON.stringify({ name, parents: ['appDataFolder'] }) });
  await call(r.headers.get('location'), { method: 'PUT', headers: { 'Content-Type': mime }, body }, 10 * 60e3);
}
module.exports = { status, key, connect, off, list, read, get, write };
