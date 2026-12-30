import { createEarth } from './globe.js';
import { C, SUBS, CONT, byCode, subMap, info, flag, norm, esc, PRESETS, newId, fr, state, save, day, today, plus, gap, fmt, range, iso, cities, findCities, photos, exportFile, importFile, wx, loadWx, bounds } from './store.js';
import { link } from './link.js';
import { places as spots, seeSpot } from './places.js';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], root = document.documentElement;
const TEST = location.search.includes('test');
const ic = p => `<svg viewBox="0 0 24 24">${p}</svg>`, X = ic('<path d="M6 6l12 12M18 6 6 18"/>'), PLUS = ic('<path d="M12 5v14M5 12h14"/>'), CHECK = ic('<path d="m5 12 5 5 9-10"/>'), EXT = ic('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'), PEN = ic('<path d="M4 20h4L19 9l-4-4L4 16z"/>'), BIN = ic('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'), LEFT = ic('<path d="m15 5-7 7 7 7"/>'), RIGHT = ic('<path d="m9 5 7 7-7 7"/>');
const CLOUD = '<path d="M7 19a4.3 4.3 0 0 1-.4-8.6A5.8 5.8 0 0 1 17.700 9.600 4.700 4.700 0 0 1 17.300 19z" fill="#9FAABA" stroke="none"/>', up = `<g transform="translate(0 -3)">${CLOUD}</g>`;
const ART = { s: '<circle cx="12" cy="12" r="4.600" fill="#FFB91F" stroke="none"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400" stroke="#FFB91F" stroke-width="2"/>', c: CLOUD, m: '<circle cx="16" cy="8" r="4" fill="#FFB91F" stroke="none"/>' + CLOUD, r: up + '<path d="M8.500 18.500l-1 3M12.500 18.500l-1 3M16.500 18.500l-1 3" stroke="#3FA9F5" stroke-width="2"/>', n: up + '<path d="M8 19.500v.1M12 21v.1M16 19.500v.1" stroke="#fff" stroke-width="3"/>', t: up + '<path d="m13 15-3 4h3l-1 4 4-5h-3l1.500-3z" fill="#FFB91F" stroke="none"/>' };

/* ---------- horloge et animations ---------- */
let T = 0; const jobs = [], tweens = [];
const after = (ms, fn, tag) => jobs.push([T + ms, fn, tag]);
const EASE = { io: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), out: t => 1 - Math.pow(1 - t, 4) };
const tween = (ms, fn, e = 'io', end) => { const w = { t0: T, ms, fn, e: EASE[e], end }; tweens.push(w); return w; };
const roll = (el, n, ms = 1300) => tween(ms, k => (el.textContent = Math.round(n * k)), 'out');

const E = createEarth($('#gl')), GEO = E.geo, cam = E.cam; bounds.of = E.bounds;
const subsOn = SUBS.filter(s => GEO.has(s.c));
const has = c => !!state.visited[c], list = () => Object.keys(state.visited).filter(c => byCode.has(c)), yr = c => state.years[c] || 0;
const byDate = (a, b) => yr(b) - yr(a) || state.visited[b] - state.visited[a];
let counts = {}, view = '', sel = null, auto = true, fly = null;

/* ---------- caméra ---------- */
function flyTo(o, ms = 1700, e = 'io') {
  const a = { ...cam }, dl = o.lon == null ? 0 : ((o.lon - a.lon + 540) % 360 + 360) % 360 - 180;
  if (fly) fly.ms = -1; if (o.ox != null) aim.ox = o.ox; if (o.oy != null) aim.oy = o.oy;
  const far = o.lon == null ? 0 : d3.geoDistance([a.lon, a.lat], [o.lon, o.lat ?? a.lat]);
  fly = tween(ms, k => { cam.lon = a.lon + dl * k; ['lat', 'dist', 'ox', 'oy'].forEach(p => { if (o[p] != null) cam[p] = a[p] + (o[p] - a[p]) * k; }); cam.dist += Math.sin(Math.PI * k) * Math.min(1.1, far * .55) * (o.hop ?? 1); }, e, () => (fly = null));
}
const halt = () => { if (fly) { fly.ms = -1; fly = null; } };
const aim = { ox: 0, oy: -.03 };
const wide = () => (innerWidth / innerHeight) / (16 / 9);
const STAGE = { globe: { dist: 4.6, ox: 0, oy: -.03, lat: 24 }, pass: { dist: 3.5, ox: -.3, oy: .02, lat: 18 }, cards: { dist: 2.35, ox: 0, oy: .93, lat: 30 }, me: { dist: 3.9, ox: -.24, oy: .02, lat: 14 } };
const homeLon = () => (GEO.has(state.home) ? GEO.get(state.home).ctr[0] : 10);

/* ---------- messages ---------- */
let tt; function toast(m, act, fn) { const t = $('#toast'); t.innerHTML = `<span>${esc(m)}</span>${act ? `<button>${act}</button>` : ''}`; if (act) $('button', t).onclick = () => { t.classList.remove('on'); fn(); }; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), act ? 6000 : 3200); }
const keep = () => save() || toast('Plus assez de place pour enregistrer');

/* ---------- couleurs et globe ---------- */
function paint() {
  const n = parseInt(state.color.slice(1), 16), l = (.299 * (n >> 16) + .587 * ((n >> 8) & 255) + .114 * (n & 255)) / 255;
  root.style.setProperty('--acc', state.color); root.style.setProperty('--inkon', l > .62 ? '#111' : '#fff'); root.style.setProperty('--city', state.cityColor);
  E.color(state.color, state.wishColor); E.pin = state.cityColor; sync();
}
function sync(now) { E.visited(Object.keys(state.visited).filter(c => GEO.has(c)), now); E.wishes(state.showWish ? Object.keys(state.wish).filter(c => GEO.has(c) && !has(c)) : []); hud(); years(); }

function show(v) {
  if (v === view) return; stopReplay(); view = v; document.body.dataset.v = v; closePanel(true); tip(null);
  $$('.v').forEach(x => x.classList.toggle('on', x.id === v));
  $$('#nav button').forEach((b, i) => { b.classList.toggle('on', b.dataset.v === v); if (b.dataset.v === v) $('#nav').style.setProperty('--i', i); });
  E.flight(null); auto = v !== 'trips';
  if (v === 'trips') return openTrips();
  if (v === 'pass') passport(); if (v === 'cards') deck(); if (v === 'me') profile();
  flyTo({ ...STAGE[v], lon: cam.lon + (v === 'cards' ? 40 : 16) }, 1900);
}

