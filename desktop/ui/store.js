/* données : même forme que l'app du téléphone (localStorage « nomad.v1 »), photos dans IndexedDB */
export const C = window.NOMAD_COUNTRIES, SUBS = window.NOMAD_SUBS, CONT = window.NOMAD_CONTINENTS;
export const byCode = new Map(C.map(c => [c.c, c])), subMap = new Map(SUBS.map(s => [s.c, s]));
export const info = c => byCode.get(c) || subMap.get(c), known = c => !!info(c);
export const flag = c => `/flags/${(subMap.has(c) ? subMap.get(c).f : c).toLowerCase()}.svg`;
export const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const esc = t => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
export const PRESETS = ['#2EBD59', '#F6BF26', '#E8704F', '#2BA3A0', '#4C7BD9', '#8B6CD6', '#D9629A', '#D2453E'];
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const FR = { Lisbon: 'Lisbonne', Brussels: 'Bruxelles', London: 'Londres', Venice: 'Venise', Turin: 'Turin', Genoa: 'Gênes', Barcelona: 'Barcelone', Sevilla: 'Séville', Valencia: 'Valence', Athens: 'Athènes', Vienna: 'Vienne', Warsaw: 'Varsovie', 'Kraków': 'Cracovie', Copenhagen: 'Copenhague', Moscow: 'Moscou', Geneva: 'Genève', 'Köln': 'Cologne', Hamburg: 'Hambourg', Frankfurt: 'Francfort', Antwerpen: 'Anvers', Gent: 'Gand', Brugge: 'Bruges', 'The Hague': 'La Haye', Edinburgh: 'Édimbourg', Bucharest: 'Bucarest', 'Reykjavík': 'Reykjavik', Marrakesh: 'Marrakech', Tangier: 'Tanger', Algiers: 'Alger', Cairo: 'Le Caire', Beijing: 'Pékin', Seoul: 'Séoul', Singapore: 'Singapour', 'New York City': 'New York', 'Mexico City': 'Mexico', Havana: 'La Havane', Jerusalem: 'Jérusalem', Dubai: 'Dubaï' };
export const fr = n => FR[n] || n;

const KEY = 'nomad.v1', BASE = { visited: {}, color: PRESETS[0], theme: 'dark', autoRotate: true, home: null, unit: 'n', mode: 'globe', years: {}, cities: {}, cityColor: '#FFC93C', wish: {}, trips: [], showWish: true, wishColor: '#FF5A5F' };
const read = k => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };
export const state = { ...BASE, ...read(KEY) };
['visited', 'years', 'cities', 'wish'].forEach(k => { if (!state[k] || typeof state[k] !== 'object') state[k] = {}; });
if (!Array.isArray(state.trips)) state.trips = [];
export const hook = { save: null };
export const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); if (hook.save) hook.save(); return true; } catch { return false; } };
export const cache = { get: read, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

/* dates « AAAA-MM-JJ » */
export const day = s => new Date(s + 'T12:00:00'), iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => iso(new Date()), plus = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); }, gap = (a, b) => Math.round((day(b) - day(a)) / 864e5);
export const fmt = (s, o) => day(s).toLocaleDateString('fr-FR', o);
export const range = t => { const a = day(t.from), b = day(t.to), m = { day: 'numeric', month: 'long' }; return t.from === t.to ? fmt(t.from, m) : a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? `${a.getDate()} – ${fmt(t.to, m)}` : `${fmt(t.from, m)} – ${fmt(t.to, m)}`; };

/* contours des îles, fournis par le globe */
export const bounds = { of: () => [] };
const lists = new Map();
export async function cities(code) {
  const k = (subMap.has(code) ? (subMap.get(code).f || '') : code).toUpperCase(), get = async c => { if (!lists.has(c)) lists.set(c, fetch(`/data/cities/${c}.json`).then(r => (r.ok ? r.json() : [])).catch(() => [])); return lists.get(c); };
  if (!subMap.has(code)) return get(code);
  const s = subMap.get(code), own = /^[A-Z]{2}$/.test(k) && k !== s.p ? await get(k) : [];
  if (own.length) return own;
  const b = bounds.of(code);
  return (await get(s.p)).filter(c => b.some(([[x0, y0], [x1, y1]]) => c[1] >= x0 - .05 && c[1] <= x1 + .05 && c[2] >= y0 - .05 && c[2] <= y1 + .05));
}
export function findCities(list, raw) {
  const q = norm(raw); if (!q) return list.slice(0, 40).map(c => [c, null]);
  const a = [], b = [], d = [];
  for (const c of list) {
    const n = norm(c[0]); if (n.startsWith(q)) { a.push([c, null]); if (a.length >= 40) break; continue; }
    const alt = c[3] || [], al = alt.find(x => norm(x).startsWith(q));
    if (al) b.push([c, al]); else if (n.includes(q)) d.push([c, null]); else { const ai = alt.find(x => norm(x).includes(q)); if (ai) d.push([c, ai]); }
  }
  return a.concat(b, d).slice(0, 40);
}

