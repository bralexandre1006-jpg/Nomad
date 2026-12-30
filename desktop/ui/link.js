/* synchro avec le téléphone par Google Drive : même moteur que l'app (sync.js) */
import { cache, hook, save } from './store.js';
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm' }, mime = n => MIME[n.split('.').pop().toLowerCase()] || 'application/octet-stream';
export function link({ state, known, photos, count, busy, changed, status }) {
  const o = { on: false, key: false, error: '', note: '', last: 0, wait: 0, run: null }; let blank = []; const drop = []; let more = false, tries = 0, again = false, mute = false, timer = 0;
  const api = async (f, ...a) => { const r = await pc.drive(f, ...a); if (r.e) throw new Error(r.e); return r.v; };
  const say = e => ({ NEED_SIGNIN: 'Reconnecte ton compte Google', HORS_LIGNE: 'Hors connexion, reprise automatique', ANNULE: 'Connexion annulée' })[e.message] || e.message;
  const ad = {
    state, known, busy, mobile: () => true, load: () => { const m = cache.get('nomad.sync'); return m.dev ? m : null; }, store: m => localStorage.setItem('nomad.sync', JSON.stringify(m)),
    save: () => { mute = true; try { if (!save()) throw new Error('Plus assez de place pour enregistrer'); } finally { mute = false; } },
    drive: { list: () => api('list'), read: id => api('read', id), write: (n, id, d) => api('write', n, id, d) },
    photos: {
      all: async () => { const l = await photos.all(); for (const p of l) if (!p.file) { p.file = `photos/${p.id}.jpg`; await photos.put(p); } blank = l.filter(p => !p.part && p.thumbFile && !(p.thumb && p.thumb.size) && p.tf !== p.thumbFile).map(({ id, thumbFile }) => ({ id, thumbFile })); return l.filter(p => !p.part).map(({ blob, thumb, ...p }) => p); },
      put: async v => { const p = await photos.get(v.id); if (p) await photos.put({ ...v, blob: p.blob, ...(p.thumb && p.thumbFile === v.thumbFile ? { thumb: p.thumb } : {}) }); }, del: photos.del,
      send: async (v, names) => { const p = await photos.get(v.id); if (p) for (const n of names) { const b = p.file.endsWith('/' + n) ? p.blob : p.thumb; if (b) await api('write', n, '', new Uint8Array(await b.arrayBuffer()), mime(n)); } },
      lacks: () => blank,
      preview: async (v, id) => { const p = await photos.get(v.id); if (p && (p.part || p.tf === v.thumbFile)) return false; await photos.put({ ...(p || { ...v, part: 1 }), tf: v.thumbFile, thumb: new Blob([await api('get', id(v.thumbFile))], { type: 'image/jpeg' }) }); return true; },
      fetch: async (v, id) => { const get = async f => new Blob([await api('get', id(f))], { type: mime(f) }), p = { ...v, blob: await get(v.file) }; if (v.thumbFile && id(v.thumbFile)) p.thumb = await get(v.thumbFile); await photos.put(p); return true; }
    },
    dropped: () => drop.splice(0), progress: (dir, n, all) => { o.note = `${dir === 'up' ? 'Envoi' : 'Réception'} des photos : ${n} sur ${all}`; status(); },
    changed: async (P, n) => { if (n) await count(); changed(P, n); }
  };
  o.now = async () => {
    if (!o.on) return; if (o.run) { again = true; return o.run; } clearTimeout(timer);
    o.run = NomadSync.run(ad).then(r => { o.error = ''; if (r.later) again = true; else { o.last = Date.now(); o.wait = r.wait; more = r.more; if (!more) o.note = ''; tries = r.got || !r.wait ? 0 : tries + 1; } }, e => { o.error = say(e); if (e.message === 'NEED_SIGNIN') o.on = false; });
    status(); await o.run; o.run = null; status(); if (o.on) plan(more ? 200 : again ? 2500 : o.wait && tries < 12 ? 5000 : 20000); again = false;
  };
  const plan = ms => { clearTimeout(timer); timer = setTimeout(o.now, ms); }, set = r => { o.on = r.on; o.key = r.key; status(); };
  hook.save = () => { if (o.on && !mute) o.run ? (again = true) : plan(1500); };
  o.setKey = async t => { try { set(await api('key', t)); return ''; } catch (e) { return say(e); } };
  o.connect = async () => { try { set(await api('connect')); o.error = ''; } catch (e) { return say(e); } o.now(); return ''; };
  o.off = async () => { clearTimeout(timer); set(await api('off')); o.last = 0; o.error = ''; status(); };
  o.drop = id => { drop.push(id); plan(800); };
  o.start = async () => { if (!window.pc) return; try { set(await api('status')); } catch {} plan(3000); addEventListener('focus', () => o.on && plan(300)); addEventListener('online', () => o.on && plan(500)); };
  return o;
}