/* ---------- page Globe ---------- */
const contCount = l => new Set(l.map(c => byCode.get(c).k)).size, s = (n, one, many) => (n > 1 ? many || one + 's' : one);
function hud(l = list(), anim) {
  l = l.filter(c => byCode.has(c));   anim ? roll($('#cn'), l.length) : ($('#cn').textContent = l.length); const k = contCount(l);
  $('#cl').textContent = l.length > 1 ? 'pays visités' : 'pays visité'; $('#cs').textContent = l.length ? `${Math.max(1, Math.round(l.length / C.length * 100))} % du monde, ${k} ${s(k, 'continent')}` : 'Clique sur un pays pour commencer';
}
let line = [];
const sum = l => { const n = l.filter(c => byCode.has(c)).length, i = l.length - n; return [n && `${n} pays`, i && `${i} ${s(i, 'île')}`].filter(Boolean).join(', '); };
function years() {
  const g = d3.groups([...list(), ...subsOn.map(x => x.c).filter(has)].sort((a, b) => state.visited[a] - state.visited[b]), yr).sort((a, b) => (a[0] || 9e9) - (b[0] || 9e9)); line = g; if (!g.length) return ($('#years').innerHTML = '');
  /* les années de voyage prennent la place, les années vides se resserrent en petits traits */
  const at = new Map(g.map(x => [x[0] ? +x[0] : 'z', x])), dated = g.filter(x => x[0]).map(x => +x[0]), slots = [], room = k => 1 + .42 * (Math.min(5, k) - 1);
  if (dated.length) for (let y = dated[0]; y <= Math.max(dated[dated.length - 1], new Date().getFullYear()); y++) slots.push(at.has(y) ? [y, at.get(y), room(at.get(y)[1].length)] : [y, null, .13]);
  if (at.has('z')) slots.push([0, at.get('z'), room(at.get('z')[1].length)]);
  const all = slots.reduce((a, x) => a + x[2], 0), W = 1440, unit = Math.min(210, W / all), w = Math.min(46, unit * .8), span = all * unit; let x = 0;
  const html = slots.map(([y, q, k]) => {
    const c = x + k * unit / 2, wd = k * unit; x += wd; if (!q) return `<s style="left:${c / W * 100}%"></s>`;
    const l = q[1], n = Math.min(5, l.length), st = n > 1 ? Math.min(w * .72, (wd - w - 10) / (n - 1)) : 0, L = c / W * 100, i = g.indexOf(q);
    return `<div class="y lit${L > 84 ? ' r' : L < 12 ? ' l' : ''}" style="left:${L}%"><button class="st" data-g="${i}" style="width:${w + st * (n - 1)}px" aria-label="${y || 'Sans date'}, ${sum(l)}">${l.slice(0, n).map((c, q) => `<img src="${flag(c)}" alt="" style="left:${q * st}px;--q:${q};z-index:${9 - q}">`).join('')}</button><em>${y || 'Sans date'}</em><div class="pop"><h4>${y || 'Sans date'}<small>${sum(l)}</small></h4><div>${l.map(c => `<button data-c="${c}"><img src="${flag(c)}" alt="">${esc(info(c).name)}</button>`).join('')}</div></div></div>`;
  }).join('');
  $('#years').innerHTML = `<button id="play" aria-label="Rejouer mes voyages"><svg viewBox="0 0 24 24"><path d="M7 4.500v15l13-7.500z"/></svg></button><div class="yl" style="--w:${w.toFixed(1)}px"><u style="width:${span / W * 100}%"></u>${html}<i></i></div>`;
}
$('#years').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'play') return replay(); select(b.dataset.c || line[+b.dataset.g][1][0]); };
function stopReplay() {
  if (!jobs.some(j => j[2])) return;
  for (let i = jobs.length; i--;) if (jobs[i][2]) jobs.splice(i, 1);
  $('#years').classList.remove('run'); sync(); auto = true;
}
function replay() {
  stopReplay(); closePanel(true); const got = [], n = line.length, step = Math.max(300, Math.min(620, 11000 / n)), bar = k => { const y = $$('.y')[k]; $('.yl > i').style.setProperty('--p', y ? y.style.left : '0%'); $$('.y').forEach(q => q.classList.toggle('now', q === y)); };
  E.visited([]); hud([]); $$('.y').forEach(y => y.classList.remove('lit')); bar(-1); auto = false; $('#years').classList.add('run');
  line.forEach(([, l], i) => after(500 + i * step, () => { got.push(...l); E.visited(got); hud(got); $$('.y')[i].classList.add('lit'); bar(i); const g = GEO.get(l[0]); flyTo({ ...STAGE.globe, lon: g.ctr[0], lat: g.ctr[1] * .7, hop: 0 }, step * 1.45); }, 1));
  after(700 + n * step, () => { $('#years').classList.remove('run'); sync(); auto = true; flyTo({ ...STAGE.globe }, 1600); }, 1);
}

/* ---------- fiche d'un pays ---------- */
const km = c => (state.home && GEO.has(state.home) ? Math.round(d3.geoDistance(GEO.get(state.home).ctr, GEO.get(c).ctr) * 6371) : 0);
function setVisited(c, on, y) {
  if (on) { state.visited[c] = Date.now(); if (y) state.years[c] = y; delete state.wish[c]; } else { delete state.visited[c]; delete state.years[c]; }
  keep(); sync();
}
const pins = c => (E.pins = (state.cities[c] || []).map(x => ({ n: fr(x.n), p: x.c })), E.redraw());
function select(c, move = true) {
  const g = GEO.get(c), o = info(c); if (!g || !o) return; stopReplay(); sel = c; auto = false; tip(null); const P = $('#panel');
  const on = has(c), ci = state.cities[c] || [], np = counts[c] || 0, isl = subsOn.filter(x => x.p === c), D = km(c), y = yr(c);
  P.innerHTML = `<div class="pf"><img src="${flag(c)}" alt=""></div><button class="cx" aria-label="Fermer">${X}</button>
    <div class="phead"><h2 class="a${o.name.length > 14 ? ' long' : ''}">${esc(o.name)}</h2></div>
    <div class="pscroll">${on ? `<button class="pdate a" style="--n:1" data-year>${y ? `Visité en ${y}` : 'Ajouter une année'}${PEN}</button>` : `<span class="pdate a" style="--n:1">${state.wish[c] ? 'Dans tes envies' : 'Pas encore visité'}</span>`}
      <div class="pn a" style="--n:2"><div><b>${c === state.home ? 'Ici' : state.home ? D.toLocaleString('fr-FR') : '–'}</b><span>${c === state.home ? 'chez toi' : 'km de chez toi'}</span></div><div><b>${ci.length}</b><span>${s(ci.length, 'ville')}</span></div><div><b>${np}</b><span>${s(np, 'photo')}</span></div></div>
      ${on || ci.length ? `<div class="a" style="--n:3">${ci.map((x, i) => `<div class="cy"><i></i>${esc(fr(x.n))}<button data-rc="${i}" aria-label="Retirer">${X}</button></div>`).join('')}</div>` : ''}
      ${on ? `<h3 class="a" style="--n:4">Photos<button class="plus" data-ph aria-label="Ajouter des photos">${PLUS}</button></h3><div class="ph"></div>` : '<div class="wk"></div>'}
      ${isl.length ? `<h3 class="a" style="--n:5">Îles et territoires</h3><div class="isl a" style="--n:5">${isl.map(x => `<button data-go="${x.c}"><img src="${flag(x.c)}" alt="">${esc(x.name)}${has(x.c) ? CHECK : ''}</button>`).join('')}</div>` : ''}</div>
    <div class="pact">${on ? `<button class="btn go" data-off>${CHECK}Visité</button><button class="btn" data-city>Ajouter une ville</button>` : `<button class="btn go" data-on>Marquer visité</button><button class="btn" data-wish>${state.wish[c] ? 'Retirer l\'envie' : 'J\'ai envie'}</button>`}</div>`;
  P.classList.add('on'); document.body.classList.add('open'); pins(c); E.select(c); if (on && np) thumbs(c); if (!on) spots(c, () => sel === c);
  if (move) { const a = Math.max(.012, Math.min(1, g.ang)); flyTo({ lon: g.ctr[0], lat: Math.max(-68, Math.min(68, g.ctr[1])), dist: a < .06 ? 1.05 + a * 3.5 : 1.16 + a * 2.1, ox: 0, oy: 0 }, 2000); }
}
let urls = [];
async function thumbs(c) { const l = await photos.of(c); if (sel !== c) return; urls.forEach(u => URL.revokeObjectURL(u)); urls = l.map(p => URL.createObjectURL(p.type === 'video' ? p.thumb || new Blob() : p.blob || p.thumb)); $('.ph').innerHTML = urls.map((u, i) => `<button data-see="${i}"${l[i].type === 'video' ? ' class="vid"' : ''}>${l[i].type === 'video' && !(l[i].thumb && l[i].thumb.size) ? '' : `<img src="${u}" alt="">`}</button>`).join(''); shots = l; }
let shots = [];
$('#panel').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset, c = sel;
  if (b.classList.contains('cx')) return closePanel();
  if (d.go) return select(d.go);
  if ('on' in d) { setVisited(c, true); select(c, false); return yearGrid(c); }
  if ('off' in d) { const was = [state.visited[c], state.years[c]]; setVisited(c, false); select(c, false); return toast(`${info(c).name} retiré`, 'Annuler', () => { state.visited[c] = was[0]; if (was[1]) state.years[c] = was[1]; keep(); sync(); if (sel === c) select(c, false); }); }
  if ('wish' in d) { if (state.wish[c]) delete state.wish[c]; else state.wish[c] = Date.now(); keep(); sync(); return select(c, false); }
  if ('year' in d) return yearGrid(c);
  if ('y' in d) { if (+d.y) state.years[c] = +d.y; else delete state.years[c]; keep(); sync(); return select(c, false); }
  if ('city' in d) return pickCity(c, x => { const l = state.cities[c] || (state.cities[c] = []); if (!l.some(y => y.n === x.n)) l.push(x); keep(); if (sel === c) select(c, false); });
  if ('rc' in d) { state.cities[c].splice(+d.rc, 1); if (!state.cities[c].length) delete state.cities[c]; keep(); return select(c, false); }
  if ('ph' in d) { imgTo = files => addPhotos(c, files); $('#f-img').multiple = true; return $('#f-img').click(); }
  if ('see' in d) seePhoto(+d.see);
  if ('spot' in d) seeSpot(+d.spot, [LEFT, RIGHT]);
};
function yearGrid(c) { const now = new Date().getFullYear(), y = yr(c); $('.pscroll').innerHTML = `<span class="pdate">C'était en quelle année ?</span><div class="yg"><button class="w" data-y="0">Sans date</button>${d3.range(now, 1949, -1).map(v => `<button data-y="${v}" class="${v === y ? 'on' : ''}">${v}</button>`).join('')}</div>`; const o = $('.yg .on'); if (o) o.scrollIntoView({ block: 'center' }); }
function closePanel(quiet) { if (!sel) return; sel = null; $('#panel').classList.remove('on'); document.body.classList.remove('open'); E.select(null); if (!quiet) { auto = true; flyTo({ ...STAGE.globe }, 1500); } }

