/* même globe que l'app du téléphone : mêmes couleurs, même ombrage, mêmes tracés */
const COL = { sea: '#0D0D0D', sea2: '#1C1C1C', land: '#3A3A3A', line: 'rgba(0,0,0,.8)', grat: 'rgba(255,255,255,.035)', acc: '#2EBD59', light: '#D9D9D9' };
const cullOf = g => { const c = d3.geoCentroid(g); let r = 0; const walk = co => { if (typeof co[0] === 'number') r = Math.max(r, d3.geoDistance(c, co)); else co.forEach(walk); }; walk(g.coordinates);
  const rings = (g.type === 'Polygon' ? g.coordinates : [g.coordinates]).map(q => { const a = new Float32Array(q.length * 3); q.forEach(([lon, lat], i) => { const l = lon * Math.PI / 180, p = lat * Math.PI / 180; a[i * 3] = Math.cos(p) * Math.cos(l); a[i * 3 + 1] = Math.cos(p) * Math.sin(l); a[i * 3 + 2] = Math.sin(p); }); return a; });
  return { g, c, r, rings, v: [Math.cos(c[1] * Math.PI / 180) * Math.cos(c[0] * Math.PI / 180), Math.cos(c[1] * Math.PI / 180) * Math.sin(c[0] * Math.PI / 180), Math.sin(c[1] * Math.PI / 180)], line: g.type === 'LineString' }; };
const inBox = (p, b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];

/* même découpage que le téléphone : les îles et territoires ont leur propre code */
function build(topo) {
  const by = new Map(), all = [], subs = window.NOMAD_SUBS, num = new Map(window.NOMAD_COUNTRIES.map(c => [c.n, c.c])), subId = new Map(subs.filter(s => s.id).map(s => [s.id, s.c]));
  topojson.feature(topo, topo.objects.countries).features.forEach(f => {
    const k = subId.get(f.id) || num.get(f.id === '376' ? '275' : f.id), multi = f.geometry.type === 'MultiPolygon', boxed = subs.filter(s => s.p === k && s.b);
    (multi ? f.geometry.coordinates : [f.geometry.coordinates]).forEach(p => {
      const o = cullOf({ type: 'Polygon', coordinates: p }); all.push(o); if (!k) return;
      const s = multi && boxed.find(s => s.b.some(b => inBox(o.c, b))); o.k = s ? s.c : k;
      by.has(o.k) ? by.get(o.k).push(o) : by.set(o.k, [o]);
    });
  });
  const ip = (a, b) => (a.id === '376' && b.id === '275') || (a.id === '275' && b.id === '376'), lines = [];
  topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b && !ip(a, b)).coordinates.forEach(l => { for (let i = 0; i < l.length - 1; i += 60) lines.push(cullOf({ type: 'LineString', coordinates: l.slice(i, i + 61) })); });
  return { all, by, lines };
}

