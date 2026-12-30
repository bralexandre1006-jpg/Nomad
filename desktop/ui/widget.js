import { createEarth } from './globe.js';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], E = createEarth($('#g'), true), cam = E.cam, C = new Map([...window.NOMAD_COUNTRIES, ...window.NOMAD_SUBS].map(c => [c.c, c])), main = new Set(window.NOMAD_COUNTRIES.map(c => c.c));
let S = {}, set = {}, box = 0, at = null, drag = null, vel = 0, inside = null, moved = false, sized = false, free = 0;
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);

/* mêmes données que la fenêtre principale, relues à chaque enregistrement */
function data(first) {
  try { S = JSON.parse(localStorage.getItem('nomad.v1') || '{}') || {}; } catch { return; }
  const v = Object.keys(S.visited || {}).filter(c => E.geo.has(c)), n = v.filter(c => main.has(c)).length, acc = hex(S.color, '#2EBD59');
  E.color(acc, hex(S.wishColor, '#FF5A5F')); E.visited(v, first); E.wishes(S.showWish === false ? [] : Object.keys(S.wish || {}).filter(c => E.geo.has(c) && !(S.visited || {})[c]));
  document.documentElement.style.setProperty('--acc', acc); document.body.dataset.n = n;
  if (first && E.geo.has(S.home)) cam.lon = E.geo.get(S.home).ctr[0] + 20;
}
addEventListener('storage', e => { if (!e.key || e.key === 'nomad.v1') data(); });

function size() {
  box = Math.min(innerWidth, innerHeight - 60); E.size(box, box, Math.min(devicePixelRatio, 2)); const g = $('#g').style, r = box * .43, h = $('#shadow').style; g.width = g.height = box + 'px'; g.left = (innerWidth - box) / 2 + 'px';
  Object.assign(h, { width: r * 1.94 + 'px', height: r * 1.94 + 'px', left: innerWidth / 2 - r * .97 + 'px', top: box / 2 - r * .97 + 5 + 'px' }); { const q = r * .7071 + 4, at = (s, x, y) => { const P = $(s).style; P.left = innerWidth / 2 + x + 'px'; P.top = box / 2 + y + 'px'; }; at('#pull', q, q); at('#mv', -q, q); at('#lk', 0, r + 4); } if (!sized) { sized = true; cam.lat = 24; } cam.dist = Math.sqrt(1 + (.5 / .43 / Math.tan(16 * Math.PI / 180)) ** 2); E.redraw();
}
addEventListener('resize', size);

function options(o) { set = o || set; document.body.classList.toggle('lock', !!set.lock); $$('[data-k]').forEach(b => b.setAttribute('aria-checked', !!set[b.dataset.k])); $$('.seg button').forEach(b => b.classList.toggle('on', { s: 340, m: 440, l: 600 }[b.dataset.s] === set.size)); }
const menu = (x, y) => { const m = $('#menu'); if (x == null) return m.classList.remove('on'); m.style.translate = `${Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 4))}px ${Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 4))}px`; m.classList.add('on'); };
const ball = (x, y) => Math.hypot(x - innerWidth / 2, y - box / 2) < box * .43 + 3, hit = (x, y) => { const q = document.elementFromPoint(x, y); return ball(x, y) || !!(q && q.closest('.rb, #menu')); };
const touch = on => { if (on === inside) return; inside = on; document.body.classList.toggle('hot', on || $('#menu').classList.contains('on')); pc.widget('mouse', on ? 'in' : 'out'); if (!on) { at = null; tip(); } };
function tip() {
  const T = $('#tip'), c = at && !drag && !$('#menu').classList.contains('on') && ball(...at) ? E.pick(at[0] - (innerWidth - box) / 2, at[1]) : null, o = c && C.get(c); E.hover(o ? c : null); T.classList.toggle('on', !!o); if (!o) return;
  if (T.dataset.c !== c) { T.dataset.c = c; const no = (S.wish || {})[c] ? 'dans tes envies' : (S.visited || {})[c] ? '' : 'pas encore visité'; T.innerHTML = `<img src="/flags/${(main.has(c) ? c : o.f || c).toLowerCase()}.svg" alt="">${esc(o.name)}${no ? `<small>${no}</small>` : ''}`; }
  T.style.transform = `translate(${Math.max(4, Math.min(at[0] + 18, innerWidth - T.offsetWidth - 4))}px,${Math.min(at[1] + 16, innerHeight - 44)}px)`;
}