/* ---------- photos ---------- */
let imgTo = null;
$('#f-img').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length && imgTo) imgTo(f); };
async function shrink(src, max, type = 'image/jpeg') {
  const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }), k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c.toDataURL(type, .84);
}
async function small(file, max, type) { const u = URL.createObjectURL(file); try { return await shrink(u, max, type); } finally { URL.revokeObjectURL(u); } }
async function addPhotos(c, files) {
  let n = 0; for (const f of files) try { await photos.put({ id: newId(), country: c, date: f.lastModified || Date.now(), blob: await (await fetch(await small(f, 2000))).blob() }); n++; } catch {}
  counts = await photos.counts(); if (sel === c) select(c, false); toast(n ? `${n} ${s(n, 'photo ajoutée', 'photos ajoutées')}` : 'Images illisibles');
}
let si = 0, vurl = '';
new MutationObserver(() => { const v = $('#see video'); if (v && !$('#see').classList.contains('on')) v.pause(); }).observe($('#see'), { attributes: true, attributeFilter: ['class'] });
function seePhoto(i) {
  si = (i + shots.length) % shots.length; const p = shots[si], S = $('#see');
  if (vurl) URL.revokeObjectURL(vurl); vurl = p.type === 'video' && p.blob ? URL.createObjectURL(p.blob) : '';
  S.innerHTML = `${vurl ? `<video src="${vurl}" controls autoplay></video>` : `<img src="${urls[si]}" alt="">`}${shots.length > 1 ? `<button class="arr l" data-m="-1">${LEFT}</button><button class="arr r" data-m="1">${RIGHT}</button>` : ''}<div class="acts"><button class="btn no" data-del>Supprimer</button><button class="btn" data-x>Fermer</button></div>`; S.classList.add('on');
  S.onclick = async e => { const b = e.target.closest('button'); if (!b) { if (e.target === S) S.classList.remove('on'); return; } if (b.dataset.m) return seePhoto(si + +b.dataset.m); S.classList.remove('on'); if ('del' in b.dataset) { await photos.del(p.id); if (p.part) L.drop(p.id); counts = await photos.counts(); if (sel) select(sel, false); toast('Photo supprimée', 'Annuler', async () => { await photos.put(p); counts = await photos.counts(); if (sel) select(sel, false); }); } };
}

/* ---------- recherche et choix ---------- */
let pk = null, ri = 0;
function pick(ph, items, done) { pk = { items, done }; $('#q').placeholder = ph; $('#q').value = ''; $('#res').innerHTML = ''; $('#pal').classList.add('on'); fill(); $('#q').focus(); }
const palOff = () => { $('#pal').classList.remove('on'); $('#q').blur(); pk = null; };
function fill() { pk.now = pk.items($('#q').value.trim()); ri = 0; $('#res').innerHTML = pk.now.map((r, i) => `<li data-i="${i}" class="${i ? '' : 'on'}" style="--n:${Math.min(i, 8)}">${r.img ? `<img src="${r.img}" alt="">` : ''}<div>${esc(r.t)}${r.d ? `<small>${esc(r.d)}</small>` : ''}</div>${r.s ? `<span>${esc(r.s)}</span>` : ''}</li>`).join('') || '<li class="none">Rien trouvé</li>'; $('#res').scrollTop = 0; }
const take = i => { const r = pk && pk.now[i], f = pk && pk.done; if (!r) return; palOff(); f(r.v); };
$('#q').oninput = fill; $('#res').onclick = e => { const l = e.target.closest('[data-i]'); if (l) take(+l.dataset.i); }; $('#pal').onclick = e => { if (e.target.id === 'pal') palOff(); };
const places = [...C, ...subsOn], ALIAS = { PS: 'israel' };
const pickPlace = (ph, done, only) => pick(ph, q => { const k = norm(q); return (only ? C : places).filter(c => (k || byCode.has(c.c)) && norm(c.name + ' ' + (ALIAS[c.c] || '')).includes(k)).sort((a, b) => (k ? norm(b.name).startsWith(k) - norm(a.name).startsWith(k) : 0) || has(b.c) - has(a.c) || a.name.localeCompare(b.name, 'fr')).slice(0, 60).map(c => ({ img: flag(c.c), t: c.name, s: has(c.c) ? (yr(c.c) || 'Visité') + '' : subMap.has(c.c) ? byCode.get(subMap.get(c.c).p).name : CONT[c.k], v: c.c })); }, done);
async function pickCity(code, done, whole) {
  const l = await cities(code);
  pick('Quelle ville ?', q => [...(whole && !q ? [{ t: `Tout le pays`, d: info(code).name, v: null }] : []), ...findCities(l, q).map(([c, alt]) => ({ t: alt && norm(fr(c[0])) !== norm(alt) ? alt : fr(c[0]), d: alt && norm(fr(c[0])) !== norm(alt) ? c[0] : '', v: { n: c[0], c: [c[1], c[2]] } }))], done);
}
const search = () => pickPlace('Où veux-tu aller ?', c => { show('globe'); select(c); });