export function createEarth(canvas, bare) {
  const ctx = canvas.getContext('2d'), proj = d3.geoOrthographic().clipAngle(90), path = d3.geoPath(proj, ctx), grat = d3.geoGraticule().step([20, 20])();
  const LOD = [window.NOMAD_WORLD110, window.NOMAD_WORLDMID, window.NOMAD_WORLD].map(build), geo = new Map(), val = new Map(), K = Math.tan(16 * Math.PI / 180);
  LOD[2].by.forEach((l, c) => { const big = l.map(o => [d3.geoArea(o.g), o]).sort((a, b) => b[0] - a[0]); geo.set(c, { c, main: big[0][1].g, ctr: big[0][1].c, ang: Math.sqrt(big[0][0]), area: d3.sum(big, b => b[0]) }); });
  window.NOMAD_COUNTRIES.forEach(({ c }) => geo.has(c) || geo.set(c, { c, main: null, ctr: c === 'TV' ? [179.2, -8.52] : [0, 0], ang: 0, area: 0 }));
  let want = new Set(), wish = [], hov = null, sel = null, dim = 0, dpr = 1, lod = 0, X = 0, Y = 0, R = 1, flight = null, last = '';
  const m = new Float64Array(8);
  const aim = c => { const l = c.lon * Math.PI / 180, p = c.lat * Math.PI / 180; m.set([-Math.sin(l), Math.cos(l), -Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p), Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)]); };
  /* un point passé derrière l'horizon est ramené sur le bord du disque (surfaces) ou coupe le trait (frontières) */
  const trace = o => { for (const a of o.rings) { let px = 1e9, py = 1e9, on = false; for (let i = 0; i < a.length; i += 3) {
    let x = a[i] * m[0] + a[i + 1] * m[1], y = a[i] * m[2] + a[i + 1] * m[3] + a[i + 2] * m[4]; const z = a[i] * m[5] + a[i + 1] * m[6] + a[i + 2] * m[7];
    if (z < 0) { if (o.line) { on = false; continue; } const h = Math.hypot(x, y) || 1; x /= h; y /= h; }
    x = X + x * R; y = Y - y * R; if (on && Math.abs(x - px) + Math.abs(y - py) < .8 && i < a.length - 3) continue; on ? ctx.lineTo(x, y) : ctx.moveTo(x, y); on = true; px = x; py = y; } } };
  const put = (list, seen) => { ctx.beginPath(); for (const o of list) if (seen(o)) trace(o); };
  const parts = c => LOD[lod].by.get(c) || LOD[LOD.length - 1].by.get(c) || [];
  /* point à l'altitude h : masqué seulement s'il passe derrière le disque */
  const up = (ll, h) => { const a = (ll[0] - api.cam.lon) * Math.PI / 180, p = ll[1] * Math.PI / 180, q = api.cam.lat * Math.PI / 180, x = Math.cos(p) * Math.sin(a), y = Math.cos(q) * Math.sin(p) - Math.sin(q) * Math.cos(p) * Math.cos(a), z = Math.sin(q) * Math.sin(p) + Math.cos(q) * Math.cos(p) * Math.cos(a), s = R * (1 + h); return [X + x * s, Y - y * s, z > 0 || Math.hypot(x, y) * (1 + h) > 1]; };

  const api = {
    cam: { lon: 10, lat: 25, dist: 5, ox: 0, oy: 0 }, reveal: 1, geo, home: [4.35, 50.85], alpha: 1, w: 1, h: 1,
    size(w, h, d) { dpr = d; api.w = w; api.h = h; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); },
    visited(l, now) { want = new Set(l); if (now) { val.clear(); want.forEach(c => val.set(c, 1)); } },
    redraw() { last = ''; }, bounds: c => (LOD[2].by.get(c) || []).map(o => d3.geoBounds(o.g)), shape: c => (LOD[2].by.get(c) || []).filter(o => d3.geoArea(o.g) > geo.get(c).ang ** 2 * .02 && d3.geoDistance(o.c, geo.get(c).ctr) < .3 || o.g === geo.get(c).main).map(o => o.g.coordinates), color(a, w) { COL.acc = a; COL.wish = w; last = ''; }, wishes(l) { wish = l; last = ''; },
    select(c) { if (c) sel = c; api.focus = c ? 1 : 0; last = ''; }, hover(c) { hov = c; }, focus: 0,
    unproject(x, y) { return Math.hypot(x - X, y - Y) < R ? proj.invert([x, y]) : null; },
    pick(x, y) { const p = api.unproject(x, y); if (!p) return null; const o = LOD[lod].all.find(o => o.k && d3.geoDistance(o.c, p) <= o.r + .001 && d3.geoContains(o.g, p)); if (o) return o.k; let best = null, d = 14; geo.forEach(g => { if (g.ang * R > 14 || d3.geoDistance(g.ctr, p) > .3) return; const q = proj(g.ctr), e = q ? Math.hypot(q[0] - x, q[1] - y) : 99; if (e < d) { d = e; best = g.c; } }); return best; },
    flight(a, b) { flight = a ? { a, b, f: d3.geoInterpolate(a, b), h: Math.min(.3, .03 + d3.geoDistance(a, b) * .16), t: 0 } : null; },
    render(time, dt) {
      const c = api.cam, k = 1 - Math.exp(-dt / 200), W = api.w, H = api.h; dim = Math.abs(api.focus - dim) < .004 ? api.focus : dim + (api.focus - dim) * k;
      const key = [c.lon, c.lat, c.dist, c.ox, c.oy, dim, sel, hov, api.reveal, api.alpha, W, H, dpr].join(), calm = !flight && val.size === want.size && [...want].every(q => val.get(q) === 1);
      if (calm && key === last) return;
      last = calm ? key : '';
      R = H / 2 / K / Math.sqrt(c.dist * c.dist - 1); X = W / 2 + c.ox * W; Y = H / 2 + c.oy * H;
      lod = R > 1100 ? 2 : R > 520 ? 1 : 0; const G = LOD[lod];
      proj.translate([X, Y]).scale(R).rotate([-c.lon, -c.lat, 0]).precision(.6);
      const mid = [Math.max(0, Math.min(W, X)), Math.max(0, Math.min(H, Y))], vc = [c.lon, c.lat], far = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(p => Math.hypot(p[0] - X, p[1] - Y))), va = Math.asin(Math.min(1, far / R)) + .03, seen = o => { const a = o.r + va; return a >= Math.PI || o.v[0] * m[5] + o.v[1] * m[6] + o.v[2] * m[7] > Math.cos(a); }; aim(c);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.globalAlpha = 1; if (bare) ctx.clearRect(0, 0, W, H); else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); } ctx.globalAlpha = api.alpha;
      const disc = (f, r = R) => { ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fillStyle = f; ctx.fill(); }, rad = (x, y, r0, r1, ...st) => { const g = ctx.createRadialGradient(x, y, r0, X, Y, r1); st.forEach(([o, q]) => g.addColorStop(o, q)); return g; };
      if (!bare) halo();
      disc(rad(X - R * .35, Y - R * .4, R * .1, R, [0, COL.sea2], [1, COL.sea]));
      ctx.beginPath(); path(grat); ctx.strokeStyle = COL.grat; ctx.lineWidth = .8; ctx.stroke();
      const rv = api.reveal; put(G.all, seen); ctx.fillStyle = rv < 1 ? d3.interpolateRgb(COL.light, COL.land)(Math.min(1, rv * 1.2)) : COL.land; ctx.fill();
      ctx.save(); if (rv < 1) { const p = up(api.home, 0); ctx.beginPath(); ctx.arc(p[0], p[1], rv * R * 2.1, 0, 7); ctx.clip(); }
      const wl = wish.filter(q => !want.has(q)); if (wl.length) { put(wl.flatMap(parts), seen); ctx.fillStyle = COL.wish; ctx.fill(); }
      want.forEach(q => val.has(q) || val.set(q, 0)); const full = [];
      val.forEach((v, q) => { const n = v + ((want.has(q) ? 1 : 0) - v) * k; if (n < .01 && !want.has(q)) return val.delete(q); val.set(q, n > .985 ? 1 : n); if (n > .985) full.push(...parts(q)); else { put(parts(q), seen); ctx.globalAlpha = n * api.alpha; ctx.fillStyle = COL.acc; ctx.fill(); ctx.globalAlpha = api.alpha; } });
      put(full, seen); ctx.fillStyle = COL.acc; ctx.fill();
      val.forEach((v, q) => { const g = geo.get(q); if (g && g.ang * R < 3 && d3.geoDistance(g.ctr, vc) < 1.55) { const p = proj(g.ctr); ctx.beginPath(); ctx.arc(p[0], p[1], 2.8 * v, 0, 7); ctx.fill(); } }); ctx.restore();
      if (hov && hov !== sel) { put(parts(hov), seen); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fill(); }
      put(G.lines, seen); ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.lineJoin = 'round'; ctx.stroke();
      if (dim > .01 && sel) { disc(`rgba(0,0,0,${.6 * dim})`); ctx.globalAlpha = dim * api.alpha; put(parts(sel), seen); ctx.fillStyle = want.has(sel) ? COL.acc : wish.includes(sel) ? COL.wish : '#5D5D5D'; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.stroke(); const sg = geo.get(sel); if (sg && sg.ang * R < 12) { const p = proj(sg.ctr); if (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 16, 0, 7); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke(); } } ctx.globalAlpha = api.alpha; }
      (api.pins || []).forEach(q => { if (d3.geoDistance(q.p, vc) > 1.5) return; const p = proj(q.p), a = dim; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(p[0], p[1], 5.5, 0, 7); ctx.fillStyle = api.pin || '#FFC93C'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.font = '600 16px Outfit'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(q.n, p[0] + 14, p[1]); ctx.fillStyle = '#fff'; ctx.fillText(q.n, p[0] + 14, p[1]); ctx.globalAlpha = api.alpha; });
      disc(rad(X - R * .3, Y - R * .35, R * .15, R, [0, 'rgba(255,255,255,.07)'], [.65, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.38)'])); rim();
      if (flight) fly(dt);
    }
  };
  /* lumière : elle vient d'en haut à gauche et s'éteint sans bord visible ; le léger bruit évite les paliers dans le noir */
  const soft = (x, y, r0, r1, a, pow) => { const g = ctx.createRadialGradient(x, y, r0, x, y, r1); for (let i = 0; i <= 24; i++) { const t = i / 24; g.addColorStop(t, `rgba(226,232,240,${(a * Math.pow(1 - t, pow)).toFixed(5)})`); } return g; };
  /* halo peint une fois puis étiré : le redessiner à chaque image coûterait cher */
  const glow = bare ? null : (() => { const n = 900, c = document.createElement('canvas'), x = c.getContext('2d'), r = n / 4.8, m = n / 2; c.width = c.height = n; const put = f => { x.fillStyle = f; x.fillRect(0, 0, n, n); }; put(soft(m - r * .1, m - r * .12, r * .86, r * 2.25, .2, 3.4)); put(soft(m - r * .52, m - r * .6, 0, r * 1.6, .13, 2.2)); const d = x.getImageData(0, 0, n, n), a = d.data; for (let i = 3; i < a.length; i += 4) if (a[i]) a[i] = Math.max(0, a[i] + (Math.random() - .5) * 2.4); x.putImageData(d, 0, 0); return c; })();
  function halo() { ctx.drawImage(glow, X - R * 2.4, Y - R * 2.4, R * 4.8, R * 4.8); }
  function rim() {
    ctx.save(); ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.clip();
    const g = ctx.createRadialGradient(X + R * .16, Y + R * .19, R * .9, X + R * .16, Y + R * .19, R * 1.25); for (let i = 0; i <= 16; i++) { const t = i / 16; g.addColorStop(t, `rgba(232,238,246,${(.2 * Math.pow(t, 2.4)).toFixed(5)})`); } ctx.fillStyle = g; ctx.fillRect(X - R, Y - R, R * 2, R * 2); ctx.restore();
    const e = ctx.createLinearGradient(X - R * .72, Y - R * .72, X + R * .6, Y + R * .6); [[0, .62], [.3, .26], [.62, .06], [1, 0]].forEach(([o, a]) => e.addColorStop(o, `rgba(240,244,250,${a})`)); ctx.beginPath(); ctx.arc(X, Y, R - .4, 0, 7); ctx.lineWidth = 1.3; ctx.strokeStyle = e; ctx.stroke();
  }
  const PL = [[0, 1], [.11, .8], [.13, .32], [.92, -.12], [.92, -.34], [.13, -.12], [.1, -.62], [.34, -.82], [.34, -.96], [0, -.86], [-.34, -.96], [-.34, -.82], [-.1, -.62], [-.13, -.12], [-.92, -.34], [-.92, -.12], [-.13, .32], [-.11, .8]];
  function fly(dt) {
    const f = flight, N = 120, at = t => up(f.f(t), f.h * Math.sin(Math.PI * t)); f.t = (f.t + dt / 6500) % 1.3; const t = Math.min(1, f.t), e = t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const line = (a, b) => { ctx.beginPath(); let on = false; for (let i = 0; i <= N; i++) { const p = at(a + (b - a) * i / N); if (!p[2]) { on = false; continue; } on ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); on = true; } ctx.stroke(); };
    ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 2; ctx.setLineDash([1, 8]); line(0, 1); ctx.setLineDash([]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; if (e > .002) line(0, e);
    [f.a, f.b].forEach(q => { const p = up(q, 0); if (!p[2]) return; ctx.beginPath(); ctx.arc(p[0], p[1], 6.5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.stroke(); });
    const p = at(e), a = at(Math.max(0, e - .01)), b = at(Math.min(1, e + .01)); if (!p[2]) return; ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2); const z = 21 * Math.max(.65, Math.min(1.4, api.h / 900)); ctx.scale(z, -z); ctx.beginPath(); PL.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.closePath(); ctx.lineWidth = .3; ctx.strokeStyle = '#000'; ctx.lineJoin = 'round'; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  }
  return api;
}