/* la Terre se tourne à la souris, les boutons du bord le déplacent, le coin ou la molette change sa taille */
addEventListener('mousemove', e => {
  if (drag) {
    if (Math.hypot(e.screenX - drag.sx, e.screenY - drag.sy) > 3) moved = true;
    if (drag.k === 'spin') { const f = 57.3 / (box * .43); vel = (drag.x - e.clientX) * f; cam.lon += vel; cam.lat = Math.max(-70, Math.min(75, cam.lat + (e.clientY - drag.y) * f)); drag.x = e.clientX; drag.y = e.clientY; drag.t = performance.now(); }
    else if (moved) pc.widget('mouse', drag.k === 'move' ? 'move' : 'pull');
    return;
  }
  at = [e.clientX, e.clientY]; touch(hit(...at));
});
addEventListener('mousedown', e => {
  if (e.button || e.target.closest('#menu, button')) return; menu(); const k = e.target.closest('#pull') ? 'pull' : e.target.closest('#mv') ? 'move' : ball(e.clientX, e.clientY) ? 'spin' : ''; if (!k || (set.lock && k !== 'spin')) return;
  moved = false; vel = 0; drag = { k, x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY, t: 0 }; document.body.classList.add(k); if (k === 'move') pc.widget('mouse', 'grab');
});
const drop = () => { if (!drag) return; const { k, t } = drag; drag = null; if (k === 'spin' && performance.now() - t > 90) vel = 0; document.body.classList.remove('spin', 'move', 'pull'); if (k === 'move') pc.widget('mouse', 'drop'); }; addEventListener('mouseup', drop); addEventListener('blur', drop);
let roll = 0, rolling = 0;
addEventListener('wheel', e => { if (set.lock || drag || !ball(e.clientX, e.clientY)) return; menu(); roll -= e.deltaY / 100; if (!rolling) rolling = setTimeout(() => { rolling = 0; pc.widget('mouse', 'wheel', roll); roll = 0; }, 30); }, { passive: true });
document.documentElement.addEventListener('mouseleave', () => { if (drag) return; menu(); touch(false); });
addEventListener('dblclick', e => { if (ball(e.clientX, e.clientY) && !moved && !e.target.closest('.rb, #menu')) pc.widget('open'); });
addEventListener('contextmenu', async e => { e.preventDefault(); if (!hit(e.clientX, e.clientY)) return; options(await pc.widget('state')); menu(e.clientX, e.clientY); });
addEventListener('click', async e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.a) { menu(); return pc.widget(d.a); } if (d.s) { menu(); return options(await pc.widget('set', 'size', d.s)); } options(await pc.widget('set', d.k, !set[d.k])); });

let last = 0, due = 0;
function loop(n) {
  requestAnimationFrame(loop); if (n - due < 31) return; const dt = Math.min(80, n - last || 32); last = n; due = n - ((n - due) % 32 || 0);
  if (!drag || drag.k !== 'spin') { vel *= Math.exp(-dt / 420); if (Math.abs(vel) > .05 || at) free = n + 2500; cam.lon += (Math.abs(vel) > .02 ? vel : 0) - ($('#menu').classList.contains('on') || n < free ? 0 : dt * .006); if (n > free) cam.lat += (24 - cam.lat) * (1 - Math.exp(-dt / 1500)); }
  E.render(n, dt); if (at) tip();
}
data(true); size(); touch(false); pc.widget('state').then(options); document.fonts.ready.then(() => { requestAnimationFrame(loop); document.body.classList.add('on'); });