/* ---------- fenêtres de saisie ---------- */
const box = $('#dlg .box'), dlgOff = () => { $('#dlg').classList.remove('on'); document.activeElement.blur(); };
$('#dlg').onpointerdown = e => { if (e.target.id === 'dlg') dlgOff(); };
/* champs : [clé, libellé, type, large, exemple] */
function form(title, fields, v, ok, del) {
  box.classList.remove('wide'); box.innerHTML = `<h2>${esc(title)}</h2><div class="fg">${fields.map(([k, l, t, w, ph]) => `<label class="${w ? 'w' : ''}">${l}<input name="${k}" type="${t || 'text'}" value="${esc(v[k] || '')}" placeholder="${esc(ph || '')}" maxlength="${k === 'u' ? 2000 : 200}" autocomplete="off" spellcheck="false"></label>`).join('')}</div><div class="dacts">${del ? '<button type="button" class="btn no" data-del>Supprimer</button>' : '<button type="button" class="btn" data-x>Annuler</button>'}<button class="btn go">Enregistrer</button></div>`;
  box.onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('x' in b.dataset) dlgOff(); if ('del' in b.dataset) { dlgOff(); del(); } };
  box.onsubmit = e => { e.preventDefault(); const o = Object.fromEntries([...new FormData(box)].map(([k, x]) => [k, x.trim()])); if (ok(o) !== false) dlgOff(); };
  $('#dlg').classList.add('on'); $('input', box).focus();
}
function dates(title, a, z, ok) {
  box.classList.add('wide'); let m = day(a || today()); m.setDate(1); let hold = false;
  const month = (d, k) => { const y = d.getFullYear(), n = new Date(y, d.getMonth() + 1, 0).getDate(), off = (d.getDay() + 6) % 7; return `<div><h3>${k ? '' : `<button type="button" data-m="-1" aria-label="Mois précédent">${LEFT}</button>`}${d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}${k ? `<button type="button" class="r" data-m="1" aria-label="Mois suivant">${RIGHT}</button>` : ''}</h3><div class="cg">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<small>${x}</small>`).join('')}${d3.range(1, n + 1).map(i => { const q = iso(new Date(y, d.getMonth(), i, 12)); return `<button type="button" data-d="${q}" style="${i === 1 ? `grid-column:${off + 1}` : ''}" class="${q === a ? 'a0 ' : ''}${q === (z || a) ? 'a1 ' : ''}${a && z && q > a && q < z ? 'in' : ''}">${i}</button>`; }).join('')}</div></div>`; };
  const draw = () => { const n = new Date(m.getFullYear(), m.getMonth() + 1, 1, 12); box.innerHTML = `<h2>${esc(title)}</h2><div class="cal">${month(m, 0)}${month(n, 1)}</div><div class="dacts"><button type="button" class="btn" data-x>Annuler</button><button class="btn go"${a ? '' : ' disabled'}>${a ? `${range({ from: a, to: z || a })}, ${gap(a, z || a) + 1} ${s(gap(a, z || a) + 1, 'jour')}` : 'Choisis tes dates'}</button></div>`; };
  box.onclick = e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if ('x' in d) return dlgOff(); if (d.m) { m = new Date(m.getFullYear(), m.getMonth() + +d.m, 1, 12); return draw(); } if (d.d) { if (hold && d.d >= a) { z = d.d; hold = false; } else { a = d.d; z = ''; hold = true; } draw(); } };
  box.onsubmit = e => { e.preventDefault(); if (a) { dlgOff(); ok(a, z || a); } };
  draw(); $('#dlg').classList.add('on');
}

/* ---------- voyages ---------- */
let trip = null, sd = '';
const title = t => (t.city ? fr(t.city) : info(t.code).name), place = t => `${t.city || info(t.code).name}, ${info(t.code).name}`, order = () => { const n = today(), l = state.trips.filter(t => t.to >= n).sort((a, b) => a.from.localeCompare(b.from)); return [...l, ...state.trips.filter(t => t.to < n).sort((a, b) => b.from.localeCompare(a.from))]; };
const maps = x => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(x);
let homeCity = null;
async function origin() { if (state.home && (!homeCity || homeCity.k !== state.home)) { const l = await cities(state.home); homeCity = { k: state.home, n: l[0] ? l[0][0] : info(state.home).name, p: l[0] ? [l[0][1], l[0][2]] : GEO.get(state.home).ctr }; } return state.home ? homeCity : null; }
const newTrip = code => { const go = c => pickCity(c, x => dates('Quand pars-tu ?', '', '', (a, z) => { const t = { id: newId(), code: c, city: x ? x.n : '', wn: x ? x.n : '', c: x ? x.c : GEO.get(c).ctr.map(v => +v.toFixed(3)), from: a, to: z, acts: {}, fl: [], st: [] }; state.trips.push(t); keep(); trip = t.id; if (view === 'trips') openTrips(t.id); else show('trips'); }), true); code ? go(code) : pickPlace('Où vas-tu ?', go); };
function openTrips(id) {
  const l = order(), t = l.find(x => x.id === (id || trip)) || l[0];
  if (!t) { trip = null; E.flight(null); $('#trips').innerHTML = `<div class="void"><h1 class="a">Où vas-tu ?</h1><p class="a" style="--n:1">Ton programme, ta météo et tes billets au même endroit.</p><button class="btn go a" style="--n:2" data-new>Créer un voyage</button></div>`; auto = true; return flyTo({ dist: 3.6, ox: .22, oy: .02, lat: 22, lon: cam.lon + 16 }, 1900); }
  auto = false; trip = t.id; const n = today(), len = gap(t.from, t.to) + 1, left = gap(n, t.from), over = t.to < n, nm = title(t);
  sd = n >= t.from && n <= t.to ? n : t.from;
  $('#trips').innerHTML = `<div class="tr"><h1 class="a" style="--fs:${Math.min(92, Math.round(540 / (nm.length * .5)))}px">${esc(nm)}</h1><div class="tsub a" style="--n:1"><img src="${flag(t.code)}" alt="">${range(t)}<b>${over ? 'terminé' : left > 1 ? `dans ${left} jours` : left === 1 ? 'demain' : 'en cours'}</b><button data-t="dates" aria-label="Changer les dates">${PEN}</button><button data-t="del" aria-label="Supprimer le voyage">${BIN}</button></div>
    ${over && !t.done ? `<div class="back a" style="--n:2"><button class="btn go" data-t="done">Ajouter à mon passeport</button><button class="btn" data-t="nogo">Je n'y suis pas allé</button></div>` : ''}
    <div class="wx a" style="--n:2"></div><div class="wn"></div><ul class="pl"></ul>
    <form class="add a" style="--n:4"><input name="n" placeholder="Ajouter une activité" maxlength="200" autocomplete="off"><input name="t" type="time" aria-label="Heure"><button aria-label="Ajouter">${PLUS}</button></form>
    <div class="lk a" style="--n:5"><a href="${esc(maps(`restaurants ${place(t)}`))}" target="_blank">Restos${EXT}</a><a href="${esc(`https://www.getyourguide.fr/s/?q=${encodeURIComponent(place(t))}&date_from=${t.from > n ? t.from : n}&date_to=${t.to > n ? t.to : n}`)}" target="_blank">Activités${EXT}</a><button data-t="fl">${PLUS}Vol</button><button data-t="st">${PLUS}Logement</button></div><div class="bk a" style="--n:6"></div></div>
    <div class="nx">${l.filter(x => x !== t).slice(0, 12).map((x, i) => `<button data-go="${x.id}" class="a${x.to < n ? ' past' : ''}" style="--n:${5 + Math.min(i, 3)}"><img src="${flag(x.code)}" alt=""><span>${esc(title(x))}<small>${range(x)}</small></span></button>`).join('')}<button class="new a" style="--n:6" data-new aria-label="Nouveau voyage">${PLUS}</button></div>`;
  drawDays(t); plan(t); books(t); flight(t);
  loadWx(t).then(ok => ok && trip === t.id && view === 'trips' && drawDays(t)).catch(() => {});
}
async function flight(t) {
  const h = await origin(); if (trip !== t.id || view !== 'trips') return; const p = t.c.length ? t.c : GEO.get(t.code).ctr;
  if (!h || d3.geoDistance(h.p, p) < .004) { E.flight(null); return flyTo({ lon: p[0], lat: Math.max(-60, Math.min(60, p[1])), dist: 1.5, ox: .19, oy: -.02 }, 2100); }
  const m = d3.geoInterpolate(h.p, p)(.5), a = d3.geoDistance(h.p, p); E.flight(h.p, p);
  flyTo({ lon: m[0], lat: Math.max(-58, Math.min(58, m[1] - (a < 1 ? 1 : 14))), dist: Math.min(4.7, 1.36 + a * 1.75), ox: .19, oy: -.02 }, 2100);
}
function drawDays(t) {
  const w = wx[t.id], n = Math.min(60, gap(t.from, t.to) + 1), usual = w && w.avg, ds = d3.range(n).map(i => plus(t.from, i)), any = w && ds.some(d => w.d[d] || usual), box = $('.wx'), x0 = box.scrollLeft;
  box.innerHTML = ds.map(d => { const v = w && (w.d[d] || usual); return `<button data-d="${d}" class="${d === sd ? 'on' : ''}${any ? '' : ' nw'}"><small>${fmt(d, { weekday: 'short', day: 'numeric' })}</small>${v ? `<svg viewBox="0 0 24 24">${ART[v[0]]}</svg><b>${v[1]}°</b>` : ''}${(t.acts[d] || []).length ? '<u></u>' : ''}</button>`; }).join(''); box.scrollLeft = x0;
  const miss = usual && ds.find(d => !w.d[d]); $('.wn').textContent = miss ? (miss === ds[0] ? `Temps habituel à cette période. Vraies prévisions à partir du ${fmt(plus(t.from, -15), { day: 'numeric', month: 'long' })}.` : `Temps habituel à partir du ${fmt(miss, { day: 'numeric', month: 'long' })}.`) : '';
}
function plan(t) { const l = t.acts[sd] || []; $('.pl').innerHTML = l.map((a, i) => `<li class="a${a.ok ? ' ok' : ''}" style="--n:${Math.min(i, 8)}"><time>${esc(a.t || '')}</time><i data-ok="${i}" role="checkbox" aria-checked="${!!a.ok}"></i><span>${esc(a.n)}</span>${a.u ? `<a href="${esc(a.u)}" target="_blank" aria-label="Ouvrir le lien">${EXT}</a>` : ''}<button data-ra="${i}" aria-label="Retirer">${X}</button></li>`).join('') || `<li class="none">Rien de prévu ${fmt(sd, { weekday: 'long' })}</li>`; }
function books(t) {
  const b = $('.bk'); b.classList.toggle('two', t.fl.length + t.st.length > 1);
  b.innerHTML = t.fl.map((x, i) => `<button class="tk" data-fl="${i}">${(x.q || []).length ? '<span class="qr">Billet</span>' : ''}<span><b>${esc(x.t1 || '--:--')}</b><small>${esc(x.a || '')}</small></span><svg viewBox="0 0 200 44" preserveAspectRatio="none"><path d="M6 38Q100 -22 194 38"/><path class="fp" d="M6 38Q100 -22 194 38" pathLength="1"/></svg><span><b>${esc(x.t2 || '--:--')}</b><small>${esc(x.b || '')}</small></span></button>`).join('') + t.st.map((x, i) => `<button class="sy" data-st="${i}">${x.p ? `<img src="${esc(x.p)}" alt="">` : ''}<span><b>${esc(x.n || 'Logement')}</b><small>${esc(x.i || (x.u ? 'Ouvrir le lien' : ''))}</small></span></button>`).join('')
    || (t.to >= today() ? `<div class="lk"><button data-t="gf">Chercher un vol sur Google Flights${EXT}</button></div>` : '');
}
async function flForm(t, i) {
  const x = t.fl[i], h = await origin();
  form(x ? 'Ton vol' : 'Ajouter un vol', [['a', 'Départ', '', 0, 'Bruxelles'], ['b', 'Arrivée', '', 0, 'Lisbonne'], ['t1', 'Décollage', 'time'], ['t2', 'Atterrissage', 'time'], ['d', 'Date', 'date'], ['n', 'Numéro de vol', '', 0, 'SN 3815']], x || { a: h ? fr(h.n) : '', b: title(t), d: t.from },
    o => { if (x) Object.assign(x, o); else t.fl.push({ ...o, q: [] }); keep(); if (trip === t.id) books(t); }, x && (() => { t.fl.splice(i, 1); keep(); books(t); }));
  if (x) { const r = document.createElement('div'); r.className = 'dacts'; r.innerHTML = `${(x.q || []).length ? '<button type="button" class="btn" data-see>Afficher le billet</button>' : ''}<button type="button" class="btn" data-bill>${(x.q || []).length ? 'Changer l\'image' : 'Ajouter mon QR code'}</button>`; box.append(r);
    r.onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('see' in b.dataset) { dlgOff(); return ticket(x); } imgTo = async f => { try { x.q = [{ i: await small(f[0], 1100, 'image/png'), s: '', p: '' }]; if (!save()) { x.q = []; save(); return toast('Image trop lourde'); } dlgOff(); books(t); ticket(x); } catch { toast('Image illisible'); } }; $('#f-img').multiple = false; $('#f-img').click(); }; }
}
function ticket(x, k = 0) { const S = $('#see'), n = x.q.length; S.innerHTML = `<div class="paper"><img src="${esc(x.q[k].i)}" alt="Billet"></div>${n > 1 ? `<button class="arr l" data-m="-1">${LEFT}</button><button class="arr r" data-m="1">${RIGHT}</button>` : ''}<div class="acts"><button class="btn" data-x>Fermer</button></div>`; S.classList.add('on'); S.onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.m) return ticket(x, (k + +b.dataset.m + n) % n); if (b || e.target === S) S.classList.remove('on'); }; }
function stForm(t, i) {
  const x = t.st[i];
  form(x ? 'Ton logement' : 'Ajouter un logement', [['u', 'Lien (Airbnb, Booking…)', 'text', 1, 'https://'], ['n', 'Nom', '', 1, 'Trouvé tout seul avec un lien Airbnb'], ['i', 'Infos', '', 1, 'Adresse, code, heure d\'arrivée…']], x || {}, o => {
    if (o.u && !/^https?:\/\//i.test(o.u)) { o.u = 'https://' + o.u; } if (!o.u && !o.n) { toast('Mets un lien ou un nom'); return false; }
    let air = false; try { air = o.u && /(^|\.)airbnb\./.test(new URL(o.u).hostname); } catch { toast('Lien invalide'); return false; }
    if (!o.n) o.n = air ? 'Logement Airbnb' : 'Logement'; let y = x; if (x) { if (x.u !== o.u) delete x.p; Object.assign(x, o); } else t.st.push(y = { ...o }); keep(); if (trip === t.id) books(t); grab(t, y);
  }, x && (() => { t.st.splice(i, 1); keep(); books(t); }));
  if (x && x.u) { const r = document.createElement('div'); r.className = 'dacts'; r.innerHTML = `<a class="btn" href="${esc(x.u)}" target="_blank">Ouvrir le lien${EXT}</a>`; box.append(r); }
}
async function grab(t, x) {
  if (!window.pc || !/^https:/i.test(x.u) || x.p) return; const url = x.u, doc = new DOMParser().parseFromString(await pc.page(url), 'text/html'), og = k => (doc.querySelector(`meta[property="og:${k}"]`) || { content: '' }).content, parts = og('title').split(' · ').map(v => v.trim()).filter(Boolean);
  if (x.u !== url) return;
  if (parts.length > 1 && x.n === 'Logement Airbnb') { x.n = parts.slice(0, 2).join(' · ').slice(0, 120); if (!x.i) x.i = parts.slice(2, 5).join(' · ').slice(0, 120); } else if (x.n === 'Logement' && parts[0]) x.n = parts[0].slice(0, 120);
  const im = og('image') && await pc.image(og('image')); if (im && x.u === url) try { x.p = await shrink(im, 720); } catch {}
  if (!save()) { delete x.p; keep(); } if (trip === t.id && view === 'trips') books(t);
}
$('#trips').addEventListener('wheel', e => { const r = e.target.closest('.wx, .bk, .nx'); if (r) r.scrollLeft += e.deltaY || e.deltaX; }, { passive: true });
$('#trips').onsubmit = e => { e.preventDefault(); const t = state.trips.find(x => x.id === trip), f = e.target, n = f.n.value.trim(); if (!n) return; const l = t.acts[sd] || (t.acts[sd] = []); l.push({ n, t: f.t.value, ok: 0, u: '' }); l.sort((a, b) => (a.t || '99').localeCompare(b.t || '99')); keep(); f.reset(); f.n.focus(); plan(t); drawDays(t); };
$('#trips').onclick = e => {
  const b = e.target.closest('button, i[data-ok]'); if (!b) return; const d = b.dataset, t = state.trips.find(x => x.id === trip);
  if ('new' in d) return newTrip(); if (d.go) return openTrips(d.go); if (!t) return;
  if (d.d) { sd = d.d; $$('.wx button').forEach(x => x.classList.toggle('on', x === b)); return plan(t); }
  if (d.ok) { const a = t.acts[sd][+d.ok]; a.ok = a.ok ? 0 : 1; keep(); return b.parentNode.classList.toggle('ok', !!a.ok); }
  if (d.ra) { t.acts[sd].splice(+d.ra, 1); if (!t.acts[sd].length) delete t.acts[sd]; keep(); plan(t); return drawDays(t); }
  if (d.fl) return flForm(t, +d.fl); if (d.st) return stForm(t, +d.st);
  if (d.t === 'fl') return flForm(t, -1); if (d.t === 'st') return stForm(t, -1);
  if (d.t === 'gf') return origin().then(h => window.open('https://www.google.com/travel/flights?hl=fr&curr=EUR&q=' + encodeURIComponent(`Flights ${h ? `from ${h.n} ` : ''}to ${t.city || info(t.code).name} on ${t.from}${t.to > t.from ? ` through ${t.to}` : ''}`), '_blank'));
  if (d.t === 'dates') return dates('Changer les dates', t.from, t.to, (a, z) => { const o = {}, n = gap(a, z); Object.keys(t.acts).sort().forEach(k => { const nk = plus(a, Math.max(0, Math.min(n, gap(t.from, k)))); o[nk] = (o[nk] || []).concat(t.acts[k]); }); t.acts = o; t.from = a; t.to = z; keep(); openTrips(t.id); });
  if (d.t === 'del' || d.t === 'nogo') { const i = state.trips.indexOf(t); state.trips.splice(i, 1); keep(); trip = null; openTrips(); return toast('Voyage supprimé', 'Annuler', () => { state.trips.splice(i, 0, t); keep(); if (view === 'trips') openTrips(t.id); }); }
  if (d.t === 'done') { t.done = 1; if (!has(t.code)) setVisited(t.code, true, day(t.to).getFullYear()); if (t.city && t.wn === t.city && t.c.length) { const l = state.cities[t.code] || (state.cities[t.code] = []); if (!l.some(x => x.n === t.city)) l.push({ n: t.city, c: t.c }); } keep(); show('globe'); select(t.code); toast(`${info(t.code).name} est dans ton passeport`); }
};

/* ---------- passeport ---------- */
const COL = { EU: '#4C8DF6', AS: '#FF9F1C', AF: '#FFC93C', NA: '#FF5A5F', SA: '#2EBD59', OC: '#2BC4B6' };
function passport() {
  const l = list().sort(byDate), p = l.length / C.length * 100, dist = l.reduce((a, c) => a + km(c) * 2, 0), nc = Object.values(state.cities).reduce((a, x) => a + x.length, 0), np = Object.values(counts).reduce((a, x) => a + x, 0), k = contCount(l), isl = subsOn.filter(x => has(x.c)), tours = dist / 40075;
  const rows = Object.entries(CONT).map(([k, n]) => [k, n, l.filter(c => byCode.get(c).k === k).length, C.filter(c => c.k === k).length]).sort((a, b) => b[2] - a[2]);
  $('#pass').innerHTML = `<div class="ps"><div class="pct a"><b id="pp">0</b><sup>%</sup><span>du monde<small>${l.length} pays sur ${C.length}</small></span></div><div class="ct">${rows.map(([k, n, a, b], i) => `<div class="a" style="--n:${i + 1}">${n}<u><i style="--c:${COL[k]};--w:${a / b};--n:${i}"></i></u><em><b>${a}</b> / ${b}</em></div>`).join('')}</div>
    <div class="st a" style="--n:7"><div><b data-r="${k}">0</b><span>${s(k, 'continent')}</span></div><div><b data-r="${nc}">0</b><span>${s(nc, 'ville')}</span></div><div><b data-r="${np}">0</b><span>${s(np, 'photo')}</span></div><div><b>${tours.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</b><span>${s(Math.floor(tours), 'tour')} de la Terre</span></div></div>
    <div class="fw">${[...l, ...isl.map(x => x.c)].map((c, i) => `<button data-c="${c}" title="${esc(info(c).name)}"><img src="${flag(c)}" alt="${esc(info(c).name)}" style="--n:${Math.min(i, 40)}"></button>`).join('')}</div></div>`;
  roll($('#pp'), p, 1600); $$('[data-r]').forEach(e => roll(e, +e.dataset.r, 1500));
}
$('#pass').onclick = e => { const b = e.target.closest('[data-c]'); if (b) { show('globe'); select(b.dataset.c); } };

/* ---------- collections ---------- */
let pos = 0, goal = 0, dl = [], cds = [], flipped = -1, flipv = 0, ent = 0, still = '';
const shape = c => { const g = GEO.get(c); if (!g.main) return ''; const f = { type: 'MultiPolygon', coordinates: E.shape(c) }, pr = d3.geoAzimuthalEqualArea().rotate([-g.ctr[0], -g.ctr[1]]).fitSize([248, 230], f); return d3.geoPath(pr)(f); };
function deck() {
  dl = list().sort(byDate); goal = Math.max(0, Math.min(goal || Math.min(6, dl.length >> 1), dl.length - 1)); pos = goal; flipped = -1; flipv = 0; ent = 0; still = ''; tween(1500, k => (ent = k), 'out');
  $('#cards').classList.toggle('nil', !dl.length);
  $('#deck').innerHTML = dl.length ? dl.map((c, i) => `<div class="cd" data-i="${i}"><div class="f"><img src="${flag(c)}" alt=""><div class="t">${esc(info(c).name)}<em>${yr(c) || ''}</em></div></div><div class="k"></div><div class="sh"></div></div>`).join('') : `<div class="void"><h1>Aucune carte</h1><p>Chaque pays visité devient une carte de ta collection.</p><button class="btn go" data-first>Ajouter un pays</button></div>`;
  cds = $$('.cd'); layout();
}
function backOf(i) { const c = dl[i], k = $('.k', cds[i]), n = (state.cities[c] || []).length, np = counts[c] || 0; k.innerHTML = `<h3>${esc(info(c).name)}</h3><svg viewBox="0 0 248 230"><path d="${shape(c)}"/></svg><p><span><b>${c === state.home ? 'Ici' : km(c).toLocaleString('fr-FR')}</b>${c === state.home ? 'chez toi' : 'km'}</span><span><b>${n}</b>${s(n, 'ville')}</span><span><b>${np}</b>${s(np, 'photo')}</span></p>`; }
const slide = n => { goal = Math.max(0, Math.min(dl.length - 1, goal + n)); flipped = -1; }, flip = () => { flipped = flipped === goal ? -1 : goal; if (flipped >= 0) backOf(goal); };
$('#deck').onclick = e => { if (e.target.closest('[data-first]')) return search(); const d = e.target.closest('.cd'); if (!d) return; const i = +d.dataset.i; if (i !== goal) { goal = i; flipped = -1; } else flip(); };
function layout() {
  const key = [pos.toFixed(4), ent.toFixed(4), flipv.toFixed(4)].join(); if (key === still) return; still = key;
  cds.forEach((d, i) => {
    const x = i - pos, a = Math.abs(x), g = Math.sign(x), near = Math.min(1, a), e = 1 - ent, off = a > 6.5; if (d.hidden !== off) d.hidden = off; if (off) return;
    const F = i === goal ? flipv : 0;
    d.style.transform = `translate3d(${g * (near * 236 + Math.max(0, a - 1) * 128)}px,${a * a * 7 + e * (520 + a * 90)}px,${-near * 170 - Math.max(0, a - 1) * 74}px) rotateZ(${x * 1.6}deg) rotateY(${-g * near * 36 + F * 180}deg)`; d.style.zIndex = 100 - Math.round(a * 4); d.lastChild.style.opacity = F > .5 ? 0 : Math.min(.72, Math.max(0, a - .2) * .16);
  });
  if (dl.length) $('#dk').textContent = `${Math.round(pos) + 1} sur ${dl.length}`;
}

/* ---------- profil ---------- */
const VERSION = '1.4.0';
let wid = false; if (window.pc) { const f = () => pc.widget('state').then(r => { wid = r.on; const b = $('[data-a=widget]'); if (b) b.setAttribute('aria-checked', wid); }); f(); pc.onWidget(f); }
const L = link({ state, known: c => !!info(c), photos, count: async () => { counts = await photos.counts(); }, busy: () => !!$('.ov.on') || (/INPUT/.test(document.activeElement.tagName) && !!document.activeElement.value), changed: refresh, status: () => { const e = $('#lk'); if (e) e.innerHTML = linkRow(); } });
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'à l\'instant' : m < 60 ? `il y a ${m} min` : `à ${new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`; };
function linkRow() {
  const w = L.wait ? `, ${L.wait} ${s(L.wait, 'photo')} pas encore ${s(L.wait, 'envoyée')} par le téléphone` : '', t = !L.on ? L.error || 'Tes voyages se mettent à jour tout seuls des deux côtés' : L.error || L.note || (L.run && !L.last ? 'Première synchronisation…' : L.last ? `À jour ${ago(L.last)}${w}` : 'Connecté');
  return L.on ? `<div class="mrow"><i class="dot${L.error ? ' no' : L.run ? ' go' : ''}"></i><span>Relié à mon téléphone<small>${esc(t)}</small></span><button class="btn" data-a="unlink">Déconnecter</button></div>` : `<button class="mrow" data-a="link"><span>Relier à mon téléphone<small>${esc(t)}</small></span>${RIGHT}</button>`;
}
async function connect() {
  if (!L.key) {
    box.classList.remove('wide'); box.innerHTML = `<h2>Relier à mon téléphone</h2><p class="hp">Il faut une fois la clé Google de Nomad : le fichier JSON téléchargé depuis Google Cloud. Tu peux aussi le glisser dans la fenêtre.</p><div class="dacts"><button type="button" class="btn" data-x>Annuler</button><button class="btn go">Choisir le fichier</button></div>`;
    box.onclick = e => { if (e.target.closest('[data-x]')) dlgOff(); }; box.onsubmit = e => { e.preventDefault(); $('#f-key').click(); }; return $('#dlg').classList.add('on');
  }
  toast('Continue dans ton navigateur'); const r = await L.connect(); toast(r || 'PC relié à ton téléphone');
}
async function useKey(text) { dlgOff(); const r = await L.setKey(text); if (r) return toast(r); connect(); }
$('#f-key').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) useKey(await f.text()); };
/* des changements arrivent du téléphone : on met à jour la page affichée sans la rejouer */
function refresh(P, ph) {
  const ks = Object.keys(P), still = f => { document.body.classList.add('calm'); f(); setTimeout(() => document.body.classList.remove('calm'), 60); };
  if (ks.length) { paint(); if (GEO.has(state.home)) E.home = GEO.get(state.home).ctr; homeCity = null; if (greet() && state.home) bye(); }
  if (sel && (ph || ks.some(k => k.split(':')[1] === sel || k[0] === 'v'))) still(() => select(sel, false));
  if (view === 'trips' && ks.some(k => /^[tdfh]:/.test(k))) { const t = state.trips.find(x => x.id === trip), d = sd; if (!t || P[`t:${trip}`]) openTrips(trip); else { drawDays(t); plan(t); books(t); } if (t && d >= t.from && d <= t.to) { sd = d; drawDays(t); plan(t); } }
  if (ph || ks.length) still(() => { if (view === 'pass') passport(); if (view === 'cards' && ks.some(k => /^[vc]:/.test(k))) deck(); if (view === 'me') profile(); });
}
function profile() {
  const h = state.home, np = Object.values(counts).reduce((a, x) => a + x, 0), tg = (k, t, d) => `<button class="mrow" role="switch" aria-checked="${!!state[k]}" data-tg="${k}"><span>${t}<small>${d}</small></span><i class="tg"></i></button>`;
  $('#me').innerHTML = `<div class="mbox"><h1 class="a">Profil</h1><div class="mgrp a" style="--n:1"><button class="mrow" data-a="home">${h ? `<img src="${flag(h)}" alt="">` : ''}<span>Chez moi<small>${h ? esc(info(h).name) : 'Choisir mon pays'}</small></span>${RIGHT}</button><div class="mrow"><span>Couleur</span><div class="sw">${PRESETS.map(c => `<button data-col="${c}" style="--c:${c}" class="${c.toLowerCase() === state.color.toLowerCase() ? 'on' : ''}" aria-label="${c}"></button>`).join('')}</div></div>${tg('autoRotate', 'Rotation du globe', 'Il tourne doucement quand tu n\'y touches pas')}${tg('showWish', 'Afficher mes envies', 'Les pays où tu veux aller, en couleur')}</div>
    ${window.pc ? `<div class="mgrp a" style="--n:2" id="lk">${linkRow()}</div><div class="mgrp a" style="--n:2"><button class="mrow" role="switch" aria-checked="${wid}" data-a="widget"><span>Widget sur le bureau<small>La Terre qui tourne, posée sur ton fond d'écran</small></span><i class="tg"></i></button></div>` : ''}
    <div class="mgrp a" style="--n:2"><button class="mrow" data-a="import"><span>Importer depuis mon téléphone<small>Sur le téléphone : Profil, Exporter, puis ouvre le fichier ici</small></span>${RIGHT}</button><button class="mrow" data-a="export"><span>Exporter une sauvegarde<small>${list().length} pays, ${state.trips.length} ${s(state.trips.length, 'voyage')}, ${np} ${s(np, 'photo')}</small></span>${RIGHT}</button></div>
    <p class="cr a" style="--n:3">Nomad ${VERSION} pour Windows<br>Météo : Open-Meteo.com. Villes : GeoNames. Cartes : Natural Earth.</p></div>`;
}
$('#me').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.col) { state.color = d.col; keep(); paint(); $$('.sw button').forEach(x => x.classList.toggle('on', x === b)); }
  if (d.tg) { state[d.tg] = !state[d.tg]; b.setAttribute('aria-checked', state[d.tg]); keep(); sync(); }
  if (d.a === 'widget') { wid = (await pc.widget('set', 'on', !wid)).on; b.setAttribute('aria-checked', wid); if (wid) toast('Fais tourner la Terre à la souris, molette pour la taille'); }
  if (d.a === 'link') connect(); if (d.a === 'unlink') { await L.off(); toast('PC déconnecté'); }
  if (d.a === 'home') askHome(() => profile()); if (d.a === 'import') $('#f-json').click();
  if (d.a === 'export') { toast('Préparation de la sauvegarde…'); try { await exportFile(); } catch { toast('Échec de l\'export'); } }
};
const askHome = done => pickPlace('Tu habites où ?', c => { state.home = c; if (!has(c)) state.visited[c] = Date.now(); keep(); sync(); homeCity = null; E.home = GEO.get(c).ctr; done(); }, true);

/* ---------- import ---------- */
async function load(file) {
  toast('Import en cours…'); let r;
  try { r = await importFile(file); } catch { return toast('Ce fichier n\'est pas une sauvegarde Nomad'); }
  counts = await photos.counts(); paint(); if (state.home) E.home = GEO.get(state.home).ctr; homeCity = null;
  toast(r.stored ? `${r.n} pays, ${r.trips} ${s(r.trips, 'voyage')} et ${r.photos} ${s(r.photos, 'photo')} importés` : 'Import partiel : plus assez de place');
  const fin = () => { const v = view; bye(); view = ''; show(v || 'globe'); }; state.home ? fin() : askHome(fin);
}
$('#f-json').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) load(f); };
let dz = 0; addEventListener('dragenter', e => { e.preventDefault(); dz++; if (e.dataTransfer.types.includes('Files')) document.body.classList.add('drop'); }); addEventListener('dragleave', () => { if (--dz <= 0) { dz = 0; document.body.classList.remove('drop'); } }); addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => { e.preventDefault(); dz = 0; document.body.classList.remove('drop'); const f = [...e.dataTransfer.files]; if (!f.length) return; if (/\.json$/i.test(f[0].name)) { const t = f[0].size < 5000 ? await f[0].text() : ''; /"client_id"/.test(t) ? useKey(t) : load(f[0]); } else if (sel && has(sel)) addPhotos(sel, f.filter(x => x.type.startsWith('image/'))); });

/* ---------- premier lancement ---------- */
function hello() {
  document.body.classList.add('greet'); $('#hello').innerHTML = `<div><h1 class="a">Bienvenue</h1><p class="a" style="--n:1">Récupère tes voyages du téléphone, ou commence ici.</p><div class="a" style="--n:2"><button class="btn go" data-l>Relier à mon téléphone</button><button class="btn" data-i>Importer un fichier</button><button class="btn" data-n>Commencer</button></div></div>`; $('#hello').classList.add('on');
  $('#hello').onclick = e => { const b = e.target.closest('button'); if (!b) return; if ('l' in b.dataset) connect(); else if ('i' in b.dataset) $('#f-json').click(); else askHome(() => { bye(); flyTo({ ...STAGE.globe, lon: homeLon() }, 1800); }); };
}
const bye = () => { document.body.classList.remove('greet'); $('#hello').classList.remove('on'); };

/* ---------- souris et clavier ---------- */
const Z = () => +root.style.getPropertyValue('--z') || 1;
function tip(c, x, y) { const o = c && info(c), t = $('#tip'); E.hover(o ? c : null); t.classList.toggle('on', !!o); $('#gl').classList.toggle('hit', !!o); if (!o) return; if (t.dataset.c !== c) { t.dataset.c = c; t.innerHTML = `<img src="${flag(c)}" alt="">${esc(o.name)}`; } const w = t.offsetWidth; t.style.transform = `translate(${Math.min(x / Z() + 18, innerWidth / Z() - w - 12)}px,${Math.min(y / Z() + 18, innerHeight / Z() - 60)}px)`; }
const lat = v => Math.max(-82, Math.min(82, v)), greet = () => document.body.classList.contains('greet');
{
  const cv = $('#gl'); let d = null, vx = 0, vy = 0, moved = 0, lt = 0, spin = null;
  cv.onpointerdown = e => { if (e.button) return; d = [e.clientX, e.clientY]; moved = 0; vx = vy = 0; if (spin) spin.ms = -1; cv.setPointerCapture(e.pointerId); cv.classList.add('drag'); };
  cv.onpointermove = e => {
    if (!d) { if (view === 'globe' && !greet()) tip(E.pick(e.clientX, e.clientY), e.clientX, e.clientY); return; }
    if (e.clientX === d[0] && e.clientY === d[1]) return; stopReplay(); halt(); const k = Math.sqrt(cam.dist * cam.dist - 1) * .2867 * 2 / innerHeight * 57.3; vx = (d[0] - e.clientX) * k; vy = (e.clientY - d[1]) * k; lt = T;
    cam.lon += vx / Math.max(.25, Math.cos(cam.lat / 57.3)); cam.lat = lat(cam.lat + vy); moved += Math.abs(e.clientX - d[0]) + Math.abs(e.clientY - d[1]); d = [e.clientX, e.clientY]; tip(null);
  };
  const end = e => { if (!d) return; cv.classList.remove('drag'); d = null; if (moved < 5) { if (e.type === 'pointerup' && view === 'globe' && !greet()) { const c = E.pick(e.clientX, e.clientY); c ? select(c) : closePanel(); } return; } if (T - lt < 60) spin = tween(900, k => { cam.lon += vx * (1 - k); cam.lat = lat(cam.lat + vy * (1 - k)); }, 'out'); };
  cv.onpointerup = end; cv.onpointercancel = end; cv.onpointerleave = () => !d && tip(null);
  cv.addEventListener('wheel', e => { if (view === 'cards') return; stopReplay(); halt(); const a = cam.dist, b = Math.max(1.03, Math.min(7, 1 + (a - 1) * Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * .0019))); fly = tween(260, k => (cam.dist = a + (b - a) * k), 'out', () => (fly = null)); }, { passive: true });
  let wt = 0; addEventListener('wheel', e => { if (view !== 'cards' || $('.ov.on') || T - wt < 70) return; wt = T; slide(Math.sign(e.deltaY || e.deltaX)); }, { passive: true });
}
$$('#nav button').forEach(b => (b.onclick = () => show(b.dataset.v))); $('#find').onclick = search;
if (window.pc) { $$('[data-w]').forEach(b => (b.onclick = () => pc.win(b.dataset.w))); pc.onMax(on => ($('[data-w=max] svg').innerHTML = on ? '<path d="M1.500 3.500h7v7h-7zM3.500 3.500v-2h7v7h-2"/>' : '<path d="M1.500 1.500h9v9h-9z"/>')); }
addEventListener('keydown', e => {
  const p = $('#pal').classList.contains('on'), typing = /INPUT/.test(document.activeElement.tagName);
  if (e.key === 'Escape') { if ($('#see').classList.contains('on')) $('#see').classList.remove('on'); else if (p) palOff(); else if ($('#dlg').classList.contains('on')) dlgOff(); else closePanel(); return; }
  if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!greet() && !$('#dlg').classList.contains('on')) p ? palOff() : search(); return; }
  if (p) { if (/Arrow(Up|Down)/.test(e.key) && pk.now.length) { e.preventDefault(); ri = (ri + (e.key === 'ArrowDown' ? 1 : -1) + pk.now.length) % pk.now.length; $$('#res li').forEach((l, i) => { l.classList.toggle('on', i === ri); if (i === ri) l.scrollIntoView({ block: 'nearest' }); }); } else if (e.key === 'Enter') { e.preventDefault(); take(ri); } return; }
  if ($('#see').classList.contains('on')) { const a = $(e.key === 'ArrowLeft' ? '#see .l' : e.key === 'ArrowRight' ? '#see .r' : '#none'); if (a) a.click(); return; }
  if (typing || greet() || $('.ov.on') || e.ctrlKey || e.altKey) return;
  if (/^[1-5]$/.test(e.key)) show($$('#nav button')[+e.key - 1].dataset.v);
  if (view === 'cards') { if (e.key === 'ArrowLeft') slide(-1); if (e.key === 'ArrowRight') slide(1); if ((e.key === ' ' || e.key === 'Enter') && dl.length) { e.preventDefault(); flip(); } }
});
const size = () => { root.style.setProperty('--z', Math.max(.6, Math.min(innerWidth / 1600, innerHeight / 900))); E.size(innerWidth, innerHeight, Math.min(devicePixelRatio, 2)); };
addEventListener('resize', size);

/* ---------- boucle ---------- */
function frame(dt) {
  T += dt;
  for (let i = jobs.length; i--;) if (jobs[i] && jobs[i][0] <= T) jobs.splice(i, 1)[0][1]();
  for (const w of [...tweens]) { const out = () => tweens.splice(tweens.indexOf(w), 1); if (w.ms < 0) { out(); continue; } const k = Math.min(1, (T - w.t0) / w.ms); w.fn(w.e(k)); if (k >= 1) { out(); w.end && w.end(); } }
  /* si un geste coupe le mouvement, le globe rejoint quand même sa place */
  if (!fly) { const q = 1 - Math.exp(-dt / 260); ['ox', 'oy'].forEach(p => { const d = aim[p] - cam[p]; if (d) cam[p] = Math.abs(d) < .0004 ? aim[p] : cam[p] + d * q; }); }
  if (auto && state.autoRotate && !fly) cam.lon -= dt * .0022;
  if (view === 'cards' && dl.length) { pos += (goal - pos) * (1 - Math.exp(-dt / 130)); if (Math.abs(goal - pos) < .0005) pos = goal; const f = flipped >= 0 ? 1 : 0; flipv += (f - flipv) * (1 - Math.exp(-dt / 120)); if (Math.abs(f - flipv) < .0005) flipv = f; layout(); }
  E.render(T, dt);
}
function intro() {
  const l = homeLon(); Object.assign(cam, { lon: l - 74, lat: 12, dist: 1.9, ox: 0, oy: 1.5 }); E.reveal = 0; E.alpha = 0;
  tween(900, k => (E.alpha = k), 'out'); document.body.classList.add('t1');
  flyTo({ lon: l - 28, oy: 1.2, hop: 0 }, 2300, 'out'); after(2300, () => { document.body.classList.add('t2'); flyTo({ ...STAGE.globe, lon: l, hop: 0 }, 2300); });
  after(3500, () => tween(1500, k => (E.reveal = k))); after(3900, () => { document.body.classList.remove('boot'); hud(list(), true); if (!state.home) hello(); }); after(5200, () => document.body.classList.add('done'));
}

size(); paint(); sync(true); view = 'globe'; document.body.dataset.v = 'globe'; if (GEO.has(state.home)) E.home = GEO.get(state.home).ctr;
document.fonts.ready.then(() => {
  if (TEST) { document.body.classList.remove('boot'); document.body.classList.add('done'); Object.assign(cam, STAGE.globe, { lon: homeLon() }); if (!state.home) hello(); } else intro();
  let l = performance.now(); const loop = n => { frame(Math.max(0, Math.min(60, n - l))); l = n; requestAnimationFrame(loop); }; requestAnimationFrame(loop); root.dataset.ready = 1;
});
photos.counts().then(o => { counts = o; }).catch(() => {}); L.start();