/* photos */
let dbp; const db = () => dbp || (dbp = new Promise((ok, no) => { const r = indexedDB.open('nomad', 1); r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const tx = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('photos', mode), r = f(t.objectStore('photos')); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
const told = v => { if (hook.save) hook.save(); return v; };
export const photos = {
  put: p => tx('readwrite', s => s.put(p)).then(told), del: id => tx('readwrite', s => s.delete(id)).then(told), keys: () => tx('readonly', s => s.getAllKeys()), get: id => tx('readonly', s => s.get(id)), all: () => tx('readonly', s => s.getAll()),
  of: async c => (await tx('readonly', s => s.getAll())).filter(p => p.country === c).sort((a, b) => b.date - a.date),
  counts: async () => { const o = {}; const d = await db(); await new Promise((ok, no) => { const r = d.transaction('photos').objectStore('photos').openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return ok(); o[c.value.country] = (o[c.value.country] || 0) + 1; c.continue(); }; r.onerror = () => no(r.error); }); return o; }
};
export const toURL = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });

/* export / import : fichier identique à celui du téléphone */
export async function exportFile() {
  const head = JSON.stringify({ app: 'nomad', format: 1, exportedAt: new Date().toISOString(), settings: { color: state.color, theme: state.theme, autoRotate: state.autoRotate }, home: state.home, visited: state.visited, years: state.years, cities: state.cities, wish: state.wish, trips: state.trips });
  const parts = [head.slice(0, -1) + ',"photos":[']; let n = 0;
  for (const id of await photos.keys()) { const p = await photos.get(id); if (p && p.blob && p.type !== 'video') parts.push((n++ ? ',' : '') + JSON.stringify({ id: p.id, country: p.country, date: p.date, image: await toURL(p.blob) })); }
  parts.push(']}');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type: 'application/json' })); a.download = `nomad-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const S = (v, n = 300) => String(v == null ? '' : v).slice(0, n), DAY = /^\d{4}-\d\d-\d\d$/, HM = v => (/^\d\d:\d\d$/.test(v) ? v : ''), web = u => (/^https?:\/\//i.test(u) ? S(u, 2000) : ''), arr = v => (Array.isArray(v) ? v.filter(Boolean) : []);
function mergeTrips(list) {
  arr(list).forEach(t => {
    if (!known(t.code) || !DAY.test(t.from) || !DAY.test(t.to) || t.to < t.from || !/^[\w-]+$/.test(t.id) || state.trips.some(x => x.id === t.id)) return;
    const A = {}, c = arr(t.c).map(Number);
    Object.entries(t.acts || {}).forEach(([d, l]) => { if (DAY.test(d) && Array.isArray(l)) A[d] = l.filter(Boolean).map(a => ({ n: S(a.n), t: HM(a.t), ok: a.ok ? 1 : 0, u: web(a.u) })); });
    state.trips.push({ id: t.id, code: t.code, city: S(t.city), wn: S(t.wn), c: Array.isArray(t.c) && t.c.length === 2 && t.c.every(x => typeof x === 'number' && isFinite(x)) ? t.c.map(Number) : c.length === 2 && c.every(isFinite) ? c : [], from: t.from, to: t.to, acts: A,
      fl: arr(t.fl).map(x => ({ a: S(x.a), b: S(x.b), d: DAY.test(x.d) ? x.d : '', t1: HM(x.t1), t2: HM(x.t2), n: S(x.n), q: arr(x.q).filter(p => /^data:image\/(png|jpeg);base64,[\w+/=]+$/.test(p.i)).map(p => ({ i: p.i, s: S(p.s, 5), p: S(p.p, 40) })) })),
      st: arr(t.st).map(x => ({ n: S(x.n), i: S(x.i), u: web(x.u), ...(/^data:image\/jpeg;base64,[\w+/=]+$/.test(x.p) ? { p: x.p } : {}) })), ...(t.done ? { done: 1 } : {}) });
  });
}
export async function importFile(file) {
  const d = JSON.parse(await file.text());
  if (!d || d.app !== 'nomad' || !d.visited || typeof d.visited !== 'object') throw new Error('format');
  const list = Object.keys(d.visited).filter(known);
  list.forEach(c => { if (!state.visited[c]) state.visited[c] = Number(d.visited[c]) || Date.now(); delete state.wish[c]; });
  Object.keys(d.wish || {}).filter(known).forEach(c => { if (!state.visited[c]) state.wish[c] = state.wish[c] || Date.now(); });
  Object.entries(d.cities || {}).forEach(([c, l]) => { if (!known(c) || !Array.isArray(l)) return; const cur = state.cities[c] || (state.cities[c] = []); l.forEach(x => { if (x && x.n && Array.isArray(x.c) && x.c.length === 2 && x.c.every(v => isFinite(Number(v))) && !cur.some(y => y.n === x.n)) cur.push({ n: S(x.n), c: x.c.map(Number) }); }); });
  Object.entries(d.years || {}).forEach(([c, y]) => { if (known(c) && !state.years[c] && Number(y) > 1900) state.years[c] = Number(y); });
  mergeTrips(d.trips);
  const s = d.settings || {}, hex = v => /^#[0-9a-f]{6}$/i.test(v);
  if (hex(s.color)) state.color = s.color; if (hex(s.cityColor)) state.cityColor = s.cityColor; if (hex(s.wishColor)) state.wishColor = s.wishColor;
  if (typeof s.autoRotate === 'boolean') state.autoRotate = s.autoRotate; if (typeof s.showWish === 'boolean') state.showWish = s.showWish;
  if (!state.home && byCode.has(d.home)) state.home = d.home;
  const stored = save(); let n = 0;
  for (const p of arr(d.photos)) {
    if (!known(p.country) || !/^data:image\/[\w.+-]+;base64,/.test(p.image)) continue;
    try { await photos.put({ id: S(p.id || newId(), 60), country: p.country, date: Number(p.date) || Date.now(), blob: await (await fetch(p.image)).blob() }); n++; } catch {}
  }
  return { n: list.filter(c => byCode.has(c)).length, photos: n, trips: arr(d.trips).length, stored };
}

/* météo Open-Meteo : prévisions sur 16 jours, temps habituel au-delà */
const KIND = c => (c === 0 ? 's' : c <= 2 ? 'm' : c <= 48 ? 'c' : c >= 95 ? 't' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'n' : 'r');
export const wx = read('nomad.wx');
export async function loadWx(t) {
  const key = t.c.join() + t.from + t.to, old = wx[t.id];
  if (!t.c.length || t.to < today() || (old && old.key === key && Date.now() - old.t < 3 * 3600e3)) return false;
  const o = { key, t: Date.now(), d: {}, avg: old && old.key === key ? old.avg : null }, end = plus(today(), 15), q = `latitude=${t.c[1].toFixed(2)}&longitude=${t.c[0].toFixed(2)}&timezone=auto`;
  const getJ = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
  if (t.from <= end) {
    const r = (await getJ(`https://api.open-meteo.com/v1/forecast?${q}&forecast_days=16&daily=weather_code,temperature_2m_max,temperature_2m_min`)).daily;
    r.time.forEach((d, i) => { if (r.temperature_2m_max[i] != null) o.d[d] = [KIND(r.weather_code[i]), Math.round(r.temperature_2m_max[i])]; });
  }
  if (t.to > end && !o.avg) {
    const last = plus(t.from, Math.min(13, gap(t.from, t.to))), lim = plus(today(), -10), back = (s, n) => `${+s.slice(0, 4) - n}${s.slice(4).replace('-02-29', '-02-28')}`;
    let y0 = 1; while (back(last, y0) > lim) y0++;
    const rs = await Promise.all([0, 1, 2].map(i => getJ(`https://archive-api.open-meteo.com/v1/archive?${q}&start_date=${back(t.from, y0 + i)}&end_date=${back(last, y0 + i)}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum`)));
    const all = k => rs.flatMap(r => r.daily[k]).filter(v => v != null);
    if (all('temperature_2m_max').length) o.avg = [d3.mean(all('precipitation_sum'), v => +(v >= 1)) >= .45 ? 'r' : 'm', Math.round(d3.mean(all('temperature_2m_max')))];
  }
  wx[t.id] = o; Object.keys(wx).forEach(k => { if (!state.trips.some(x => x.id === k)) delete wx[k]; });
  cache.set('nomad.wx', wx); return true;
}
