(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const COUNTRIES = window.NOMAD_COUNTRIES;
  const CONT = window.NOMAD_CONTINENTS;
  const TOTAL = COUNTRIES.length;
  const byCode = new Map(COUNTRIES.map(c => [c.c, c]));
  const byNum = new Map(COUNTRIES.map(c => [c.n, c]));
  const PRESETS = ['#2EBD59', '#F6BF26', '#E8704F', '#2BA3A0', '#4C7BD9', '#8B6CD6', '#D9629A', '#D2453E'];
  const KEY = 'nomad.v1';
  const SUBS = window.NOMAD_SUBS || [];
  const SUBMAP = new Map(SUBS.map(s => [s.c, s]));
  const info = c => byCode.get(c) || SUBMAP.get(c);
  const known = c => !!info(c);
  const flagSrc = c => `flags/${(SUBMAP.has(c) ? SUBMAP.get(c).f : c).toLowerCase()}.svg`;
  const CHECK = '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>';
  const Plugins = (window.Capacitor && window.Capacitor.Plugins) || {};

  const state = (() => {
    const d = { visited: {}, color: PRESETS[0], theme: 'dark', autoRotate: true, home: null, unit: 'n', mode: 'globe', years: {}, cities: {}, cityColor: '#FFC93C', wish: {}, trips: [], showWish: true, wishColor: '#FF5A5F', drive: { on: false, auto: true, last: 0 } };
    try { const s = { ...d, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; s.years = s.years || {}; s.cities = s.cities || {}; s.wish = s.wish || {}; if (!Array.isArray(s.trips)) s.trips = []; s.drive = { on: false, auto: true, last: 0, ...(s.drive || {}) };
      ['ES-CN', 'ES-IB', 'PT-20'].forEach(k => { delete s.visited[k]; delete s.years[k]; delete s.cities[k]; });
      return s; } catch { return d; }
  })();
  let onSave = null;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} if (onSave) onSave(); };
  const isVisited = c => !!state.visited[c];
  const visitedList = () => Object.keys(state.visited).filter(c => byCode.has(c));
  const visitedCount = () => visitedList().length;
  const subsOn = () => SUBS.filter(sb => GEO.has(sb.c));
  const isleCount = () => subsOn().filter(sb => isVisited(sb.c)).length;
  let photoCounts = {};

  const ALIASES = { PS: 'israel' };
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const esc = t => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const searchKey = c => norm(c.name + ' ' + (ALIASES[c.c] || ''));

  /* ---------- Géographie ---------- */
  function buildGeo(topo) {
    const obj = topo.objects.countries;
    const codeOf = id => { const c = byNum.get(id === '376' ? '275' : id); return c ? c.c : null; };
    const byC = new Map();
    const add = f => { if (!byC.has(f.code)) byC.set(f.code, []); byC.get(f.code).push(f); };
    const subById = new Map(SUBS.filter(s => s.id).map(s => [s.id, s.c]));
    const inBox = (pt, boxes) => boxes.some(b => pt[0] >= b[0] && pt[0] <= b[2] && pt[1] >= b[1] && pt[1] <= b[3]);
    topojson.feature(topo, obj).features.forEach(f => {
      f.code = subById.get(f.id) || codeOf(f.id);
      if (!f.code) return;
      const boxed = SUBS.filter(s => s.p === f.code && s.b);
      if (!boxed.length || f.geometry.type !== 'MultiPolygon') return add(f);
      const groups = new Map();
      f.geometry.coordinates.forEach(poly => {
        const ctr = d3.geoCentroid({ type: 'Polygon', coordinates: poly });
        const sub = boxed.find(s => inBox(ctr, s.b));
        const k = sub ? sub.c : f.code;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(poly);
      });
      groups.forEach((polys, k) => add({ type: 'Feature', id: f.id, code: k, properties: {}, geometry: { type: 'MultiPolygon', coordinates: polys } }));
    });
    const ip = (a, b) => (a.id === '376' && b.id === '275') || (a.id === '275' && b.id === '376');
    const land = topojson.feature(topo, topo.objects.land);
    const borders = topojson.mesh(topo, obj, (a, b) => a !== b && !ip(a, b));
    // découpage en morceaux avec centre/rayon pour ne dessiner que la face visible du globe
    const cull = g => {
      const c = d3.geoCentroid(g); let r = 0;
      const walk = co => { if (typeof co[0] === 'number') r = Math.max(r, d3.geoDistance(c, co)); else co.forEach(walk); };
      walk(g.coordinates);
      return { c, r };
    };
    const landParts = [];
    (land.features || [land]).forEach(f => {
      const g = f.geometry;
      (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]).forEach(poly => {
        const pg = { type: 'Polygon', coordinates: poly };
        landParts.push({ g: pg, ...cull(pg) });
      });
    });
    const borderParts = [];
    borders.coordinates.forEach(line => {
      for (let i = 0; i < line.length - 1; i += 48) {
        const g = { type: 'LineString', coordinates: line.slice(i, i + 49) };
        borderParts.push({ g, ...cull(g) });
      }
    });
    byC.forEach(list => list.forEach(f => { f._ci = cull(f.geometry); }));
    return { byC, land, borders, landParts, borderParts };
  }
  const HI = buildGeo(window.NOMAD_WORLD);
  // découpage des grands polygones en tuiles de 8° : au zoom fort on ne dessine que ce qui est à l'écran
  const TILE = 8;
  const capOf = g => {
    const c = d3.geoCentroid(g); let r = 0;
    const walk = co => { if (typeof co[0] === 'number') r = Math.max(r, d3.geoDistance(c, co)); else co.forEach(walk); };
    walk(g.coordinates);
    return { c, r };
  };
  function clipRect(poly, x0, y0, x1, y1) {
    const rings = []; let ring = null;
    const sink = {
      point(x, y) { ring.push([x, -y]); }, lineStart() { ring = []; }, lineEnd() { if (ring.length > 3) rings.push(ring); },
      polygonStart() {}, polygonEnd() {}, sphere() {},
    };
    d3.geoStream({ type: 'Polygon', coordinates: poly }, d3.geoIdentity().reflectY(true).clipExtent([[x0, -y1], [x1, -y0]]).stream(sink));
    rings.forEach(r => { const a = r[0], b = r[r.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) r.push(a.slice()); });
    const outer = [], holes = [];
    rings.forEach(r => (d3.geoArea({ type: 'Polygon', coordinates: [r] }) > 2 * Math.PI ? holes : outer).push(r));
    return outer.map(o => {
      const pg = { type: 'Polygon', coordinates: [o] };
      holes.filter(h => d3.geoContains(pg, h[0])).forEach(h => pg.coordinates.push(h));
      return pg;
    });
  }
  function tiled(geom) {
    const out = [];
    (geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates]).forEach(poly => {
      let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
      poly[0].forEach(([x, y]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
      if (x1 - x0 > 180) {
        // polygone à cheval sur l'antiméridien : longitudes ramenées dans une plage continue
        const pg = { type: 'Polygon', coordinates: poly };
        if (d3.geoContains(pg, [0, 90]) || d3.geoContains(pg, [0, -90])) { out.push({ g: pg, ...capOf(pg) }); return; }
        const bins = new Uint8Array(360); poly[0].forEach(([x]) => { bins[Math.min(359, Math.floor(x + 180))] = 1; });
        let best = 0, cut = 0;
        for (let i = 0, run = 0; i < 720; i++) { if (bins[i % 360]) run = 0; else if (++run > best) { best = run; cut = (i - run / 2) % 360 - 180; } }
        poly = poly.map(r => r.map(([x, y]) => [x < cut ? x + 360 : x, y]));
        x0 = 360; x1 = 0; poly[0].forEach(([x]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; });
      }
      if (x1 - x0 <= TILE * 1.5 && y1 - y0 <= TILE * 1.5) { const g = { type: 'Polygon', coordinates: poly }; out.push({ g, ...capOf(g) }); return; }
      // cases découpées à la demande : seules celles visibles à l'écran sont calculées
      for (let gx = Math.floor(x0 / TILE) * TILE; gx < x1; gx += TILE)
        for (let gy = Math.floor(y0 / TILE) * TILE; gy < y1; gy += TILE) {
          const ya = Math.max(-90, gy), yb = Math.min(90, gy + TILE), c = [gx + TILE / 2, (ya + yb) / 2];
          const r = Math.max(...[[gx, ya], [gx + TILE, ya], [gx, yb], [gx + TILE, yb], [gx + TILE / 2, ya], [gx + TILE / 2, yb]].map(q => d3.geoDistance(c, q))) + 0.002;
          let gm = null;
          out.push({ c, r, get g() { return gm || (gm = { type: 'MultiPolygon', coordinates: clipRect(poly, gx, gy, gx + TILE, gy + TILE).map(q => q.coordinates) }); } });
        }
    });
    return out;
  }
  const landTiles = G => G._lt || (G._lt = G.landParts.flatMap(p => (p.r > 0.15 ? tiled(p.g) : [p])));
  const countryTiles = (G, code) => {
    const m = G._ct || (G._ct = new Map());
    if (!m.has(code)) m.set(code, (G.byC.get(code) || []).flatMap(f => (f._ci.r > 0.15 ? tiled(f.geometry) : [{ g: f, ...f._ci }])));
    return m.get(code);
  };
  const LO = buildGeo(window.NOMAD_WORLD110);
  const MID = window.NOMAD_WORLDMID ? buildGeo(window.NOMAD_WORLDMID) : HI;
  const largestCenter = feats => {
    let best = null, area = -1;
    feats.forEach(f => {
      const g = f.geometry;
      const polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
      polys.forEach(c => {
        const p = { type: 'Polygon', coordinates: c };
        const a = d3.geoArea(p);
        if (a > area) { area = a; best = p; }
      });
    });
    return best ? d3.geoCentroid(best) : null;
  };
  const GEO = new Map();
  [...COUNTRIES, ...SUBS].forEach(c => {
    const feats = HI.byC.get(c.c) || [];
    if (!feats.length && SUBMAP.has(c.c)) return;
    const area = feats.reduce((s, f) => s + d3.geoArea(f), 0);
    GEO.set(c.c, { feats, area, center: largestCenter(feats) || (c.c === 'TV' ? [179.2, -8.52] : [0, 0]), small: !feats.length || area < 2.2e-4 });
  });
  const SMALL = [...GEO.keys()].filter(c => GEO.get(c).small);
  const visitedGeo = () => Object.keys(state.visited).filter(c => GEO.has(c));
  const wishGeo = () => (state.showWish ? Object.keys(state.wish).filter(c => GEO.has(c) && !state.visited[c]) : []);
  const isWish = c => !!state.wish[c];
  const hitCountry = ll => {
    for (const [code, g] of GEO) if (g.feats.some(f => d3.geoContains(f, ll))) return code;
    return null;
  };

  /* ---------- Thème ---------- */
  const colors = {};
  const media = matchMedia('(prefers-color-scheme: dark)');
  const inkFor = hex => {
    const n = parseInt(hex.slice(1), 16);
    const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return l > 0.62 ? '#15142A' : '#FFFFFF';
  };
  function applyTheme() {
    const mode = state.theme === 'auto' ? (media.matches ? 'dark' : 'light') : state.theme;
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.style.setProperty('--accent', state.color);
    root.style.setProperty('--accent-ink', inkFor(state.color));
    const cs = getComputedStyle(root);
    ['ocean', 'ocean-2', 'land', 'border', 'graticule', 'accent', 'brand', 'bg'].forEach(k => { colors[k] = cs.getPropertyValue('--' + k).trim(); });
    colors.city = state.cityColor;
    colors.wish = state.wishColor;
    root.style.setProperty('--wish', state.wishColor);
    root.style.setProperty('--city', state.cityColor);
    try { Plugins.StatusBar && Plugins.StatusBar.setStyle({ style: mode === 'dark' ? 'DARK' : 'LIGHT' }); } catch {}
    globe.dirty = true;
    plan.redraw();
    ppGlobe.dirty = true;
  }
  media.addEventListener('change', () => state.theme === 'auto' && applyTheme());

  /* ---------- UI commune ---------- */
  function renderCounters() {
    const n = visitedCount();
    $$('[data-n]').forEach(el => { el.textContent = n; });
    $$('[data-total]').forEach(el => { el.textContent = TOTAL; });
    $$('[data-in]').forEach(el => { el.textContent = isleCount(); });
    $$('[data-it]').forEach(el => { el.textContent = subsOn().length; });
    $$('[data-counter-text]').forEach(el => { el.textContent = `${n} pays visité${n > 1 ? 's' : ''} sur ${TOTAL}`; });
    renderPassport();
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  let confirmResolve = null;
  let lastTap = null;
  document.addEventListener('pointerdown', e => { lastTap = [e.clientX, e.clientY, performance.now()]; }, true);
  function ask(text, yes = 'Confirmer', info = false) {
    $('#confirm-text').textContent = text;
    const box = $('.confirm-box'), r = box.getBoundingClientRect();
    box.style.transformOrigin = lastTap && performance.now() - lastTap[2] < 1500
      ? `${Math.round(lastTap[0] - r.left)}px ${Math.round(lastTap[1] - r.top)}px` : '50% 50%';
    $('#confirm-yes').textContent = yes;
    $('#confirm-no').hidden = info;
    $('#confirm-yes').classList.toggle('danger', !info);
    $('#confirm').classList.add('show');
    return new Promise(r => { confirmResolve = r; });
  }
  const closeConfirm = v => { $('#confirm').classList.remove('show'); confirmResolve && confirmResolve(v); confirmResolve = null; };
  $('#confirm-yes').onclick = () => closeConfirm(true);
  $('#confirm-no').onclick = () => closeConfirm(false);
  $('#confirm').onclick = e => e.target.id === 'confirm' && closeConfirm(false);
  function holdToConfirm(btn, ms, fn) {
    let t = 0;
    const stop = () => { clearTimeout(t); btn.classList.remove('holding'); };
    btn.addEventListener('pointerdown', () => {
      btn.style.setProperty('--hold', ms + 'ms'); btn.classList.add('holding');
      if (navigator.vibrate) navigator.vibrate(8);
      t = setTimeout(() => { btn.classList.remove('holding'); btn.classList.add('held'); if (navigator.vibrate) navigator.vibrate([12, 40, 24]); fn(); setTimeout(() => btn.classList.remove('held'), 900); }, ms);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => btn.addEventListener(ev, stop));
    btn.addEventListener('contextmenu', e => e.preventDefault());
  }
  // 5. chargement qui passe le relais : les images apparaissent en douceur une fois chargées
  document.addEventListener('load', e => { const t = e.target; if (t.tagName === 'IMG') t.classList.add('ld'); }, true);

  function setVisited(code, on, year) {
    const c = info(code);
    if (on) { state.visited[code] = Date.now(); if (year) state.years[code] = year; delete state.wish[code]; }
    else { delete state.visited[code]; delete state.years[code]; }
    save();
    renderCounters();
    updateVisitedUI(code);
    if (on) toast(SUBMAP.has(code) ? `${c.name} débloqué · ${isleCount()}/${subsOn().length} îles et régions` : `${c.name} débloqué · ${visitedCount()}/${TOTAL}`);
  }

  function updateVisitedUI(code) {
    const on = isVisited(code);
    $$(`[data-c="${code}"]`).forEach(el => el.classList.toggle('visited', on));
    $$(`.check[data-toggle="${code}"]`).forEach(el => el.classList.toggle('on', on));
    globe.dirty = true;
    plan.redraw();
    if (sheet.code === code) renderSheetHead();
    applyListFilter();
    cards.render();
  }

  /* ---------- Navigation ---------- */
  let current = 'map';
  function show(view) {
    if (view === current) return;
    current = view;
    $$('.view').forEach(v => v.classList.toggle('active', v.dataset.view === view));
    const i0 = +$('#tabbar').style.getPropertyValue('--i') || 0;
    $$('.tab').forEach((t, i) => { t.classList.toggle('active', t.dataset.tab === view); if (t.dataset.tab === view) $('#tabbar').style.setProperty('--i', i); });
    squash($('#tabbar'), +$('#tabbar').style.getPropertyValue('--i') > i0);
    cards.toggle(view === 'flags');
    if (view === 'trips') trips.render();
    if (view === 'passport') { renderPassport(); ppGlobe.start(); }
    syncMode();
  }
  function syncMode() {
    const onMap = current === 'map';
    $('#globe').hidden = state.mode !== 'globe';
    $('#plan').hidden = state.mode !== 'plan';
    $$('#mode button').forEach(b => b.classList.toggle('active', b.dataset.mode === state.mode));
    globe.active = onMap && state.mode === 'globe';
    if (globe.active) { globe.resize(); globe.start(); }
    if (onMap && state.mode === 'plan') plan.init();
  }
  $$('.tab').forEach(t => t.addEventListener('click', () => show(t.dataset.tab)));
  const segSync = seg => { const bs = [...seg.querySelectorAll('button')], i = bs.findIndex(b => b.classList.contains('active')); seg.style.setProperty('--n', bs.length); seg.style.setProperty('--i', Math.max(0, i)); seg.classList.toggle('has-on', i >= 0); };
  // la pastille s'étire vers l'endroit d'où elle vient, jamais hors de son encadré
  const squash = (el, right) => { el.style.setProperty('--ox', right ? '100%' : '0%'); el.classList.toggle('mv', false); void el.offsetWidth; el.classList.add('mv'); clearTimeout(el._mv); el._mv = setTimeout(() => el.classList.toggle('mv', false), 500); };
  $$('.seg').forEach(seg => {
    segSync(seg);
    new MutationObserver(() => { const old = seg.style.getPropertyValue('--i'); segSync(seg); const now = seg.style.getPropertyValue('--i'); if (now !== old) squash(seg, +now > +old); })
      .observe(seg, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  // filtres : pastille qui glisse d'un filtre à l'autre et s'étire en chemin
  $$('.filters').forEach(row => {
    const ind = document.createElement('i'); ind.className = 'pill-ind'; row.prepend(ind); row.classList.add('has-ind');
    let last = null;
    const sync = () => {
      const a = row.querySelector('.pill.active'); if (!a || !a.offsetWidth) return;
      ind.style.width = a.offsetWidth + 'px'; ind.style.top = a.offsetTop + 'px'; ind.style.height = a.offsetHeight + 'px'; ind.style.translate = a.offsetLeft + 'px';
      if (last && last !== a) squash(row, a.offsetLeft > last.offsetLeft);
      last = a;
    };
    new MutationObserver(sync).observe(row, { subtree: true, attributes: true, attributeFilter: ['class'] });
    new ResizeObserver(sync).observe(row);
    requestAnimationFrame(sync);
  });
  $$('[data-goto]').forEach(b => b.addEventListener('click', () => show(b.dataset.goto)));
  $('#mode').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]');
    if (!b || b.dataset.mode === state.mode) return;
    state.mode = b.dataset.mode; save(); syncMode();
  });
  $('#recenter').onclick = () => (state.mode === 'globe' ? globe.reset() : plan.reset());

  /* ---------- Villes : dessin ---------- */
  let activeCity = -1;
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  // focus : code du pays sélectionné (mode pays) ou null (vue monde)
  function drawCities(ctx, project, r, labelsAll, focus, k = 1) {
    const codes = focus ? (state.cities[focus] ? [focus] : []) : Object.keys(state.cities);
    if (!codes.length) return;
    const pts = [];
    codes.forEach(code => (state.cities[code] || []).forEach((city, i) => {
      const pt = project(city.c);
      if (pt) pts.push({ pt, n: city.n, active: !!focus && i === activeCity });
    }));
    ctx.save();
    if (!focus) {
      pts.forEach(({ pt }) => {
        ctx.beginPath(); ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
        ctx.fillStyle = colors.city; ctx.fill();
        ctx.lineWidth = 1 / k; ctx.strokeStyle = '#000'; ctx.stroke();
      });
      if (!labelsAll) { ctx.restore(); return; }
    } else {
      pts.forEach(({ pt, active }) => {
        const rr = (active ? 5.5 : 4) / k;
        const halo = ctx.createRadialGradient(pt[0], pt[1], 0, pt[0], pt[1], rr * 3.4);
        halo.addColorStop(0, colors.city + (active ? 'AA' : '66'));
        halo.addColorStop(1, colors.city + '00');
        ctx.fillStyle = halo;
        ctx.beginPath(); ctx.arc(pt[0], pt[1], rr * 3.4, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(pt[0], pt[1], rr, 0, Math.PI * 2);
        ctx.fillStyle = colors.city; ctx.fill();
        ctx.lineWidth = 1.6 / k; ctx.strokeStyle = '#fff'; ctx.stroke();
      });
    }
    const fs = 10.5 / k, px = 6 / k, py = 4 / k, gap = 9 / k;
    ctx.font = `600 ${fs}px Outfit, system-ui, sans-serif`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const boxes = [];
    const hit = b => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    // étiquette au-dessus, sinon dessous, à droite ou à gauche du point
    pts.sort((a, b) => b.active - a.active).forEach(({ pt, n, active }) => {
      const w = ctx.measureText(n).width + px * 2, h = fs + py * 2, g2 = 7 / k;
      const opts = [
        ['up', pt[0] - w / 2, pt[1] - gap - h], ['down', pt[0] - w / 2, pt[1] + gap],
        ['right', pt[0] + g2 + 4 / k, pt[1] - h / 2], ['left', pt[0] - g2 - 4 / k - w, pt[1] - h / 2],
      ];
      let o = opts.find(([, x, y]) => !hit([x, y, x + w, y + h]));
      if (!o) { if (!labelsAll && !focus) return; o = opts[0]; }
      const [side, x, y] = o;
      boxes.push([x, y, x + w, y + h]);
      ctx.fillStyle = active ? colors.city : 'rgba(18, 18, 18, .9)';
      roundRect(ctx, x, y, w, h, h / 2); ctx.fill();
      ctx.beginPath();
      if (side === 'up') { ctx.moveTo(pt[0] - 4 / k, y + h); ctx.lineTo(pt[0] + 4 / k, y + h); ctx.lineTo(pt[0], y + h + 4 / k); }
      else if (side === 'down') { ctx.moveTo(pt[0] - 4 / k, y); ctx.lineTo(pt[0] + 4 / k, y); ctx.lineTo(pt[0], y - 4 / k); }
      else if (side === 'right') { ctx.moveTo(x, pt[1] - 4 / k); ctx.lineTo(x, pt[1] + 4 / k); ctx.lineTo(x - 4 / k, pt[1]); }
      else { ctx.moveTo(x + w, pt[1] - 4 / k); ctx.lineTo(x + w, pt[1] + 4 / k); ctx.lineTo(x + w + 4 / k, pt[1]); }
      ctx.closePath(); ctx.fill();
      if (!active) { ctx.lineWidth = 1 / k; ctx.strokeStyle = 'rgba(255,255,255,.12)'; roundRect(ctx, x, y, w, h, h / 2); ctx.stroke(); }
      ctx.fillStyle = active ? '#111' : '#fff';
      ctx.fillText(n, x + w / 2, y + h / 2 + 0.5 / k);
    });
    ctx.restore();
  }
  const focusFill = code => (isVisited(code) ? colors.accent : state.showWish && isWish(code) ? colors.wish : d3.interpolateRgb(colors.land, '#ffffff')(0.18));

  /* ---------- Globe ---------- */
  const globe = (() => {
    const canvas = $('#globe');
    const ctx = canvas.getContext('2d');
    const proj = d3.geoOrthographic().clipAngle(90);
    const path = d3.geoPath(proj, ctx);
    const grat = d3.geoGraticule().step([20, 20])();
    const g = { dirty: true, active: true, running: false, selected: null, dim: 0 };
    let W = 0, H = 0, dpr = 1, base = 1, zoom = 1;
    const rot = [-8, -38, 0];
    let vel = [0, 0], lastInteract = 0, anim = null, hiPending = false, offY = 0, lod = 0, reveal = null;

    g.resize = () => {
      const w = canvas.offsetWidth, h = canvas.offsetHeight, d = Math.min(window.devicePixelRatio || 1, 2);
      if (!w) return;
      // réallouer le canvas l'efface : seulement si la taille a vraiment changé
      if (w !== W || h !== H || d !== dpr) { dpr = d; W = w; H = h; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      base = Math.min(W, H - 200) / 2 * 0.78;
      g.dirty = true;
    };
    const cy = () => H / 2 + 6 + offY;
    const radius = () => base * zoom;
    const clampLat = v => Math.max(-85, Math.min(85, v));

    function draw(fast) {
      // même niveau de détail à l'arrêt et en mouvement (pas de changement brusque) : choisi selon le zoom
      // 3 niveaux de détail selon le zoom, avec marge pour éviter les sauts en zoomant/dézoomant
      const up = [3.6, 8], down = [3.1, 7];
      if (lod < 2 && zoom > up[lod]) lod++;
      if (lod > 0 && zoom < down[lod - 1]) lod--;
      const G = [LO, MID, HI][lod];
      const R = radius(), X = W / 2, Y = cy();
      proj.translate([X, Y]).scale(R).rotate(rot).precision(0.7);
      const vc = proj.invert([X, Y]);
      const va = Math.asin(Math.min(1, Math.hypot(W, H) / 2 / R)) + 0.03;
      const seen = o => d3.geoDistance(o.c, vc) - o.r < va;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const halo = ctx.createRadialGradient(X, Y, R * 0.95, X, Y, R * 1.25);
      halo.addColorStop(0, 'rgba(255, 255, 255, .10)');
      halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(X, Y, R * 1.25, 0, Math.PI * 2); ctx.fill();

      const sea = ctx.createRadialGradient(X - R * 0.35, Y - R * 0.4, R * 0.1, X, Y, R);
      sea.addColorStop(0, colors['ocean-2']);
      sea.addColorStop(1, colors.ocean);
      ctx.fillStyle = sea;
      ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fill();

      ctx.beginPath(); path(grat); ctx.strokeStyle = colors.graticule; ctx.lineWidth = 0.7; ctx.stroke();

      // transition depuis l'animation de lancement : terres claires qui s'assombrissent, encre verte qui se répand depuis le pays d'origine
      const rk = reveal ? Math.max(0, Math.min(1, (performance.now() - reveal.t0) / reveal.dur)) : 1;
      const sg = (a, b) => Math.max(0, Math.min(1, (rk - a) / (b - a)));
      ctx.beginPath(); (lod ? landTiles(G) : G.landParts).forEach(o => seen(o) && path(o.g));
      ctx.fillStyle = rk < 1 ? d3.interpolateRgb(reveal.land, colors.land)(d3.easeCubicInOut(sg(0.2, 0.9))) : colors.land; ctx.fill();
      const wl = wishGeo();
      if (wl.length) {
        ctx.beginPath();
        wl.forEach(code => (lod ? countryTiles(G, code).map(o => [o, o.g]) : (G.byC.get(code) || []).map(f => [f._ci, f])).forEach(([o, g]) => seen(o) && path(g)));
        ctx.globalAlpha = d3.easeCubicOut(sg(0.55, 1));
        ctx.fillStyle = colors.wish; ctx.fill();
        ctx.globalAlpha = 1;
      }
      let ink = null;
      if (rk < 1) {
        const hp = proj(GEO.get(reveal.code).center) || [X, Y];
        ink = [hp[0], hp[1], d3.easeCubicInOut(sg(0.05, 0.95)) * Math.hypot(W, H) * 1.1];
        ctx.save(); ctx.beginPath(); ctx.arc(ink[0], ink[1], Math.max(0.1, ink[2]), 0, Math.PI * 2); ctx.clip();
      }
      ctx.beginPath();
      visitedGeo().forEach(code => (lod ? countryTiles(G, code).map(o => [o, o.g]) : (G.byC.get(code) || []).map(f => [f._ci, f])).forEach(([o, g]) => seen(o) && path(g)));
      ctx.fillStyle = colors.accent; ctx.fill();
      if (ink) {
        ctx.restore();
        if (rk < 0.95) {
          ctx.save(); ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.clip();
          ctx.globalAlpha = 0.5 * (1 - sg(0.6, 0.95));
          ctx.beginPath(); ctx.arc(ink[0], ink[1], Math.max(0.1, ink[2]), 0, Math.PI * 2);
          ctx.strokeStyle = colors.accent; ctx.lineWidth = 3; ctx.stroke();
          ctx.restore(); ctx.globalAlpha = 1;
        }
      }
      ctx.beginPath(); G.borderParts.forEach(o => seen(o) && path(o.g)); ctx.strokeStyle = colors.border; ctx.lineWidth = 0.9; ctx.lineJoin = 'round'; ctx.stroke();

      const c = proj.invert([X, Y]);
      SMALL.forEach(code => {
        const ctr = GEO.get(code).center;
        if (d3.geoDistance(ctr, c) > Math.PI / 2 - 0.02) return;
        // point seulement pour un lieu visité trop petit pour être vu à ce zoom
        if (!isVisited(code) || Math.sqrt(GEO.get(code).area) * R > 2.5) return;
        const [x, y] = proj(ctr);
        ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = colors.accent; ctx.fill();
      });

      if (g.selected) {
        const geo = GEO.get(g.selected);
        ctx.lineWidth = 2.2; ctx.strokeStyle = colors.brand;
        if (geo.small) {
          if (d3.geoDistance(geo.center, c) < Math.PI / 2) {
            const [x, y] = proj(geo.center);
            ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
          }
        } else { ctx.beginPath(); (G.byC.get(g.selected) || geo.feats).forEach(f => path(f)); ctx.stroke(); }
      }

      if (g.dim > 0.01 && g.selected && GEO.has(g.selected)) {
        ctx.fillStyle = `rgba(0, 0, 0, ${0.6 * g.dim})`;
        ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fill();
        const fs = G.byC.get(g.selected) || GEO.get(g.selected).feats;
        ctx.globalAlpha = g.dim;
        ctx.beginPath(); fs.forEach(f => path(f)); ctx.fillStyle = focusFill(g.selected); ctx.fill();
        ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.stroke();
        ctx.globalAlpha = 1;
      }
      const vis = ll => (d3.geoDistance(ll, c) < Math.PI / 2 - 0.01 ? proj(ll) : null);
      if (g.dim > 0.5 && g.selected) drawCities(ctx, vis, 0, true, g.selected);

      const shade = ctx.createRadialGradient(X - R * 0.3, Y - R * 0.35, R * 0.15, X, Y, R);
      shade.addColorStop(0, 'rgba(255, 255, 255, .07)');
      shade.addColorStop(0.65, 'rgba(0, 0, 0, 0)');
      shade.addColorStop(1, 'rgba(0, 0, 0, .38)');
      ctx.fillStyle = shade;
      ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255, 255, 255, .14)'; ctx.stroke();
    }

    let prev = 0, fade = null, quiet = 0;
    const bufs = [];
    const buf = i => {
      const b = bufs[i] || (bufs[i] = document.createElement('canvas'));
      if (b.width !== canvas.width || b.height !== canvas.height) { b.width = canvas.width; b.height = canvas.height; }
      else b.getContext('2d').clearRect(0, 0, b.width, b.height);
      return b;
    };
    function frame(t) {
      if (!g.active || document.hidden) { g.running = false; return; }
      // au repos : 30 images/s suffisent pour la rotation lente, et rien ne tourne pendant le changement de menu
      if (!g.dirty && !reveal && !anim && !pointers.size && Math.abs(vel[0]) < 0.004 && Math.abs(vel[1]) < 0.004
        && g.dim === (g.selected && sheet.open ? 1 : 0) && (t < quiet || t - prev < 31)) { requestAnimationFrame(frame); return; }
      const dt = prev ? Math.min(t - prev, 50) : 16;
      prev = t;
      let motion = false;
      if (reveal) { g.dirty = motion = true; if (performance.now() - reveal.t0 > reveal.dur) reveal = null; }
      if (anim) {
        const k = Math.min(1, (performance.now() - anim.t0) / anim.dur);
        const e = (anim.ease || d3.easeCubicInOut)(k);
        const r = anim.interp(e);
        rot[0] = r[0]; rot[1] = r[1];
        zoom = anim.z0 + (anim.z1 - anim.z0) * e;
        g.dirty = motion = true;
        if (anim.oy1 !== undefined) offY = anim.oy0 + (anim.oy1 - anim.oy0) * e;
        if (k >= 1) { const done = anim.done; anim = null; done && done(); }
      } else if (pointers.size) {
        motion = true;
      } else if (Math.abs(vel[0]) > 0.004 || Math.abs(vel[1]) > 0.004) {
        rot[0] += vel[0] * dt; rot[1] = clampLat(rot[1] + vel[1] * dt);
        const f = Math.pow(0.93, dt / 16);
        vel = [vel[0] * f, vel[1] * f];
        g.dirty = motion = true;
      } else if (state.autoRotate && !sheet.open && performance.now() - lastInteract > 2500) {
        rot[0] += 0.006 * dt;
        g.dirty = motion = true;
      }
      const dimT = g.selected && sheet.open ? 1 : 0;
      if (Math.abs(g.dim - dimT) > 0.01) { g.dim += (dimT - g.dim) * Math.min(1, dt / 140); g.dirty = true; motion = true; }
      else g.dim = dimT;
      if (motion) {
        fade = null;
        if (g.dirty) { draw(true); hiPending = true; }
      } else if (hiPending && !g.dirty) {
        // même rendu en mouvement et à l'arrêt : rien à redessiner (l'ancien fondu superposait le halo et faisait un flash)
        hiPending = false;
      } else if (g.dirty || hiPending) {
        fade = null;
        draw(false); hiPending = false;
      } else if (fade) {
        const k = Math.min(1, (t - fade.t0) / 260);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(fade.hi, 0, 0);
        if (k < 1) { ctx.globalAlpha = 1 - d3.easeCubicOut(k); ctx.drawImage(fade.lo, 0, 0); ctx.globalAlpha = 1; }
        else fade = null;
      }
      g.dirty = false;
      requestAnimationFrame(frame);
    }
    g.start = () => {
      if (g.running) return;
      g.running = true; prev = 0; quiet = performance.now() + 350;
      requestAnimationFrame(frame);
    };
    const wake = () => { if (document.hidden) return; g.dirty = true; if (g.active) g.start(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', wake);
    canvas.addEventListener('contextrestored', wake);

    const pointers = new Map();
    let gesture = null;
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      anim = null; vel = [0, 0]; lastInteract = performance.now();
      if (pointers.size === 1) gesture = { tap: true, x0: e.clientX, y0: e.clientY, t0: performance.now(), lt: performance.now() };
      else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        gesture = { tap: false, d0: Math.hypot(a.x - b.x, a.y - b.y), z0: zoom };
      }
    });
    canvas.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (!p || !gesture) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      lastInteract = performance.now();
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        if (gesture.d0) zoom = Math.max(0.75, Math.min(40, gesture.z0 * Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0));
        g.dirty = true;
        return;
      }
      if (Math.hypot(e.clientX - gesture.x0, e.clientY - gesture.y0) > 8) gesture.tap = false;
      const k = 180 / (Math.PI * radius());
      rot[0] += dx * k; rot[1] = clampLat(rot[1] - dy * k);
      const now = performance.now(), dt = Math.max(1, now - gesture.lt);
      gesture.lt = now;
      vel = [vel[0] * 0.5 + (dx * k / dt) * 0.5, vel[1] * 0.5 + (-dy * k / dt) * 0.5];
      g.dirty = true;
    });
    const end = e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      lastInteract = performance.now();
      if (gesture && gesture.tap && e.type === 'pointerup' && performance.now() - gesture.t0 < 500) {
        vel = [0, 0];
        const r = canvas.getBoundingClientRect();
        pick(e.clientX - r.left, e.clientY - r.top);
      }
      if (performance.now() - (gesture && gesture.lt || 0) > 80) vel = [0, 0];
      if (pointers.size === 1) {
        const [p] = [...pointers.values()];
        gesture = { tap: false, x0: p.x, y0: p.y, t0: 0, lt: performance.now() };
      } else if (!pointers.size) gesture = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      zoom = Math.max(0.75, Math.min(40, zoom * Math.exp(-e.deltaY * 0.0015)));
      lastInteract = performance.now();
      g.dirty = true;
    }, { passive: false });

    function pick(x, y) {
      const X = W / 2, Y = cy();
      if (Math.hypot(x - X, y - Y) > radius()) { if (sheet.open) closeSheet(true); return; }
      proj.translate([X, Y]).scale(radius()).rotate(rot);
      if (placing) return placeAt(proj.invert([x, y]));
      const c = proj.invert([X, Y]);
      let best = null, bd = 18;
      SMALL.forEach(code => {
        const ctr = GEO.get(code).center;
        if (d3.geoDistance(ctr, c) > Math.PI / 2) return;
        const [px, py] = proj(ctr);
        const d = Math.hypot(px - x, py - y);
        if (d < bd) { bd = d; best = code; }
      });
      const hit = hitCountry(proj.invert([x, y]));
      if (hit && !(best && bd < 9)) best = hit;
      if (best) {
        if (navigator.vibrate) navigator.vibrate(8);
        openSheet(best);
      } else if (sheet.open) closeSheet(true);
    }

    const fitZoom = (code, w, h, target) => {
      const geo = GEO.get(code);
      const pr = d3.geoOrthographic().clipAngle(90).rotate(target).scale(1).translate([0, 0]);
      const pts = [];
      geo.feats.forEach(f => { const b = d3.geoPath(pr).bounds(f); if (isFinite(b[0][0])) pts.push(b[0], b[1]); });
      (state.cities[code] || []).forEach(c => { const q = pr(c.c); if (q) pts.push(q); });
      if (!pts.length) return 6;
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
      const bw = Math.max(0.002, Math.max(...xs) - Math.min(...xs)), bh = Math.max(0.002, Math.max(...ys) - Math.min(...ys));
      const R = Math.min(w / bw, h / bh) * 0.86;
      return Math.max(1, Math.min(60, R / base));
    };
    g.focus = (code, zoomIn, area) => {
      const geo = GEO.get(code);
      g.selected = code;
      g.dirty = true;
      if (!geo || !g.active) return;
      const target = [-geo.center[0], clampLat(-geo.center[1])];
      if (zoomIn && area) {
        // centre sur le milieu de la forme visible (pas sur le centroïde) pour un cadrage équilibré
        for (let it = 0; it < 2; it++) {
          const pr = d3.geoOrthographic().clipAngle(90).rotate(target).scale(1).translate([0, 0]);
          const pts = [];
          geo.feats.forEach(f => { const b = d3.geoPath(pr).bounds(f); if (isFinite(b[0][0])) pts.push(b[0], b[1]); });
          (state.cities[code] || []).forEach(c => { const q = pr(c.c); if (q) pts.push(q); });
          if (!pts.length) break;
          const mx = (Math.min(...pts.map(q => q[0])) + Math.max(...pts.map(q => q[0]))) / 2;
          const my = (Math.min(...pts.map(q => q[1])) + Math.max(...pts.map(q => q[1]))) / 2;
          const mid = pr.invert([mx, my]);
          if (!mid || !isFinite(mid[0])) break;
          target[0] = -mid[0]; target[1] = clampLat(-mid[1]);
        }
      }
      const from = [rot[0], rot[1]];
      target[0] = from[0] + ((((target[0] - from[0]) % 360) + 540) % 360 - 180);
      let z1 = zoom, oy1 = offY;
      if (zoomIn && area) {
        z1 = fitZoom(code, W - 32, area.bottom - area.top - 16, [target[0], target[1]]);
        oy1 = (area.top + area.bottom) / 2 - (H / 2 + 6);
      }
      anim = { t0: performance.now(), dur: 950, interp: d3.interpolate(from, target), z0: zoom, z1, oy0: offY, oy1 };
    };
    g.flyTo = (ll, z) => {
      const from = [rot[0], rot[1]];
      const target = [-ll[0], clampLat(-ll[1])];
      target[0] = from[0] + ((((target[0] - from[0]) % 360) + 540) % 360 - 180);
      anim = { t0: performance.now(), dur: 800, interp: d3.interpolate(from, target), z0: zoom, z1: Math.max(zoom, z), oy0: offY, oy1: offY };
    };
    g.recenter = () => {
      anim = { t0: performance.now(), dur: 600, interp: d3.interpolate([rot[0], rot[1]], [rot[0], rot[1]]), z0: zoom, z1: zoom, oy0: offY, oy1: 0 };
    };
    g.unfocus = () => {
      anim = { t0: performance.now(), dur: 700, interp: d3.interpolate([rot[0], rot[1]], [rot[0], rot[1]]), z0: zoom, z1: Math.min(zoom, 1.15), oy0: offY, oy1: 0 };
    };
    g.top = () => canvas.getBoundingClientRect().top;
    g.zoom = () => zoom;
    g.base = () => base;
    g.zoomTo = (z1, dur) => { anim = { t0: performance.now(), dur, interp: d3.interpolate([rot[0], rot[1]], [rot[0], rot[1]]), z0: zoom, z1, oy0: offY, oy1: offY }; };
    g.lookAt = (code, z) => {
      const geo = GEO.get(code);
      if (!geo) return;
      rot[0] = -geo.center[0]; rot[1] = clampLat(-geo.center[1]);
      zoom = z; anim = null; vel = [0, 0]; g.dirty = true;
    };
    g.hold = ms => { lastInteract = performance.now() + ms; };
    g.reveal = (code, land, delay, dur) => { reveal = { code, land, t0: performance.now() + delay, dur }; g.dirty = true; g.start && g.start(); };
    g.reset = () => {
      anim = { t0: performance.now(), dur: 700, interp: d3.interpolate([rot[0], rot[1]], [rot[0], -20]), z0: zoom, z1: 1 };
    };
    return g;
  })();

  /* ---------- Carte à plat (canvas) ---------- */
  function FlatMap(canvas, interactive) {
    const ctx = canvas.getContext('2d');
    const m = { ready: false, selected: null };
    let W = 0, H = 0, dpr = 1, proj, P = null, t = d3.zoomIdentity, zoomer = null, home = d3.zoomIdentity, raf = 0, key = '';
    m.init = () => {
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      const k = `${Math.round(r.width)}x${Math.round(r.height)}`;
      if (m.ready && k === key) return m.redraw();
      key = k;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = r.width; H = r.height;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      proj = d3.geoNaturalEarth1();
      if (interactive) proj.fitSize([W, H], { type: 'Sphere' });
      else proj.fitExtent([[8, 8], [W - 8, H - 8]], { type: 'MultiPoint', coordinates: [[-168, -56], [180, 82], [-180, 82]] });
      const path = d3.geoPath(proj);
      // version allégée (MID) pour la vue large, détaillée (HI) seulement en zoomant
      const L = interactive ? MID : LO;
      P = { sphere: new Path2D(path({ type: 'Sphere' })), land: new Path2D(path(HI.land)), borders: new Path2D(path(HI.borders)), byC: new Map(), pts: new Map(),
        landL: new Path2D(path(L.land)), bordersL: new Path2D(path(L.borders)), byCL: new Map() };
      GEO.forEach((g, code) => {
        if (g.feats.length) P.byC.set(code, new Path2D(g.feats.map(f => path(f)).join('')));
        const lf = L.byC.get(code);
        if (lf && lf.length) P.byCL.set(code, new Path2D(lf.map(f => path(f)).join('')));
        P.pts.set(code, proj(g.center));
      });
      if (interactive) {
        const b = path.bounds({ type: 'Sphere' });
        const mapH = b[1][1] - b[0][1];
        const k0 = Math.max(1, Math.min(3, (H * 0.5) / mapH));
        zoomer = d3.zoom().scaleExtent([1, 120])
          .translateExtent([[b[0][0], b[0][1] - H * 0.45], [b[1][0], b[1][1] + H * 0.45]])
          .on('zoom', e => { t = e.transform; m.redraw(); });
        d3.select(canvas).call(zoomer).on('dblclick.zoom', null);
        const [ex, ey] = proj([10, 30]);
        home = d3.zoomIdentity.translate(W / 2 - ex * k0, H / 2 - ey * k0).scale(k0);
        d3.select(canvas).call(zoomer.transform, home);
      }
      m.ready = true;
      m.redraw();
    };
    function draw() {
      if (!m.ready) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = interactive ? colors.bg : colors.ocean;
      ctx.fillRect(0, 0, W, H);
      ctx.setTransform(dpr * t.k, 0, 0, dpr * t.k, dpr * t.x, dpr * t.y);
      if (interactive) { ctx.fillStyle = colors.ocean; ctx.fill(P.sphere); }
      const lo = t.k < 3.5, byC = c => (lo && P.byCL.get(c)) || P.byC.get(c);
      ctx.fillStyle = colors.land; ctx.fill(lo ? P.landL : P.land);
      ctx.fillStyle = colors.wish;
      wishGeo().forEach(code => { const p = byC(code); if (p) ctx.fill(p); });
      ctx.fillStyle = colors.accent;
      visitedGeo().forEach(code => { const p = byC(code); if (p) ctx.fill(p); });
      ctx.lineWidth = (interactive ? 0.9 : 0.5) / t.k; ctx.strokeStyle = colors.border; ctx.stroke(lo ? P.bordersL : P.borders);
      const rv = (interactive ? 3 : 1.8) / Math.sqrt(t.k);
      SMALL.forEach(code => {
        if (!isVisited(code) || Math.sqrt(GEO.get(code).area) * proj.scale() * t.k > 2.5) return;
        const [x, y] = P.pts.get(code);
        ctx.beginPath(); ctx.arc(x, y, rv * 0.8, 0, Math.PI * 2);
        ctx.fillStyle = colors.accent; ctx.fill();
      });
      if (interactive && m.selected && P.byC.get(m.selected)) {
        ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = 'rgba(0, 0, 0, .6)'; ctx.fillRect(0, 0, W, H);
        ctx.restore();
        ctx.fillStyle = focusFill(m.selected); ctx.fill(P.byC.get(m.selected));
        ctx.lineWidth = 1.4 / t.k; ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.stroke(P.byC.get(m.selected));
      }
      if (interactive && m.selected) drawCities(ctx, ll => proj(ll), 0, true, m.selected, t.k);
      if (m.selected) {
        ctx.lineWidth = 2 / t.k; ctx.strokeStyle = colors.brand;
        const p = P.byC.get(m.selected);
        if (p && !GEO.get(m.selected).small) { /* contour déjà dessiné en mode pays */ }
        else { const [x, y] = P.pts.get(m.selected); ctx.beginPath(); ctx.arc(x, y, 8 / t.k, 0, Math.PI * 2); ctx.stroke(); }
      }
    }
    m.redraw = () => { if (m.ready && !raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
    m.select = code => { m.selected = code; m.redraw(); };
    m.zoomTo = (code, area) => {
      if (!zoomer || !GEO.has(code)) return;
      const geo = GEO.get(code);
      const path = d3.geoPath(proj);
      const pts = [proj(geo.center), ...(state.cities[code] || []).map(c => proj(c.c))];
      geo.feats.forEach(f => { const b = path.bounds(f); pts.push(b[0], b[1]); });
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const top = area ? area.top : 70, bottom = area ? area.bottom : H - 70;
      const k = Math.max(1, Math.min(40, 0.85 / Math.max((x1 - x0 + 6) / W, (y1 - y0 + 6) / (bottom - top))));
      const tr = d3.zoomIdentity.translate(W / 2 - k * (x0 + x1) / 2, (top + bottom) / 2 - k * (y0 + y1) / 2).scale(k);
      d3.select(canvas).transition().duration(800).call(zoomer.transform, tr);
    };
    m.top = () => canvas.getBoundingClientRect().top;
    m.panTo = (ll, keep) => {
      if (!zoomer) return;
      const k = keep ? t.k : Math.max(t.k, 6), [x, y] = proj(ll);
      const area = sheetArea();
      const tr = d3.zoomIdentity.translate(W / 2 - k * x, (area.top + area.bottom) / 2 - k * y).scale(k);
      d3.select(canvas).transition().duration(700).call(zoomer.transform, tr);
    };
    m.reset = () => zoomer && d3.select(canvas).transition().duration(600).call(zoomer.transform, home);
    m.invalidate = () => { m.ready = false; key = ''; };
    if (interactive) {
      canvas.addEventListener('click', e => {
        if (!m.ready) return;
        const r = canvas.getBoundingClientRect();
        const [px, py] = t.invert([e.clientX - r.left, e.clientY - r.top]);
        if (placing) { const ll = proj.invert([px, py]); return ll && placeAt(ll); }
        let best = null, bd = 14 / t.k;
        SMALL.forEach(code => {
          const [x, y] = P.pts.get(code);
          const d = Math.hypot(x - px, y - py);
          if (d < bd) { bd = d; best = code; }
        });
        const ll = proj.invert([px, py]);
        const hit = ll && hitCountry(ll);
        if (hit && !(best && bd < 7 / t.k)) best = hit;
        if (best) { if (navigator.vibrate) navigator.vibrate(8); openSheet(best); }
        else if (sheet.open) closeSheet(true);
      });
    }
    return m;
  }
  const plan = FlatMap($('#plan'), true);
  new ResizeObserver(() => globe.resize()).observe($('#globe'));

  /* ---------- Passeport ---------- */
  function countUp(el, to, tail) {
    const from = +el.dataset.v || 0; el.dataset.v = to;
    if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.innerHTML = to + tail; return; }
    const t0 = performance.now(), D = 700;
    const step = t => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.innerHTML = Math.round(from + (to - from) * e) + tail; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function renderPassport() {
    const n = visitedList().length, ex = n / TOTAL * 100;
    $('#big-num').classList.toggle('long', n > 99);
    countUp($('#big-num'), n, `<small>/${TOTAL}</small>`);
    $('#pp-pct').textContent = (ex < 10 && ex > 0 ? ex.toFixed(1).replace('.', ',') : Math.round(ex)) + ' %';
    requestAnimationFrame(() => { $('#pp-bar').style.transform = `scaleX(${Math.max(ex, n ? 2 : 0) / 100})`; });
    const per = {};
    COUNTRIES.forEach(c => { if (isVisited(c.c)) per[c.k] = 1; });
    countUp($('#st-cont'), Object.keys(per).length, '<small>/6</small>');
    countUp($('#st-cities'), Object.values(state.cities).reduce((a, l) => a + l.length, 0), '');
    countUp($('#st-photos'), Object.values(photoCounts).reduce((a, v) => a + v, 0), '');
    renderFrise();
    carousel.render();
    ppGlobe.dirty = true;
  }

  // globe du passeport : tourne seul, se fait glisser au doigt, touche = ouvrir la carte
  const ppGlobe = (() => {
    const cv = $('#pp-globe'), ctx = cv.getContext('2d');
    const g = { dirty: true, start };
    let raf = 0, last = 0, lon = null, vel = 0, drag = null, S = 0, D = 0, quiet = 0, land = null;
    // contours allégés : à cette taille, un détail de moins de 0,6° fait moins d'un pixel
    const light = new Map();
    const thin = f => {
      const gm = f.geometry || f, polys = gm.type === 'MultiPolygon' ? gm.coordinates : gm.type === 'Polygon' ? [gm.coordinates] : [];
      const ring = r => {
        const o = [r[0]];
        for (let i = 1; i < r.length - 1; i++) { const p = o[o.length - 1], q = r[i]; if (Math.hypot((q[0] - p[0]) * Math.cos(q[1] * Math.PI / 180), q[1] - p[1]) > 0.6) o.push(q); }
        o.push(r[0]);
        return o;
      };
      return { type: 'MultiPolygon', coordinates: polys.map(c => c.map(ring).filter(r => r.length > 4)).filter(c => c.length) };
    };
    const lightOf = c => { if (!light.has(c)) light.set(c, (LO.byC.get(c) || GEO.get(c).feats).map(thin)); return light.get(c); };
    const live = () => current === 'passport' && !document.hidden;
    function start() {
      const w = cv.clientWidth, d = Math.min(3, window.devicePixelRatio || 1);
      if (w && (w !== S || d !== D)) { S = w; D = d; cv.width = cv.height = Math.round(w * d); }
      if (lon === null) { const c = state.home && GEO.get(state.home); lon = c ? -c.center[0] : -10; }
      g.dirty = true; quiet = performance.now() + 350;
      if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }
    function draw() {
      const R = S / 2 - 8, m = S / 2;
      const proj = d3.geoOrthographic().translate([m, m]).scale(R).rotate([lon, -22]).clipAngle(90).precision(0.6);
      const path = d3.geoPath(proj, ctx);
      const disc = (fill, r = R) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(m, m, r, 0, 7); ctx.fill(); };
      const acc = a => { const c = d3.color(colors.accent); c.opacity = a; return c + ''; };
      ctx.setTransform(D, 0, 0, D, 0, 0); ctx.clearRect(0, 0, S, S);
      const halo = ctx.createRadialGradient(m, m, R * 0.85, m, m, m);
      halo.addColorStop(0, acc(0.4)); halo.addColorStop(1, acc(0)); disc(halo, m);
      const sea = ctx.createRadialGradient(S * 0.35, S * 0.3, R * 0.1, m, m, R);
      sea.addColorStop(0, colors['ocean-2']); sea.addColorStop(1, colors.ocean); disc(sea);
      if (!land) land = LO.landParts.map(o => thin(o.g)).filter(o => o.coordinates.length);
      ctx.beginPath(); land.forEach(o => path(o)); ctx.fillStyle = colors.land; ctx.fill();
      ctx.beginPath(); visitedGeo().forEach(c => lightOf(c).forEach(o => path(o))); ctx.fillStyle = colors.accent; ctx.fill();
      const sh = ctx.createRadialGradient(S * 0.35, S * 0.3, R * 0.2, m, m, R);
      sh.addColorStop(0, 'rgba(255,255,255,.12)'); sh.addColorStop(0.6, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.5)'); disc(sh);
    }
    function frame(t) {
      raf = 0;
      if (!live() || !S) return;
      raf = requestAnimationFrame(frame);
      if (last && t - last < 30 && !drag) return;
      const dt = last ? Math.min(60, t - last) : 16; last = t;
      if (ppBusy() || (t < quiet && !g.dirty && !drag)) return;
      if (!drag) { vel *= Math.pow(0.95, dt / 16); const v = vel - (calm.matches ? 0 : 0.011); if (Math.abs(v) > 0.001) { lon += v * dt; g.dirty = true; } }
      if (g.dirty) { g.dirty = false; draw(); }
    }
    cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, x0: e.clientX, t: e.timeStamp }; vel = 0; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = (e.clientX - drag.x) * 0.55; lon += dx; g.dirty = true;
      vel = dx / Math.max(8, e.timeStamp - drag.t); drag.x = e.clientX; drag.t = e.timeStamp;
    });
    cv.addEventListener('pointerup', e => { const tap = drag && Math.abs(e.clientX - drag.x0) < 6; drag = null; if (tap) show('map'); });
    cv.addEventListener('pointercancel', () => { drag = null; });
    return g;
  })();
  const ppBusy = () => sheet.open;

  // carrousel des pays visités : avance seul, suit le doigt, touche = fiche du pays
  const carousel = (() => {
    const box = $('#cf');
    let list = [], els = [], cur = 0, key = null, drag = null;
    const wrap = d => { const N = list.length; d = ((d % N) + N) % N; return d > N / 2 ? d - N : d; };
    function lay() {
      els.forEach((el, i) => {
        const d = wrap(i - cur), a = Math.abs(d), off = a > 2.6;
        // une carte qui passe d'un bout à l'autre de la boucle ne traverse pas l'écran
        el.classList.toggle('jump', el.d0 === undefined || Math.abs(d - el.d0) > 2.4);
        el.d0 = d;
        el.style.display = off ? 'none' : '';
        if (off) return;
        if (!el.src0) { el.src0 = 1; el.firstChild.src = flagSrc(list[i]); }
        el.style.transform = `translateX(${d * 68}%) translateZ(${-a * 95}px) rotateY(${-d * 32}deg)`;
        el.style.zIndex = 20 - Math.round(a * 2);
        el.lastChild.style.opacity = Math.min(0.75, a * 0.32);
      });
    }
    function render() {
      list = visitedList().sort((a, b) => (state.years[b] || 0) - (state.years[a] || 0) || state.visited[b] - state.visited[a]);
      $('#cf-count').textContent = list.length || '';
      const k = list.map(c => c + (state.years[c] || '')).join();
      if (k === key) return;
      key = k; cur = 0;
      box.innerHTML = list.length
        ? list.map(c => `<button class="cfc" data-c0="${c}"><img alt="" draggable="false"><b>${esc(info(c).name)}</b><small>${state.years[c] || CONT[info(c).k]}</small><i></i></button>`).join('')
        : '<div class="cf-empty"><b>Aucun pays pour l\'instant</b><small>Touche un pays sur le globe pour le marquer comme visité.</small></div>';
      els = [...box.querySelectorAll('.cfc')];
      lay();
    }
    box.addEventListener('pointerdown', e => { if (list.length > 1) drag = { x: e.clientX, c: cur, t: e.timeStamp, on: false }; });
    box.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.on) { if (Math.abs(dx) < 8) return; drag.on = true; box.classList.add('drag'); box.setPointerCapture(e.pointerId); }
      cur = drag.c - dx / (els[0].offsetWidth * 0.7); lay();
    });
    const end = e => {
      if (!drag) return;
      const d = drag, moved = d.on; drag = null;
      box.classList.toggle('drag', false);
      if (!moved) return;
      const v = (e.clientX - d.x) / Math.max(1, e.timeStamp - d.t);
      const from = Math.round(d.c), go = cur - d.c;
      const to = Math.abs(go) > 0.14 || Math.abs(v) > 0.35 ? from + Math.sign(go) : from;
      const N = list.length; cur = ((to % N) + N) % N; lay();
      box.moved = performance.now();
    };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('click', e => {
      if (performance.now() - (box.moved || 0) < 80) return;
      const b = e.target.closest('.cfc'); if (!b) return;
      const i = els.indexOf(b);
      if (Math.abs(wrap(i - cur)) > 0.5) { cur = i; lay(); } else openSheet(b.dataset.c0);
    });
    return { render, lay };
  })();

  /* ---------- Statistiques ---------- */
  const areaCache = new Map();
  const areaOf = code => {
    if (!areaCache.has(code)) areaCache.set(code, (GEO.get(code)?.feats || []).reduce((a, f) => a + d3.geoArea(f), 0));
    return areaCache.get(code);
  };
  let worldArea = 0;
  const measureWorld = () => { if (!worldArea) GEO.forEach((g, code) => { worldArea += areaOf(code); }); };

  /* ---------- Frise : aperçu dans le passeport ---------- */
  function datedTrips() {
    return Object.entries(state.years)
      .filter(([c, y]) => state.visited[c] && y && GEO.has(c) && info(c))
      .map(([c, y]) => ({ c, y: +y, name: info(c).name }));
  }
  let friseKey = null;
  function renderFrise() {
    const el = $('#frise');
    const ev = datedTrips().sort((a, b) => a.y - b.y || a.name.localeCompare(b.name, 'fr'));
    const key = ev.map(e => e.c + e.y).join();
    if (key === friseKey) return;
    friseKey = key;
    if (!ev.length) {
      el.innerHTML = '<span class="tl-none">Ajoute l\'année de tes voyages sur la fiche d\'un pays pour la construire.</span>';
      return;
    }
    const one = ev.map(e => `<span class="tl-s"><img src="${flagSrc(e.c)}" alt=""><b>${e.y}</b></span>`).join('');
    const loop = ev.length > 5;
    el.innerHTML = `<span class="tl-t${loop ? ' loop' : ''}" style="--d:${ev.length * 2.4}s">${one}${loop ? one : ''}</span>`;
  }

  /* ---------- Carte à partager ---------- */
  const loadImg = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  async function sharePhotos(max) {
    const out = [];
    const codes = visitedList().filter(c => photoCounts[c] > 0).sort((a, b) => (state.years[b] || 0) - (state.years[a] || 0) || state.visited[b] - state.visited[a]);
    for (const c of codes) {
      if (out.length >= max) break;
      try {
        const ph = (await PhotoDB.byCountry(c)).filter(x => x.type !== 'video');
        const p = ph.find(x => x.fav) || ph[Math.floor(ph.length / 2)];
        if (!p) continue;
        let src = null;
        try { src = await thumbSrc(p); } catch {}
        if (!src) { try { src = await photoSrc(p); } catch {} }
        const img = src && await loadImg(src);
        if (img) out.push({ img, c });
      } catch {}
    }
    return out;
  }
  async function makeShareCard() {
    const W = 1080, H = 1920, M = 84, acc = colors.accent;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const list = visitedList(), n = list.length, ex = n / TOTAL * 100;
    const font = (w, px) => `${w} ${px}px Outfit, system-ui, sans-serif`;
    const A = (a) => { const c = d3.color(acc) || d3.color('#2EBD59'); c.opacity = a; return c + ''; };
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    // étoiles discrètes
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 140; k++) { ctx.globalAlpha = 0.12 + rnd() * 0.5; ctx.beginPath(); ctx.arc(rnd() * W, rnd() * 1150, 0.6 + rnd() * 1.6, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); }
    ctx.globalAlpha = 1;

    // en-tête
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = font(800, 38); ctx.fillText('Nomad', W / 2, 125);

    // globe centré sur les pays visités
    const GX = W / 2, GY = 610, GR = 380;
    const feats = visitedGeo().flatMap(c => HI.byC.get(c) || []);
    // centre = moyenne des pays visités (sans pondérer par la taille, pour ne pas tout centrer sur les grands pays)
    const vs = visitedGeo().map(c => GEO.get(c).center).map(([lo, la]) => { const a = lo * Math.PI / 180, b = la * Math.PI / 180; return [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; });
    const sm = vs.reduce((t, v) => [t[0] + v[0], t[1] + v[1], t[2] + v[2]], [0, 0, 0]);
    const ctr = vs.length && Math.hypot(...sm) > 1e-6
      ? [Math.atan2(sm[1], sm[0]) * 180 / Math.PI, Math.atan2(sm[2], Math.hypot(sm[0], sm[1])) * 180 / Math.PI]
      : (state.home && GEO.get(state.home) ? GEO.get(state.home).center : [10, 30]);
    const proj = d3.geoOrthographic().translate([GX, GY]).scale(GR).rotate([-ctr[0], -Math.max(-35, Math.min(35, ctr[1])) * 0.8]).clipAngle(90).precision(0.5);
    const path = d3.geoPath(proj, ctx);
    const halo = ctx.createRadialGradient(GX, GY, GR * 0.9, GX, GY, GR * 1.45);
    halo.addColorStop(0, A(0.35)); halo.addColorStop(0.4, A(0.1)); halo.addColorStop(1, A(0));
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(GX, GY, GR * 1.45, 0, 7); ctx.fill();
    const sea = ctx.createRadialGradient(GX - GR * 0.35, GY - GR * 0.4, GR * 0.1, GX, GY, GR);
    sea.addColorStop(0, '#26262A'); sea.addColorStop(1, '#0C0C0E');
    ctx.fillStyle = sea; ctx.beginPath(); ctx.arc(GX, GY, GR, 0, 7); ctx.fill();
    ctx.beginPath(); path(d3.geoGraticule10()); ctx.strokeStyle = 'rgba(255,255,255,.04)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); path(MID.land); ctx.fillStyle = '#3A3A3F'; ctx.fill();
    ctx.beginPath(); feats.forEach(f => path(f)); ctx.fillStyle = acc; ctx.fill();
    ctx.beginPath(); path(MID.borders); ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = 1.2; ctx.stroke();
    const shade = ctx.createRadialGradient(GX - GR * 0.35, GY - GR * 0.4, GR * 0.2, GX, GY, GR * 1.02);
    shade.addColorStop(0, 'rgba(255,255,255,.10)'); shade.addColorStop(0.55, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(GX, GY, GR, 0, 7); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = A(0.55); ctx.beginPath(); ctx.arc(GX, GY, GR, 0, 7); ctx.stroke();
    // fondu du bas du globe vers le noir
    const fadeB = ctx.createLinearGradient(0, GY + GR * 0.35, 0, GY + GR + 60);
    fadeB.addColorStop(0, 'rgba(0,0,0,0)'); fadeB.addColorStop(1, '#000');
    ctx.save(); ctx.beginPath(); ctx.arc(GX, GY, GR + 3, 0, 7); ctx.clip();
    ctx.fillStyle = fadeB; ctx.fillRect(0, GY + GR * 0.35, W, GR * 0.65 + 70); ctx.restore();

    // chiffre principal
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff'; ctx.font = font(800, 250); ctx.letterSpacing = '-10px';
    ctx.fillText(String(n), W / 2, 1150);
    ctx.letterSpacing = '0px';
    ctx.font = font(600, 44); ctx.fillStyle = '#fff';
    ctx.fillText(`pays visités sur ${TOTAL}`, W / 2, 1222);
    const pctTxt = (ex < 10 && ex > 0 ? ex.toFixed(1).replace('.', ',') : Math.round(ex)) + ' % du monde';
    ctx.font = font(700, 30); const pw = ctx.measureText(pctTxt).width + 44;
    ctx.fillStyle = A(0.18); roundRect(ctx, W / 2 - pw / 2, 1252, pw, 54, 27); ctx.fill();
    ctx.fillStyle = acc; ctx.fillText(pctTxt, W / 2, 1290);

    // chiffres
    const per = {};
    COUNTRIES.forEach(c => { if (isVisited(c.c)) per[c.k] = 1; });
    const codes = Object.keys(state.visited).filter(c => GEO.has(c));
    measureWorld();
    const area = codes.reduce((a, c) => a + areaOf(c), 0) / worldArea * 100;
    const nc = Object.values(state.cities).reduce((a, l) => a + l.length, 0);
    const cols = [[`${Object.keys(per).length}/6`, 'continents'], [String(nc), nc > 1 ? 'villes' : 'ville'], [(area < 10 ? area.toFixed(1).replace('.', ',') : Math.round(area)) + ' %', 'des terres']];
    const cw = (W - 2 * M) / 3;
    cols.forEach(([val, label], k) => {
      const x = M + cw * k + cw / 2, y = 1400;
      if (k) { ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(M + cw * k, y - 52, 2, 92); }
      ctx.fillStyle = '#fff'; ctx.font = font(800, 62); ctx.fillText(val, x, y);
      ctx.fillStyle = '#8E8E93'; ctx.font = font(500, 30); ctx.fillText(label, x, y + 42);
    });

    // souvenirs (polaroïds) ou drapeaux
    const photos = await sharePhotos(3);
    const by = 1478;
    if (photos.length) {
      const pw2 = 250, ph2 = 290, gap = 26, tot = photos.length * pw2 + (photos.length - 1) * gap;
      photos.forEach(({ img, c }, k) => {
        const cx = W / 2 - tot / 2 + k * (pw2 + gap) + pw2 / 2, cy = by + 170;
        const rot = [-0.07, 0.035, -0.02][k] * (photos.length === 1 ? 0 : 1);
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
        ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
        ctx.fillStyle = '#F4F1EA'; roundRect(ctx, -pw2 / 2, -ph2 / 2, pw2, ph2, 10); ctx.fill();
        ctx.shadowColor = 'transparent';
        const iw = pw2 - 24, ih = ph2 - 76;
        ctx.save(); roundRect(ctx, -iw / 2, -ph2 / 2 + 12, iw, ih, 4); ctx.clip();
        const s2 = Math.max(iw / img.width, ih / img.height);
        ctx.drawImage(img, -img.width * s2 / 2, -ph2 / 2 + 12 + ih / 2 - img.height * s2 / 2, img.width * s2, img.height * s2);
        ctx.restore();
        ctx.fillStyle = '#2A2A2A'; ctx.font = font(600, 26);
        const nm = info(c).name; ctx.fillText(nm.length > 16 ? nm.slice(0, 15) + '…' : nm, 0, ph2 / 2 - 24);
        ctx.restore();
      });
    } else {
      const flags = list.sort((a, b) => state.visited[a] - state.visited[b]);
      const show = flags.slice(0, flags.length > 7 ? 6 : 7), fs = 104, fg = 20;
      const imgs = await Promise.all(show.map(c => loadImg(flagSrc(c))));
      const cnt = show.length + (flags.length > show.length ? 1 : 0);
      let fx = W / 2 - (cnt * fs + (cnt - 1) * fg) / 2;
      const fy = by + 110;
      imgs.forEach(img => {
        ctx.save(); ctx.beginPath(); ctx.arc(fx + fs / 2, fy + fs / 2, fs / 2, 0, 7); ctx.clip();
        if (img) { const sw = img.width * (fs / img.height); ctx.drawImage(img, fx + fs / 2 - sw / 2, fy, sw, fs); } else { ctx.fillStyle = '#222'; ctx.fillRect(fx, fy, fs, fs); }
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(fx + fs / 2, fy + fs / 2, fs / 2 - 1, 0, 7); ctx.stroke();
        fx += fs + fg;
      });
      if (flags.length > show.length) {
        ctx.fillStyle = '#1D1D20'; ctx.beginPath(); ctx.arc(fx + fs / 2, fy + fs / 2, fs / 2, 0, 7); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = font(700, 34); ctx.fillText(`+${flags.length - show.length}`, fx + fs / 2, fy + fs / 2 + 12);
      }
      if (!flags.length) { ctx.fillStyle = '#8E8E93'; ctx.font = font(500, 36); ctx.fillText('Mon tour du monde commence ici', W / 2, fy + 60); }
    }

    // pied
    ctx.fillStyle = '#5A5A60'; ctx.font = font(600, 28); ctx.letterSpacing = '6px';
    ctx.fillText('MON PASSEPORT DE VOYAGE', W / 2, H - 56);
    ctx.letterSpacing = '0px';
    return new Promise(res => cv.toBlob(res, 'image/png'));
  }
  $('#share').onclick = async () => {
    const btn = $('#share');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add('busy');
    try {
      const [blob] = await Promise.all([new Promise(r => setTimeout(r, 60)).then(makeShareCard), new Promise(r => setTimeout(r, 900))]);
      btn.classList.add('done');
      await new Promise(r => setTimeout(r, 500));
      const name = 'nomad-passeport.png';
      if (NATIVE_FS && Plugins.Share) {
        await FSP.writeFile({ path: name, data: await blobToB64(blob), directory: 'CACHE' });
        const { uri } = await FSP.getUri({ path: name, directory: 'CACHE' });
        await Plugins.Share.share({ title: 'Mon passeport Nomad', files: [uri], dialogTitle: 'Partager mon passeport' });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
    } catch (e) {
      if (!/cancel/i.test(String(e && e.message))) toast('Partage impossible');
    } finally { btn.disabled = false; setTimeout(() => btn.classList.remove('busy', 'done'), 300); }
  };
  function toggleWish(code) {
    if (isWish(code)) { delete state.wish[code]; toast(`Plus en projet : ${info(code).name}`); }
    else { state.wish[code] = Date.now(); toast(`✈ En projet : ${info(code).name}`); }
    if (navigator.vibrate) navigator.vibrate(10);
    save();
    if (sheet.code === code) renderSheetHead();
    globe.dirty = true; plan.redraw();
    applyListFilter();
  }
  $('#wish-btn').onclick = () => toggleWish(sheet.code);

  /* ---------- Filtres de la recherche ---------- */
  const filters = { list: 'all' };
  $$('[data-filter-group]').forEach(group => {
    group.addEventListener('click', e => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      filters[group.dataset.filterGroup] = b.dataset.filter;
      $$('.pill', group).forEach(p => p.classList.toggle('active', p === b));
      applyListFilter();
    });
  });
  const passes = (code, f) => f === 'all' || (f === 'wish' ? isWish(code) : (f === 'visited') === isVisited(code));

  /* ---------- Collections : cartes des pays visités ---------- */
  const cards = (() => {
    const box = $('#cl'), view = box.parentNode, STEP = 62, PILE = 12;
    const hues = new Map(), shapes = new Map(), pics = new Map();
    let list = [], els = [], key = null, op = -1, sc = 0, vel = 0, drag = null, raf = 0, animT = 0, on = false, dirty = false, last = 0, born = 0, offT = 0, warmT = 0, W0 = false;
    let TOP = 84, H = 777, W = 345, CH = 480, tx = 0, ty = 0, cx = 0, cy = 0;

    // couleur de la carte : teinte vive du drapeau, de préférence différente de celle qui touche le bas
    function hueOf(img) {
      const w = 64, h = 48, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d', { willReadFrequently: true });
      const bins = new Map(), low = new Map();
      try {
        g.drawImage(img, 0, 0, w, h);
        const px = g.getImageData(0, 0, w, h).data;
        for (let i = 0; i < px.length; i += 4) {
          const c = d3.hsl(d3.rgb(px[i], px[i + 1], px[i + 2]));
          const sat = c.l > .93 || c.l < .07 || !(c.s > .25) ? 0 : c.s * (1 - Math.abs(2 * c.l - 1));
          if (sat < .15) continue;
          const k = Math.round(c.h / 24) % 15, b = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 };
          b.n++; b.r += px[i]; b.g += px[i + 1]; b.b += px[i + 2]; bins.set(k, b);
          if (i >= px.length - w * 8) low.set(k, (low.get(k) || 0) + 1);
        }
      } catch {}
      let best = null, top = 0;
      bins.forEach((b, k) => { const v = Math.sqrt(b.n) * ((low.get(k) || 0) > w ? .08 : 1); if (b.n > 16 && v > top) { top = v; best = b; } });
      if (!best) return '#2B2B2E';
      const c = d3.hsl(d3.rgb(best.r / best.n, best.g / best.n, best.b / best.n));
      const warm = c.h > 38 && c.h < 75;
      c.s = Math.min(.82, c.s); c.l = Math.max(.24, Math.min(warm ? .33 : .37, c.l));
      return c.formatHex();
    }
    // drapeau converti une fois pour toutes en image fixe : le SVG n'est plus redessiné pendant le défilement
    function picOf(code) {
      if (!pics.has(code)) pics.set(code, loadImg(flagSrc(code)).then(img => {
        if (!img) return flagSrc(code);
        hues.set(code, hueOf(img));
        const k = Math.min(2.5, devicePixelRatio || 1), cv = document.createElement('canvas');
        cv.width = Math.round(W * k); cv.height = Math.round(CH * .48 * k);
        const g = cv.getContext('2d'), z = Math.max(cv.width / img.width, cv.height / img.height), w = img.width * z, h = img.height * z;
        g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
        return new Promise(res => cv.toBlob(b => res(b ? URL.createObjectURL(b) : flagSrc(code)), 'image/jpeg', .92));
      }));
      return pics.get(code);
    }
    // prépare les drapeaux suivants quand rien ne bouge
    function warm() {
      clearTimeout(warmT);
      warmT = setTimeout(async () => {
        if (!on) return;
        const c = !drag && !raf && list.find(x => !pics.has(x));
        if (c) await picOf(c);
        if (list.some(x => !pics.has(x))) warm();
      }, 60);
    }
    function preload() {
      const idle = window.requestIdleCallback || (f => setTimeout(f, 50));
      const next = () => {
        if (on) return;
        if (!W0) { measure(); W0 = true; }
        const c = collect().slice(0, 14).find(x => !pics.has(x));
        if (c) idle(() => picOf(c).then(() => setTimeout(next, 120)));
      };
      next();
    }
    // contour : terre principale et îles voisines, sans les territoires lointains
    function shapeOf(code) {
      if (shapes.has(code)) return shapes.get(code);
      const polys = GEO.get(code).feats.flatMap(f => f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : []);
      let d = '';
      if (polys.length) {
        const P = polys.map(c => ({ type: 'Polygon', coordinates: c })), ar = P.map(q => d3.geoArea(q)), mx = Math.max(...ar), ctr = d3.geoCentroid(P[ar.indexOf(mx)]);
        const G = { type: 'MultiPolygon', coordinates: polys.filter((c, i) => ar[i] === mx || (ar[i] > mx * .02 && d3.geoDistance(ctr, d3.geoCentroid(P[i])) < .3)) };
        d = d3.geoPath(d3.geoAzimuthalEqualArea().rotate([-ctr[0], -ctr[1]]).fitExtent([[8, 8], [309, 142]], G))(G) || '';
      }
      shapes.set(code, d);
      return d;
    }
    function collect() {
      const seen = new Set(), regs = [];
      SUBS.forEach(sb => {
        if (!isVisited(sb.c) || !GEO.has(sb.c) || sb.f === sb.p.toLowerCase() || (sb.g && seen.has(sb.g))) return;
        if (sb.g) seen.add(sb.g);
        regs.push(sb.c);
      });
      return visitedList().filter(c => GEO.has(c)).concat(regs)
        .sort((a, b) => (state.years[b] || 0) - (state.years[a] || 0) || state.visited[b] - state.visited[a]);
    }
    function infos(c) {
      const nv = (state.cities[c] || []).length, np = photoCounts[c] || 0, h = state.home && GEO.get(state.home);
      const cell = (v, l) => `<span><b>${v}</b><small>${l}</small></span>`;
      const km = h ? Math.round(d3.geoDistance(h.center, GEO.get(c).center) * 6371) : 0;
      return cell(nv, nv > 1 ? 'villes' : 'ville') + cell(np, np > 1 ? 'photos' : 'photo')
        + (!h ? '' : c === state.home ? cell('Ici', 'chez toi') : cell(km.toLocaleString('fr-FR'), 'km de chez toi'));
    }
    function measure() {
      const bar = $('#tabbar');
      TOP = view.querySelector('.cl-top').offsetHeight + 6;
      H = bar.offsetTop;
      W = Math.min(420, view.clientWidth - 48);
      CH = Math.round(Math.min(W * 1.391, H - TOP - 52));
      box.style.setProperty('--w', W + 'px'); box.style.setProperty('--h', CH + 'px');
    }
    const maxS = () => Math.max(0, (list.length - 1) * STEP + CH * .48 + 6 - (H - TOP));
    function need(i) {
      const el = els[i];
      if (!el.img) {
        el.img = el.querySelector('img');
        const c = list[i];
        picOf(c).then(u => { el.img.src = u; el.style.setProperty('--c', hues.get(c) || '#2B2B2E'); });
      }
      if (!el.shp && (i === op || i === list.length - 1)) { el.shp = 1; el.querySelector('path').setAttribute('d', shapeOf(list[i])); }
    }
    function lay() {
      const seen = i => { const y = i * STEP - sc; return y > -200 && y < H - TOP + 130; };
      let pile = [];
      if (op >= 0) {
        pile = els.map((_, i) => i).filter(i => i !== op && seen(i));
        while (pile.length > PILE) pile[0] < op && op - pile[0] > pile[pile.length - 1] - op ? pile.shift() : pile.pop();
      }
      const py = Math.max(TOP + 6 + CH + 22, H - 113);
      if (op < 0) for (let i = Math.max(0, Math.floor(sc / STEP) - 7), z = Math.min(els.length, Math.ceil((sc + H - TOP) / STEP) + 8); i < z; i++) need(i);
      const tops = [];
      els.forEach((el, i) => {
        let y, s = 1, vis = true;
        if (op < 0) {
          y = i * STEP - sc; vis = seen(i);
          if (y < 0) { s = Math.max(.86, 1 + y / 1600); y = Math.max(-10, y * .07); }
          y += TOP;
        } else if (i === op) y = TOP + 6;
        else { const k = pile.indexOf(i); vis = k >= 0; y = vis ? py + k * Math.min(9, 96 / pile.length) : H + 160; s = .94 + .06 * k / pile.length; }
        if (vis) need(i);
        if (el.vis !== vis) { el.vis = vis; el.style.display = vis ? 'block' : 'none'; }
        if (!vis) return;
        const tr = `translate3d(0,${y.toFixed(1)}px,0) scale(${s.toFixed(4)})`;
        if (el.tr !== tr) el.style.transform = el.tr = tr;
        tops.push([el, i === op ? -1e4 : y]);
      });
      // nom affiché seulement s'il n'est caché ni par la carte suivante ni par la barre d'onglets
      tops.forEach(([el, y], j) => { const nx = tops[j + 1]; const m = y > 0 && Math.min(nx && nx[1] > 0 ? nx[1] : H, H) - y < 54; if (el.mute !== m) { el.mute = m; el.classList.toggle('mute', m); } });
    }
    function settle() {
      clearTimeout(animT); animT = 0;
      els.forEach((el, i) => {
        el.style.transitionDelay = ''; el.classList.toggle('an', false);
        el.classList.toggle('full', i === op || i === els.length - 1);
      });
    }
    function anim(ms, delay) {
      clearTimeout(animT);
      if (calm.matches) return settle();
      els.forEach((el, i) => { if (el.vis) { el.style.transitionDelay = delay(i) + 'ms'; el.classList.add('an'); } });
      animT = setTimeout(settle, ms);
    }
    function open(i) {
      const o = op, ref = i >= 0 ? i : o;
      op = i; vel = tx = ty = cx = cy = 0;
      if (o >= 0 && els[o]) els[o].firstChild.style.transform = '';
      if (i >= 0) { need(i); els[i].classList.add('full'); void els[i].offsetWidth; born = performance.now(); }
      anim(1000, k => k === ref ? 0 : Math.min(10, Math.abs(k - ref)) * 12);
      els.forEach((el, k) => { el.classList.toggle('op', k === i); el.setAttribute('aria-expanded', k === i); });
      lay(); run();
    }
    function render() {
      if (!on) return;
      const l = collect(), was = op >= 0 ? list[op] : null;
      const k = l.map(c => [c, state.years[c], (state.cities[c] || []).length, photoCounts[c]].join(':')).join() + state.home;
      if (k === key) return;
      key = k; list = l;
      $('#cl-count').textContent = l.length || '';
      box.innerHTML = l.length ? l.map((c, i) => {
        const o = info(c);
        return `<button class="cl-k" style="z-index:${i + 1};--c:${hues.get(c) || '#2B2B2E'}" aria-expanded="false"><span class="cl-in"><span class="cl-art"><img alt="" draggable="false" decoding="sync"></span><span class="cl-h"><b>${esc(o.g || o.name)}</b><small>${state.years[c] || ''}</small></span><svg viewBox="0 0 317 150"><path pathLength="1"/></svg><span class="cl-inf">${infos(c)}</span><i class="cl-hol"></i></span></button>`;
      }).join('') : '<div class="cl-empty"><b>Aucune carte pour l\'instant</b><small>Marque un pays comme visité sur le globe pour débloquer sa carte.</small></div>';
      els = [...box.querySelectorAll('.cl-k')];
      op = was ? list.indexOf(was) : -1;
      measure();
      sc = Math.max(0, Math.min(maxS(), sc));
      if (op >= 0) els[op].classList.add('op');
      settle(); lay(); run(); warm();
    }
    function toggle(v) {
      clearTimeout(offT);
      if (!v) {
        if (!on) return;
        on = false; drag = null;
        // les cartes sont retirées de l'affichage : rien ne reste en mémoire vidéo sur les autres menus
        offT = setTimeout(() => {
          box.style.display = 'none';
          if (op >= 0) { els[op].classList.toggle('op', false); els[op].firstChild.style.transform = ''; op = -1; }
          settle();
        }, 340);
        return;
      }
      if (op >= 0) { els[op].classList.toggle('op', false); els[op].firstChild.style.transform = ''; op = -1; }
      box.style.display = '';
      on = true; sc = vel = 0; render(); measure(); settle(); lay(); warm();
      if (calm.matches || !els.length) return;
      const shown = els.filter(el => el.vis);
      shown.forEach((el, i) => { el.tr = ''; el.style.transform = `translate3d(0,${H - TOP - i * 20}px,0)`; });
      void box.offsetWidth;
      anim(800 + shown.length * 30, i => i * 30);
      lay();
    }
    const run = () => { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } };
    function tick(t) {
      raf = 0;
      if (!on) return;
      const k = last ? Math.min(3, (t - last) / 16.7) : 1;   // même vitesse en 60, 120 ou 144 Hz
      last = t;
      let more = false;
      if (op < 0) {
        if (!drag) {
          const m = maxS(), b = sc < 0 ? -sc : sc > m ? m - sc : 0;
          if (Math.abs(vel) > .1 || Math.abs(b) > .3) { sc += vel * k; vel *= .95 ** k; if (b) { sc += b * (1 - .84 ** k); vel *= .7 ** k; } dirty = more = true; }
        }
        if (dirty) { dirty = false; lay(); }
      } else if (!calm.matches && !sheet.open && !document.hidden) {
        // léger balancement à l'ouverture, puis la carte se pose et plus rien ne tourne
        const sw = drag ? 0 : Math.max(0, Math.min(1, (4200 - (t - born)) / 2200)), q = 1 - .88 ** k;
        const gx = tx + sw * Math.sin((t - born) / 700) * 7, gy = ty + sw * Math.sin((t - born) / 900) * 4;
        cx += (gx - cx) * q; cy += (gy - cy) * q;
        more = sw > 0 || !!drag || Math.abs(gx - cx) + Math.abs(gy - cy) > .05;
        if (!more) cx = cy = 0;
        const inn = els[op].firstChild;
        inn.style.transform = `rotateX(${cy.toFixed(2)}deg) rotateY(${cx.toFixed(2)}deg)`;
        inn.lastChild.style.transform = `translate3d(${(9 - cx * 1.4).toFixed(2)}%,${(cy * 1.2).toFixed(2)}%,0)`;
      }
      if (more) raf = requestAnimationFrame(tick);
    }
    box.addEventListener('pointerdown', e => {
      if (drag) return;
      const c = e.target.closest('.cl-k');
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ly: e.clientY, t: e.timeStamp, i: c ? els.indexOf(c) : -1, mv: 0 };
      if (Math.abs(vel) > 2) box.moved = true; else box.moved = false;
      vel = 0;
    });
    box.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.mv = Math.max(drag.mv, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
      if (drag.mv < 7) return;
      if (!box.moved || !drag.cap) { box.moved = drag.cap = true; try { box.setPointerCapture(e.pointerId); } catch {} }
      if (op < 0 && animT) settle();
      if (op >= 0) {
        if (drag.i === op) { tx = Math.max(-24, Math.min(24, (e.clientX - drag.x) * .16)); ty = Math.max(-20, Math.min(20, (drag.y - e.clientY) * .13)); }
      } else {
        const dy = e.clientY - drag.ly, dt = Math.max(4, e.timeStamp - drag.t);
        sc -= dy * (sc < 0 || sc > maxS() ? .4 : 1);
        vel = vel * .4 - dy / dt * 16.7 * .6;
        dirty = true;
      }
      run();
      drag.ly = e.clientY; drag.t = e.timeStamp;
    });
    const end = e => { if (!drag || e.pointerId !== drag.id) return; if (e.timeStamp - drag.t > 90) vel = 0; drag = null; tx = ty = 0; run(); };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('click', e => {
      if (box.moved) { box.moved = false; return; }
      const el = e.target.closest('.cl-k');
      if (op >= 0) { el === els[op] && e.clientY > el.querySelector('.cl-inf').getBoundingClientRect().top - 6 ? openSheet(list[op]) : open(-1); return; }
      if (el) { if (navigator.vibrate) navigator.vibrate(8); open(els.indexOf(el)); }
    });
    window.addEventListener('resize', () => { if (on) { measure(); sc = Math.max(0, Math.min(maxS(), sc)); lay(); } });
    return { render, toggle, preload, close: () => op >= 0 && (open(-1), true) };
  })();

  /* ---------- Recherche ---------- */
  let listBuilt = false;
  function buildList() {
    if (listBuilt) return;
    listBuilt = true;
    const ul = $('#country-list');
    const row = (c, q, sub) =>
      `<li data-row="${c.c}" data-q="${q}"${sub ? ' class="sub"' : ''}><button class="open" data-open="${c.c}"><img src="${flagSrc(c.c)}" alt="" loading="lazy"><div><div class="nm">${c.name}</div><div class="ph" data-ph="${c.c}"></div></div></button><button class="check${isVisited(c.c) ? ' on' : ''}" data-toggle="${c.c}" aria-label="Visité">${CHECK}</button></li>`;
    ul.innerHTML = COUNTRIES.map(c => row(c, searchKey(c), false)
      + SUBS.filter(s => s.p === c.c && GEO.has(s.c)).map(s => row(s, norm(s.name + ' ' + (s.g || '') + ' ' + c.name), true)).join('')).join('')
      + '<li class="empty" hidden>Aucun pays trouvé</li>';
    ul.addEventListener('click', e => {
      const t = e.target.closest('[data-toggle]');
      if (t) { if (navigator.vibrate) navigator.vibrate(8); return toggleVisit(t.dataset.toggle); }
      const o = e.target.closest('[data-open]');
      if (o) { closeFinder(); show('map'); setTimeout(() => openSheet(o.dataset.open), 120); }
    });
    renderPhotoCounts();
    applyListFilter();
  }
  let listTimer;
  function applyListFilter() {
    if (!listBuilt) return;
    const q = norm($('#search').value.trim());
    let any = false;
    $$('#country-list [data-row]').forEach(li => {
      const ok = passes(li.dataset.row, filters.list) && (!q || li.dataset.q.includes(q));
      li.hidden = !ok; any = any || ok;
    });
    $('#country-list .empty').hidden = any;
  }
  $('#search').addEventListener('input', () => { clearTimeout(listTimer); listTimer = setTimeout(applyListFilter, 80); });
  function renderPhotoCounts() {
    $$('[data-ph]').forEach(el => {
      const n = photoCounts[el.dataset.ph] || 0;
      el.textContent = n ? `${n} photo${n > 1 ? 's' : ''}` : '';
    });
    cards.render();
    renderPassport();
  }
  const finderOpen = () => $('#finder').classList.contains('show');
  function openFinder() {
    buildList();
    $('#search').value = '';
    applyListFilter();
    $('#finder .scroll').scrollTop = 0;
    $('#finder').classList.add('show');
    $('#finder').setAttribute('aria-hidden', 'false');
    setTimeout(() => $('#search').focus(), 250);
  }
  function closeFinder() {
    $('#finder').classList.remove('show');
    $('#finder').setAttribute('aria-hidden', 'true');
    $('#search').blur();
  }
  $('#open-finder').onclick = openFinder;
  $('#finder-close').onclick = closeFinder;

  /* ---------- Fiche pays + album ---------- */
  const sheet = { code: null, open: false, photos: [], urls: [] };
  const sheetEl = $('#sheet');

  function renderSheetHead() {
    const c = info(sheet.code);
    const v = isVisited(c.c);
    const n = sheet.photos.length;
    const y = state.years[c.c];
    $('#sheet-flag').src = flagSrc(c.c);
    $('#sheet-name').textContent = c.name;
    const nc = (state.cities[c.c] || []).length;
    const ico = d => `<svg viewBox="0 0 24 24">${d}</svg>`;
    $('#sheet-badges').innerHTML = [
      v ? `<span class="badge ok">${CHECK}Visité</span>` : isWish(c.c) ? '<span class="badge wish">✈ En projet</span>' : '<span class="badge">Pas encore visité</span>',
      y ? `<span class="badge">${ico('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>')}${y}</span>` : '',
      nc ? `<span class="badge">${ico('<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>')}${nc}</span>` : '',
      n ? `<span class="badge">${ico('<rect x="3" y="6" width="18" height="14" rx="3"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/>')}${n}</span>` : '',
      SUBMAP.has(c.c) ? `<span class="badge muted">${esc(c.g || byCode.get(c.p).name)}</span>` : ''
    ].join('');
    $('#wish-btn').hidden = v;
    $('#wish-btn').classList.toggle('on', isWish(c.c));
    const btn = $('#visit-btn');
    btn.classList.toggle('on', v);
    btn.innerHTML = v ? `${CHECK}<span>Visité</span>` : '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>Marquer comme visité</span>';
    $('#year-row').hidden = !v;
    $('#year-value').textContent = y || 'Ajouter';
    const nv = sheet.photos.filter(x => x.type === 'video').length, np = n - nv;
    $('#album-count').textContent = [np ? `${np} photo${np > 1 ? 's' : ''}` : '', nv ? `${nv} vidéo${nv > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    $('#hl-label').textContent = n ? c.name : 'Vide';
    $('#hl-open').classList.toggle('is-empty', !n);
    $('#album-clear').hidden = !n;
    $('#open-gallery').hidden = !n;
    if (galleryOpen()) renderGallery();
  }

  const outlineCache = new Map();
  function outline(code) {
    if (outlineCache.has(code)) return outlineCache.get(code);
    const geo = GEO.get(code);
    let best = null, area = -1;
    geo.feats.forEach(f => {
      const g = f.geometry;
      (g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : []).forEach(c => {
        const p = { type: 'Polygon', coordinates: c };
        const a = d3.geoArea(p);
        if (a > area) { area = a; best = p; }
      });
    });
    let d = '';
    if (best) {
      const ctr = d3.geoCentroid(best);
      // centré sur le milieu de la forme et agrandi au maximum dans le cercle (rayon 38 sur 50)
      const pr = d3.geoAzimuthalEqualArea().rotate([-ctr[0], -ctr[1]]).scale(1).translate([0, 0]);
      const pts = best.coordinates[0].map(q => pr(q)).filter(Boolean);
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const rmax = Math.max(...pts.map(q => Math.hypot(q[0] - cx, q[1] - cy))) || 1;
      const k = 38 / rmax;
      pr.scale(k).translate([50 - cx * k, 50 - cy * k]);
      d = d3.geoPath(pr)(best);
    }
    outlineCache.set(code, d);
    return d;
  }
  const shapeSVG = code => {
    const d = outline(code);
    return d ? `<path d="${d}"/>` : `<image href="${flagSrc(code)}" x="20" y="30" width="60" height="40"/>`;
  };

  async function loadAlbum() {
    const code = sheet.code;
    let photos = [];
    try { photos = await PhotoDB.byCountry(code); } catch {}
    if (code !== sheet.code) return;
    sheet.photos = photos;
    const h0 = sheetEl.offsetHeight;
    renderSheetHead();
    if (sheet.open && Math.abs(sheetEl.offsetHeight - h0) > 6) requestAnimationFrame(() => focusArea(code));
  }

  async function toggleVisit(code) {
    if (isVisited(code)) return setVisited(code, false);
    const y = await pickYear(code);
    if (y === undefined) return;
    setVisited(code, true, y);
    if (sheet.open && sheet.code === code) setPeek(false);
    if (!sheet.open || sheet.code !== code) {
      if (finderOpen()) closeFinder();
      if (current !== 'map') show('map');
      openSheet(code);
    }
    askPhotos(code);
  }

  /* Sélecteur d'année (roue) + étape photos */
  const wheel = $('#wheel');
  const IH = 44;
  let years = [], yearResolve = null, wheelIdx = -1;
  const modal = $('#years');
  const step = name => { $('#step-year').hidden = name !== 'year'; $('#step-photos').hidden = name !== 'photos'; };
  function markWheel() {
    const k = Math.max(0, Math.min(years.length - 1, Math.round(wheel.scrollTop / IH)));
    if (k === wheelIdx) return;
    wheelIdx = k;
    $$('div', wheel).forEach((el, n) => {
      const d = Math.abs(n - k);
      el.className = d === 0 ? 'on' : d === 1 ? 'near' : '';
    });
    if (navigator.vibrate && modal.classList.contains('show')) navigator.vibrate(3);
  }
  let wheelRaf = 0;
  wheel.addEventListener('scroll', () => { if (!wheelRaf) wheelRaf = requestAnimationFrame(() => { wheelRaf = 0; markWheel(); }); });
  wheel.addEventListener('click', e => {
    const el = e.target.closest('[data-y]');
    if (el) wheel.scrollTo({ top: years.indexOf(+el.dataset.y) * IH, behavior: 'smooth' });
  });
  function pickYear(code, current) {
    const c = info(code);
    const now = new Date().getFullYear();
    years = d3.range(now, 1939, -1);
    $('#years-title').textContent = c.name;
    wheel.innerHTML = years.map(y => `<div data-y="${y}">${y}</div>`).join('');
    wheelIdx = -1;
    step('year');
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    const k = Math.max(0, years.indexOf(current || now));
    requestAnimationFrame(() => { wheel.scrollTop = k * IH; markWheel(); });
    return new Promise(r => { yearResolve = r; });
  }
  const hideModal = () => { modal.classList.remove('show'); modal.setAttribute('aria-hidden', 'true'); };
  const closeYears = v => {
    hideModal();
    const r = yearResolve; yearResolve = null;
    r && r(v);
  };
  $('#years-ok').onclick = () => closeYears(years[Math.round(wheel.scrollTop / IH)]);
  $('#years-skip').onclick = () => closeYears(null);
  $('#years-close').onclick = () => (yearResolve ? closeYears(undefined) : hideModal());
  modal.onclick = e => { if (e.target === modal) yearResolve ? closeYears(undefined) : hideModal(); };

  function askPhotos(code) {
    $('#step-shape').innerHTML = shapeSVG(code);
    $('#step-title').textContent = `Ton album : ${info(code).name}`;
    step('photos');
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
  }
  $('#photos-add').onclick = () => { hideModal(); startImport(); };
  $('#photos-later').onclick = hideModal;

  $('#year-row').onclick = async () => {
    const code = sheet.code;
    const y = await pickYear(code, state.years[code]);
    if (y === undefined) return;
    if (y) state.years[code] = y; else delete state.years[code];
    save();
    renderSheetHead();
    renderPassport();
  };

  function openSheet(code) {
    if (!known(code)) return;
    sheet.code = code;
    sheet.photos = [];
    sheet.open = true;
    sheet.openedAt = performance.now();
    $('#hl-shape').innerHTML = shapeSVG(code);
    renderSheetHead();
    const wasOpen = sheetEl.classList.contains('show') && sheet.open;
    sheet.keep = wasOpen;
    sheetEl.getAnimations().forEach(a => a.cancel());
    sheetEl.style.transform = '';
    activeCity = -1;
    $('#city-cards').scrollLeft = 0;
    setPeek(isVisited(code) || (state.cities[code] || []).length > 0);
    sheetEl.classList.add('show');
    $('#scrim').classList.add('show');
    if (!wasOpen) sheetEl.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], { duration: 460, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    plan.select(code);
    renderCities();
    loadAlbum();
    requestAnimationFrame(() => focusArea(code));
  }
  function setPeek(on) {
    sheetEl.classList.toggle('peek', on);
    $('#scrim').classList.toggle('light', on);
  }
  function sheetArea() {
    const sheetTop = window.innerHeight - sheetEl.offsetHeight;
    const off = state.mode === 'globe' ? globe.top() : plan.top();
    return { top: 78, bottom: Math.max(240, sheetTop - off - 8) };
  }
  function focusArea(code) {
    if (!sheet.open || sheet.code !== code) return;
    const area = sheetArea();
    if (sheet.keep) {
      if (state.mode === 'globe') globe.focus(code, false, area);
      else if (GEO.has(code)) plan.panTo(GEO.get(code).center, true);
      return;
    }
    if (state.mode === 'globe') globe.focus(code, true, area);
    else plan.zoomTo(code, area);
  }
  function toggleFull(full) {
    if (!sheet.open) return;
    const h0 = sheetEl.offsetHeight;
    setPeek(!full);
    const h1 = sheetEl.offsetHeight;
    if (h0 !== h1) sheetEl.animate([{ transform: `translateY(${h1 - h0}px)` }, { transform: 'translateY(0)' }], { duration: 380, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    requestAnimationFrame(() => focusArea(sheet.code));
  }
  function closeSheet(keepZoom) {
    if (!sheet.open) return;
    sheet.open = false;
    const from = sheetEl.style.transform || 'translateY(0)';
    sheetEl.style.transform = '';
    $('#scrim').classList.remove('show');
    const a = sheetEl.animate([{ transform: from }, { transform: 'translateY(105%)' }], { duration: 320, easing: 'cubic-bezier(.5, 0, .75, 0)', fill: 'forwards' });
    a.onfinish = () => { if (!sheet.open) sheetEl.classList.remove('show'); a.cancel(); };
    globe.selected = null; globe.dirty = true;
    if (globe.active && !placing) globe.recenter();
    plan.select(null);
    setTimeout(() => { if (!sheet.open) sheet.photos = []; }, 400);
  }
  $('#scrim').onclick = () => { if (performance.now() - (sheet.openedAt || 0) > 450) closeSheet(true); };
  $('#sheet-close').onclick = closeSheet;
  $('#visit-btn').onclick = () => {
    if (navigator.vibrate) navigator.vibrate(12);
    toggleVisit(sheet.code);
    const vb = $('#visit-btn'); vb.classList.remove('pop'); void vb.offsetWidth; vb.classList.add('pop');
    clearTimeout(vb._t); vb._t = setTimeout(() => vb.classList.remove('pop'), 700);
  };

  (() => {
    let y0 = null, dy = 0;
    let raw = 0;
    const start = e => { if (e.target.closest('button')) return; y0 = e.clientY; dy = 0; raw = 0; sheetEl.classList.add('dragging'); e.currentTarget.setPointerCapture(e.pointerId); };
    const move = e => { if (y0 === null) return; raw = e.clientY - y0; dy = Math.max(0, raw); sheetEl.style.transform = `translateY(${dy}px)`; };
    const end = () => {
      if (y0 === null) return;
      y0 = null; sheetEl.classList.remove('dragging');
      const peek = sheetEl.classList.contains('peek');
      if (dy > 90 && peek) return closeSheet();
      const back = sheetEl.style.transform;
      sheetEl.style.transform = '';
      if (Math.abs(raw) < 6) return toggleFull(peek);
      if (raw < -40 && peek) return toggleFull(true);
      if (dy > 90) return toggleFull(false);
      if (back) sheetEl.animate([{ transform: back }, { transform: 'translateY(0)' }], { duration: 260, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    };
    $$('.grab, .sheet-head').forEach(el => {
      el.addEventListener('pointerdown', start);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    });
  })();

  $('#add-photo').onclick = () => startImport();

  /* Import natif (Android) : décodage HEIC/JPEG, redimensionnement et copie des vidéos côté natif */
  async function startImport() {
    const MI = Plugins.MediaImport;
    if (!MI || !NATIVE_FS) return $('#file').click();
    const code = sheet.code;
    const ov = $('#importer');
    const hs = [];
    try {
      hs.push(await MI.addListener('start', d => {
        if (!d.total) return;
        $('#imp-title').textContent = 'Import';
        $('#imp-name').textContent = info(code).name;
        $('#imp-bar').style.width = '0%';
        $('#imp-count').textContent = `0 / ${d.total}`;
        $('#imp-file').textContent = 'Préparation…';
        $('#imp-cancel').disabled = false;
        ov.classList.add('show');
      }));
      hs.push(await MI.addListener('progress', d => {
        $('#imp-count').textContent = `${d.done} / ${d.total}`;
        $('#imp-bar').style.width = `${(d.done / d.total) * 100}%`;
        $('#imp-file').textContent = d.video ? 'Vidéo' : 'Photo';
      }));
    } catch {}
    $('#imp-cancel').onclick = () => { $('#imp-cancel').disabled = true; MI.cancel().catch(() => {}); };
    let res = { items: [], failed: 0 };
    try { res = await MI.pick(); } catch (e) { console.error('import natif', e); }
    hs.forEach(h => h && h.remove && h.remove());
    let ok = 0;
    const pts = [];
    for (const it of res.items || []) {
      try {
        const geo = typeof it.lat === 'number' && typeof it.lon === 'number' ? { lat: it.lat, lon: it.lon } : {};
        if (geo.lat != null) pts.push([geo.lon, geo.lat]);
        await PhotoDB.add({ id: it.id, country: code, date: it.date || Date.now(), file: it.path, ...geo, ...(it.thumb ? { thumbFile: it.thumb } : {}), ...(it.dur ? { dur: it.dur / 1000 } : {}), ...(it.type === 'video' ? { type: 'video', mime: it.mime } : {}) });
        ok++;
      } catch {}
    }
    ov.classList.remove('show');
    photoCounts[code] = (photoCounts[code] || 0) + ok;
    renderPhotoCounts();
    if (ok && !isVisited(code)) setVisited(code, true);
    if (sheet.code === code && sheet.open) loadAlbum();
    const found = await autoCities(code, pts);
    const failed = (res.failed || 0) + ((res.items || []).length - ok);
    if (failed) await ask(`${ok} souvenir${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''}. ${failed} fichier${failed > 1 ? 's' : ''} n'${failed > 1 ? 'ont' : 'a'} pas pu être lu${failed > 1 ? 's' : ''}.`, 'OK', true);
    else if (ok) toast(`${ok} souvenir${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''}${found.length ? ` · ${found.length > 2 ? `${found.length} villes` : found.join(', ')} détectée${found.length > 1 ? 's' : ''}` : ''}`);
  }

  // villes retrouvées grâce au lieu de prise de vue (GPS) des photos
  const geoBox = new Map();
  const inGeo = (c, pt, m = 0) => {
    const g = GEO.get(c);
    if (!g || !g.feats.length) return false;
    let bx = geoBox.get(c);
    if (!bx) geoBox.set(c, bx = g.feats.map(f => d3.geoBounds(f)));
    return bx.some(([[x0, y0], [x1, y1]]) => pt[0] >= x0 - m && pt[0] <= x1 + m && pt[1] >= y0 - m && pt[1] <= y1 + m)
      && (m > 0 || g.feats.some(f => d3.geoContains(f, pt)));
  };
  // île / région / pays où la photo a été prise (l'album sert de repli)
  function regionOf(pt, code) {
    const top = c => (SUBMAP.get(c) || {}).p || c;
    const subsIn = c => SUBS.filter(x => x.p === c);
    const pick = c => subsIn(c).find(x => inGeo(x.c, pt)) || subsIn(c).find(x => inGeo(x.c, pt, 0.06));
    const home = top(code);
    let s = pick(home);
    if (s) return s.c;
    if (inGeo(home, pt)) return code;
    for (const c of COUNTRIES) {
      if (c.c === home || !inGeo(c.c, pt)) continue;
      s = pick(c.c);
      return s ? s.c : c.c;
    }
    return code;
  }
  async function autoCities(code, pts) {
    if (!pts.length) return [];
    const by = new Map();
    pts.forEach(pt => { const r = regionOf(pt, code); (by.get(r) || by.set(r, []).get(r)).push(pt); });
    const added = [], touched = [];
    for (const [rc, list] of by) {
      if (!byCode.has(rc) && !SUBMAP.has(rc)) continue;
      touched.push(rc);
      if (!isVisited(rc)) state.visited[rc] = Date.now();
      const cities = await loadCities(rc);
      const mine = state.cities[rc] || (state.cities[rc] = []);
      list.forEach(([lon, lat]) => {
        let best = null, bs = Infinity;
        for (let i = 0; i < cities.length; i++) {
          const c = cities[i], d = d3.geoDistance([lon, lat], [c[1], c[2]]) * 6371;
          if (d > 20) continue;
          const sc = d + 4 * Math.log10(1 + i);
          if (sc < bs) { bs = sc; best = c; }
        }
        if (!best || mine.some(x => x.n === best[0])) return;
        mine.push({ n: best[0], c: [+best[1].toFixed(4), +best[2].toFixed(4)], d: Date.now(), auto: 1 });
        added.push(best[0]);
      });
      if (!mine.length) delete state.cities[rc];
    }
    if (!touched.length) return [];
    save();
    renderCounters();
    touched.forEach(rc => updateVisitedUI(rc));
    if (touched.includes(sheet.code)) renderCities();
    globe.dirty = true; plan.redraw();
    return added;
  }

  /* ---------- Galerie ---------- */
  const galleryOpen = () => $('#gallery').classList.contains('show');
  const MONTHS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const fmtDur = sec => { sec = Math.round(sec || 0); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  const thumbQueue = [];
  let thumbBusy = false;
  function makeThumb(src, video) {
    return new Promise(res => {
      const done = (el, dur) => {
        try {
          const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
          if (!w || !h) return res(null);
          const sc = 360 / Math.min(w, h);
          const cv = document.createElement('canvas');
          cv.width = Math.round(w * Math.min(1, sc)); cv.height = Math.round(h * Math.min(1, sc));
          cv.getContext('2d').drawImage(el, 0, 0, cv.width, cv.height);
          const data = cv.toDataURL('image/jpeg', 0.72);
          cv.width = cv.height = 0;
          res({ data, dur });
        } catch { res(null); }
      };
      if (video) {
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto';
        const t = setTimeout(() => { v.removeAttribute('src'); v.load(); res(null); }, 12000);
        v.onloadeddata = () => { v.currentTime = Math.min(0.4, (v.duration || 1) / 3); };
        v.onseeked = () => { clearTimeout(t); done(v, v.duration); v.removeAttribute('src'); v.load(); };
        v.onerror = () => { clearTimeout(t); res(null); };
        v.src = src;
      } else {
        const i = new Image();
        i.onload = () => done(i);
        i.onerror = () => res(null);
        i.src = src;
      }
    });
  }
  async function thumbSrc(p) {
    if (p.thumbData) return p.thumbData;
    if (p.thumbFile && NATIVE_FS) {
      const { uri } = await FSP.getUri({ path: p.thumbFile, directory: 'DATA' });
      return window.Capacitor.convertFileSrc(uri);
    }
    return null;
  }
  /* miniature de vidéo absente ou vide (fréquent avec les vidéos iPhone) : refaite par Android */
  async function mendThumb(p) {
    if (p.type !== 'video' || !NATIVE_FS || !Plugins.MediaImport) return false;
    const r = await Plugins.MediaImport.thumb({ file: p.file, thumb: p.thumbFile || '' }).catch(() => null);
    if (!r || !r.thumb) return false;
    if (r.thumb !== p.thumbFile) { p.thumbFile = r.thumb; if (r.dur) p.dur = r.dur / 1000; await PhotoDB.add(p); }
    return true;
  }
  setTimeout(async () => { if (NATIVE_FS) for (const p of await PhotoDB.all().catch(() => [])) if (p.type === 'video' && p.file) await mendThumb(p).catch(() => {}); }, 6000);
  function queueThumb(p, cb) {
    thumbQueue.push([p, cb]);
    if (!thumbBusy) pumpThumbs();
  }
  async function pumpThumbs() {
    thumbBusy = true;
    while (thumbQueue.length) {
      const [p, cb] = thumbQueue.shift();
      if (p.thumbData) { cb(p.thumbData); continue; }
      let src;
      try { src = await photoSrc(p); } catch { continue; }
      const r = await makeThumb(src, p.type === 'video');
      if (src.startsWith('blob:')) URL.revokeObjectURL(src);
      if (r) {
        p.thumbData = r.data;
        if (r.dur) p.dur = r.dur;
        PhotoDB.add(p).catch(() => {});
        cb(r.data);
      }
    }
    thumbBusy = false;
  }
  async function fillThumb(el, p) {
    const put = (u, last) => {
      el.insertAdjacentHTML('afterbegin', `<img src="${u}" alt="" decoding="async">`);
      const im = el.firstElementChild;
      im.onerror = () => { im.remove(); if (last !== true) mend(); };
      const b = el.querySelector('.dur');
      if (b && p.dur) b.textContent = fmtDur(p.dur);
    };
    const mend = async () => { delete p.thumbData; if (await mendThumb(p)) put(await thumbSrc(p), true); else queueThumb(p, x => put(x, true)); };
    const u = await thumbSrc(p).catch(() => null);
    if (u) put(u); else mend();
  }
  async function renderGallery() {
    const list = sheet.photos;
    $('#gal-name').textContent = info(sheet.code).name;
    $('#gal-count').textContent = $('#album-count').textContent;
    let html = '', last = '';
    list.forEach((p, i) => {
      const d = new Date(p.date), key = `${MONTHS_FR[d.getMonth()]} ${d.getFullYear()}`;
      if (key !== last) {
        if (last) html += '</div>';
        const n = list.filter(q => { const e = new Date(q.date); return e.getMonth() === d.getMonth() && e.getFullYear() === d.getFullYear(); }).length;
        html += `<div class="gal-month"><b>${key.charAt(0).toUpperCase() + key.slice(1)}</b><small>${n} élément${n > 1 ? 's' : ''}</small></div><div class="gal-grid">`;
        last = key;
      }
      html += `<button class="gal-item${p.type === 'video' ? ' video' : ''}" data-gi="${i}">${p.type === 'video' ? `<span class="dur">${p.dur ? fmtDur(p.dur) : ''}</span>` : ''}${p.fav ? '<span class="fav">♥</span>' : ''}</button>`;
    });
    if (last) html += '</div>';
    $('#gal-grid').innerHTML = html || '<p class="empty">Album vide</p>';
    list.forEach((p, i) => { const el = $(`#gal-grid [data-gi="${i}"]`); if (el) fillThumb(el, p); });
  }
  function openGallery() {
    $('#gallery').classList.add('show');
    $('#gallery').setAttribute('aria-hidden', 'false');
    $('#gal-scroll').scrollTop = 0;
    renderGallery();
  }
  function closeGallery() {
    $('#gallery').classList.remove('show');
    $('#gallery').setAttribute('aria-hidden', 'true');
    setTimeout(() => { if (!galleryOpen()) $('#gal-grid').innerHTML = ''; }, 300);
  }
  $('#open-gallery').onclick = openGallery;
  $('#gal-close').onclick = closeGallery;
  $('#gal-add').onclick = () => startImport();
  // ouverture au relâchement du doigt (plus fiable qu'un « click » juste après avoir fermé une photo)
  (() => {
    const grid = $('#gal-grid');
    let down = null;
    grid.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now(), el: e.target.closest('[data-gi]') }; });
    grid.addEventListener('pointerup', e => {
      const d = down; down = null;
      if (!d || !d.el || pv.open) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || performance.now() - d.t > 600) return;
      e.preventDefault();
      openPhoto(+d.el.dataset.gi);
    });
    grid.addEventListener('pointercancel', () => { down = null; });
  })();

  /* ---------- Visionneuse façon pellicule (zoom, glisser, partager) ---------- */
  const pv = { open: false, i: 0, urls: {}, scale: 1, tx: 0, ty: 0 };
  const pvEl = $('#pviewer'), pvTrack = $('#pv-track');
  const pvOpen = () => pv.open;
  async function pvUrl(p) {
    if (!pv.urls[p.id]) pv.urls[p.id] = await photoSrc(p);
    return pv.urls[p.id];
  }
  function openPhoto(i) {
    pv.open = true;
    pvEl.style.display = '';
    pvEl.classList.remove('chrome-off');
    pvEl.classList.add('show');
    pvEl.setAttribute('aria-hidden', 'false');
    pvGo(i, false);
  }
  function closePhoto() {
    pv.open = false;
    stripFor = null;
    sheet.openedAt = performance.now();
    pvEl.classList.remove('show');
    pvEl.setAttribute('aria-hidden', 'true');
    $$('video', pvTrack).forEach(v => v.pause());
    setTimeout(() => {
      if (pv.open) return;
      pvEl.style.display = 'none';
      pvTrack.innerHTML = '';
      Object.values(pv.urls).forEach(u => u.startsWith('blob:') && URL.revokeObjectURL(u));
      pv.urls = {};
    }, 300);
  }
  async function pvSlide(k) {
    const p = sheet.photos[k];
    const d = document.createElement('div');
    d.className = 'pv-slide';
    d.dataset.k = k;
    if (!p) return d;
    const u = await pvUrl(p).catch(() => '');
    const poster = p.thumbData || 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    d.innerHTML = p.type === 'video'
      ? `<video src="${u}" playsinline preload="auto" poster="${poster}"></video>`
      : `<img src="${u}" alt="" draggable="false">`;
    return d;
  }
  async function pvGo(i, animate = true) {
    const n = sheet.photos.length;
    if (!n) return closePhoto();
    pv.i = Math.max(0, Math.min(n - 1, i));
    pvReset();
    const slides = await Promise.all([pv.i - 1, pv.i, pv.i + 1].map(pvSlide));
    if (!pv.open) return;
    $$('video', pvTrack).forEach(v => v.pause());
    pvTrack.innerHTML = '';
    slides.forEach(s => pvTrack.appendChild(s));
    pvTrack.style.transition = 'none';
    pvTrack.style.transform = 'translateX(-100vw)';
    const p = sheet.photos[pv.i];
    const d = new Date(p.date);
    $('#pv-date').textContent = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    $('#pv-time').textContent = `${info(sheet.code).name} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    $('#pv-fav').classList.toggle('on', !!p.fav);
    const v = curMedia();
    if (v && v.tagName === 'VIDEO') {
      pvEl.classList.add('chrome-off');
      v.controls = false;
      v.onended = () => { pvEl.classList.remove('chrome-off'); v.controls = true; };
      v.muted = false; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    }
    pvStrip();
  }
  const curMedia = () => pvTrack.children[1] && pvTrack.children[1].firstElementChild;
  let stripFor = null;
  function pvStrip() {
    const st = $('#pv-strip');
    if (stripFor !== sheet.photos) {
      stripFor = sheet.photos;
      st.innerHTML = sheet.photos.map((p, k) => `<button data-sk="${k}"></button>`).join('');
      sheet.photos.forEach((p, k) => {
        const el = st.children[k];
        thumbSrc(p).then(u => { if (u) el.style.backgroundImage = `url("${u}")`; else queueThumb(p, x => { el.style.backgroundImage = `url("${x}")`; }); }).catch(() => {});
      });
    }
    pvStripSel(pv.i);
  }
  function pvStripSel(k) {
    const st = $('#pv-strip');
    $$('button', st).forEach((b, n) => b.classList.toggle('on', n === k));
    const cur = st.children[k];
    if (cur) st.scrollTo({ left: cur.offsetLeft - st.clientWidth / 2 + 23, behavior: 'smooth' });
  }
  $('#pv-strip').addEventListener('click', e => { const b = e.target.closest('[data-sk]'); if (b) pvGo(+b.dataset.sk); });
  $('#pv-fav').onclick = async () => {
    const p = sheet.photos[pv.i];
    if (!p) return;
    p.fav = !p.fav;
    $('#pv-fav').classList.toggle('on', p.fav);
    if (navigator.vibrate) navigator.vibrate(8);
    await PhotoDB.add(p).catch(() => {});
    if (galleryOpen()) { const el = $(`#gal-grid [data-gi="${pv.i}"]`); if (el) { const f = el.querySelector('.fav'); if (p.fav && !f) el.insertAdjacentHTML('beforeend', '<span class="fav">♥</span>'); if (!p.fav && f) f.remove(); } }
  };
  function pvApply(anim) {
    const m = curMedia();
    if (!m || m.tagName !== 'IMG') return;
    m.style.transition = anim ? 'transform .25s cubic-bezier(.2,.8,.2,1)' : 'none';
    m.style.transform = `translate(${pv.tx}px, ${pv.ty}px) scale(${pv.scale})`;
  }
  function pvReset() { pv.scale = 1; pv.tx = 0; pv.ty = 0; pvApply(true); }
  (() => {
    const pts = new Map();
    let g = null, lastTap = 0;
    pvTrack.addEventListener('pointerdown', e => {
      if (e.target.tagName === 'VIDEO' && e.target.controls && e.clientY > e.target.getBoundingClientRect().bottom - 60) return;
      pvTrack.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) g = { mode: null, x0: e.clientX, y0: e.clientY, tx0: pv.tx, ty0: pv.ty, t: performance.now(), moved: false };
      else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        g = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), s0: pv.scale, tx0: pv.tx, ty0: pv.ty, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      }
    });
    pvTrack.addEventListener('pointermove', e => {
      const q = pts.get(e.pointerId);
      if (!q || !g) return;
      q.x = e.clientX; q.y = e.clientY;
      if (g.mode === 'pinch' && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const ns = Math.max(1, Math.min(6, g.s0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0));
        const W = window.innerWidth / 2, H = window.innerHeight / 2;
        pv.tx = (g.cx - W) - (g.cx - W - g.tx0) * ns / g.s0;
        pv.ty = (g.cy - H) - (g.cy - H - g.ty0) * ns / g.s0;
        pv.scale = ns;
        pvApply(false);
        return;
      }
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.mode && Math.hypot(dx, dy) > 8) g.mode = pv.scale > 1.02 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'down';
      if (g.mode) g.moved = true;
      if (g.mode === 'pan') { pv.tx = g.tx0 + dx; pv.ty = g.ty0 + dy; pvApply(false); }
      else if (g.mode === 'swipe') {
        const edge = (pv.i === 0 && dx > 0) || (pv.i === sheet.photos.length - 1 && dx < 0);
        pvTrack.style.transition = 'none';
        pvTrack.style.transform = `translateX(calc(-100vw + ${dx * (edge ? 0.3 : 1)}px))`;
      } else if (g.mode === 'down' && dy > 0) {
        pvEl.style.setProperty('--pull', Math.min(1, dy / 400));
        pvTrack.style.transform = `translateX(-100vw) translateY(${dy}px) scale(${1 - Math.min(0.25, dy / 1600)})`;
      }
    });
    const end = e => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (!g) return;
      if (g.mode === 'pinch') {
        if (pts.size === 0) { if (pv.scale < 1.05) pvReset(); g = null; }
        else { const [q] = [...pts.values()]; g = { mode: 'pan', x0: q.x, y0: q.y, tx0: pv.tx, ty0: pv.ty, moved: true }; }
        return;
      }
      if (pts.size) return;
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0, W = window.innerWidth;
      if (g.mode === 'swipe') {
        pvTrack.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1)';
        const dir = dx < -W * 0.18 && pv.i < sheet.photos.length - 1 ? 1 : dx > W * 0.18 && pv.i > 0 ? -1 : 0;
        pvTrack.style.transform = `translateX(${-100 - dir * 100}vw)`;
        if (dir) { pvStripSel(pv.i + dir); setTimeout(() => pvGo(pv.i + dir), 280); }
      } else if (g.mode === 'down') {
        pvEl.style.removeProperty('--pull');
        if (dy > 120) closePhoto();
        else { pvTrack.style.transition = 'transform .25s cubic-bezier(.2,.8,.2,1)'; pvTrack.style.transform = 'translateX(-100vw)'; }
      } else if (!g.moved) {
        const now = performance.now();
        if (now - lastTap < 300) {
          lastTap = 0;
          if (pv.scale > 1.02) pvReset();
          else {
            const s2 = 2.6, Wc = W / 2, Hc = window.innerHeight / 2;
            pv.tx = (Wc - e.clientX) * (s2 - 1); pv.ty = (Hc - e.clientY) * (s2 - 1); pv.scale = s2; pvApply(true);
          }
        } else {
          lastTap = now;
          setTimeout(() => {
            if (lastTap !== now) return;
            const off = pvEl.classList.toggle('chrome-off');
            const v = curMedia();
            if (v && v.tagName === 'VIDEO') v.controls = !off;
          }, 300);
        }
      }
      g = null;
    };
    pvTrack.addEventListener('pointerup', end);
    pvTrack.addEventListener('pointercancel', end);
  })();
  $('#pv-close').onclick = closePhoto;
  $('#pv-story').onclick = () => { const i = pv.i; closePhoto(); setTimeout(() => openViewer(i), 200); };
  $('#pv-share').onclick = async () => {
    const p = sheet.photos[pv.i];
    if (!p) return;
    try {
      if (p.file && Plugins.Share) {
        const { uri } = await FSP.getUri({ path: p.file, directory: 'DATA' });
        await Plugins.Share.share({ files: [uri], dialogTitle: 'Partager' });
      } else if (navigator.share && p.blob) {
        await navigator.share({ files: [new File([p.blob], p.type === 'video' ? 'video.mp4' : 'photo.jpg', { type: p.blob.type })] });
      } else toast('Partage indisponible');
    } catch (e) {
      if (!(p.file && Plugins.Share) && !/cancel|abort/i.test(String(e && (e.message || e.name)))) toast('Partage impossible');
    }
  };
  $('#pv-delete').onclick = async () => {
    const p = sheet.photos[pv.i];
    if (!p || !await ask('Supprimer ce souvenir ?', 'Supprimer')) return;
    try { await deletePhoto(p); } catch { return toast('Suppression impossible'); }
    photoCounts[sheet.code] = Math.max(0, (photoCounts[sheet.code] || 1) - 1);
    renderPhotoCounts();
    const i = pv.i;
    await loadAlbum();
    if (!sheet.photos.length) return closePhoto();
    pvGo(Math.min(i, sheet.photos.length - 1), false);
  };
  $('#album-clear').onclick = async () => {
    const code = sheet.code, list = sheet.photos.slice();
    if (!list.length) return;
    if (!await ask(`Supprimer tout l'album de ${info(code).name} (${list.length} souvenir${list.length > 1 ? 's' : ''}) ? Cette action est définitive.`, 'Tout supprimer')) return;
    let ok = 0;
    for (const p of list) { try { await deletePhoto(p); ok++; } catch {} }
    photoCounts[code] = Math.max(0, (photoCounts[code] || 0) - ok);
    renderPhotoCounts();
    await loadAlbum();
    toast(ok === list.length ? 'Album supprimé' : `${list.length - ok} souvenir(s) n'ont pas pu être supprimés`);
  };
  $('#hl-open').onclick = () => (sheet.photos.length ? openViewer(0) : startImport());

  let heicLib = null;
  const loadHeic = () => heicLib || (heicLib = new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = 'vendor/heic-to.js';
    sc.onload = () => (window.HeicTo ? res(window.HeicTo) : rej(new Error('heic')));
    sc.onerror = () => { heicLib = null; rej(new Error('heic')); };
    document.head.appendChild(sc);
  }));
  const isHeicFile = f => /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name || '');
  async function decode(file) {
    if (isHeicFile(file)) {
      const H = await loadHeic();
      return await (H.heicTo || H)({ blob: file, type: 'bitmap' });
    }
    // décodage directement réduit (évite de charger 50/200 Mpx en mémoire)
    if (file.size > 3 * 1048576) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth: 2048, resizeQuality: 'high' }); }
      catch {}
    }
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch {
      return new Promise((res, rej) => {
        const i = new Image(), u = URL.createObjectURL(file);
        i.onload = () => { URL.revokeObjectURL(u); res(i); };
        i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('image')); };
        i.src = u;
      });
    }
  }
  function encode(src, max, q) {
    const w = src.width, h = src.height, sc = Math.min(1, max / Math.max(w, h));
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * sc); cv.height = Math.round(h * sc);
    cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height);
    return new Promise((res, rej) => cv.toBlob(b => { cv.width = cv.height = 0; b ? res(b) : rej(new Error('encode')); }, 'image/jpeg', q));
  }

  const FSP = Plugins.Filesystem;
  const NATIVE_FS = !!(FSP && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const blobToB64 = async blob => (await toDataURL(blob)).split(',')[1];
  const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  async function storePhoto(code, blob, date, id = newId()) {
    const rec = { id, country: code, date: date || Date.now() };
    if (NATIVE_FS) {
      rec.file = `photos/${id}.jpg`;
      await FSP.writeFile({ path: rec.file, data: await blobToB64(blob), directory: 'DATA', recursive: true });
    } else rec.blob = blob;
    await PhotoDB.add(rec);
  }
  async function storeVideo(code, file, date) {
    const id = newId();
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const rec = { id, country: code, date: date || Date.now(), type: 'video', mime: file.type || 'video/mp4' };
    if (NATIVE_FS) {
      rec.file = `photos/${id}.${ext}`;
      const CH = 3 * 1024 * 1024;
      for (let o = 0; o < file.size; o += CH) {
        const data = await blobToB64(file.slice(o, Math.min(file.size, o + CH)));
        const opt = { path: rec.file, data, directory: 'DATA', recursive: true };
        await (o === 0 ? FSP.writeFile(opt) : FSP.appendFile(opt));
      }
    } else rec.blob = file;
    await PhotoDB.add(rec);
  }
  async function photoSrc(p) {
    if (p.file) { const { uri } = await FSP.getUri({ path: p.file, directory: 'DATA' }); return window.Capacitor.convertFileSrc(uri); }
    return URL.createObjectURL(p.blob);
  }
  async function photoDataURL(p) {
    if (p.file) { const r = await FSP.readFile({ path: p.file, directory: 'DATA' }); return 'data:image/jpeg;base64,' + r.data; }
    return toDataURL(p.blob);
  }
  async function deletePhoto(p) {
    await PhotoDB.remove(p.id);
    if (p.file) { try { await FSP.deleteFile({ path: p.file, directory: 'DATA' }); } catch {} }
    if (p.thumbFile) { try { await FSP.deleteFile({ path: p.thumbFile, directory: 'DATA' }); } catch {} }
  }
  async function migratePhotos() {
    const legacy = { 'ES-CN': 'ES', 'ES-IB': 'ES', 'PT-20': 'PT' };
    const ids = await PhotoDB.keys();
    for (const id of ids) {
      const p = await PhotoDB.get(id);
      if (!p) continue;
      const country = legacy[p.country] || p.country;
      if (NATIVE_FS && p.blob && !p.file) {
        try {
          const file = `photos/${p.id}.jpg`;
          await FSP.writeFile({ path: file, data: await blobToB64(p.blob), directory: 'DATA', recursive: true });
          await PhotoDB.add({ id: p.id, country, date: p.date, file });
        } catch { return; }
      } else if (country !== p.country) await PhotoDB.add({ ...p, country });
    }
  }

  $('#file').addEventListener('change', async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const code = sheet.code;
    const ov = $('#importer');
    $('#imp-name').textContent = info(code).name;
    $('#imp-bar').style.width = '0%';
    ov.classList.add('show');
    let ok = 0, cancel = false;
    const fails = { format: 0, espace: 0, autre: 0 };
    $('#imp-cancel').onclick = () => { cancel = true; $('#imp-cancel').disabled = true; };
    $('#imp-cancel').disabled = false;
    const isHeic = f => /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);
    for (let k = 0; k < files.length && !cancel; k++) {
      const f = files[k];
      $('#imp-count').textContent = `${k + 1} / ${files.length}`;
      $('#imp-file').textContent = (f.type || '').startsWith('video/') ? `Vidéo · ${(f.size / 1048576).toFixed(0)} Mo` : 'Photo';
      try {
        const when = f.lastModified && f.lastModified < Date.now() + 864e5 ? f.lastModified : Date.now();
        if ((f.type || '').startsWith('video/')) await storeVideo(code, f, when);
        else {
          if (isHeicFile(f)) $('#imp-file').textContent = 'Photo HEIC · conversion…';
          let src;
          try { src = await decode(f); } catch (err) { err.kind = 'format'; throw err; }
          const blob = await encode(src, 2048, 0.85);
          if (src.close) src.close();
          await storePhoto(code, blob, when);
        }
        ok++;
      } catch (err) {
        console.error('import', f.name, f.type, err);
        if (err && err.kind === 'format' || isHeic(f)) fails.format++;
        else if (/quota|space|disk|ENOSPC|full/i.test(String(err && (err.message || err.name)))) fails.espace++;
        else fails.autre++;
      }
      $('#imp-bar').style.width = `${((k + 1) / files.length) * 100}%`;
      await new Promise(r => setTimeout(r, 0));
    }
    ov.classList.remove('show');
    photoCounts[code] = (photoCounts[code] || 0) + ok;
    renderPhotoCounts();
    if (ok && !isVisited(code)) setVisited(code, true);
    if (sheet.code === code && sheet.open) loadAlbum();
    const failed = fails.format + fails.espace + fails.autre;
    if (failed) {
      const why = [fails.format && `${fails.format} dans un format non lisible (HEIC ou autre)`, fails.espace && `${fails.espace} par manque d'espace`, fails.autre && `${fails.autre} pour une autre raison`].filter(Boolean).join(', ');
      await ask(`${ok} souvenir${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''}. ${failed} n'ont pas pu être ajoutés : ${why}.`, 'OK', true);
    } else if (ok) toast(`${ok} souvenir${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''}`);
  });

  /* ---------- Villes ---------- */
  function renderCities() {
    if (sheet.code) renderSheetHead();
    const list = state.cities[sheet.code] || [];
    const n = list.length;
    $('#city-cards').innerHTML = (n ? '' : '<p class="sec-empty">Aucune ville pour l\'instant</p>')
      + list.map((c, i) =>
      `<span class="chip${i === activeCity ? ' on' : ''}" data-ci="${i}"><button><i></i>${esc(c.n)}</button><button class="x" data-del="${i}" aria-label="Retirer ${esc(c.n)}">×</button></span>`).join('');
  }
  $('#city-add').onclick = () => openCityPick(sheet.code);
  $('#sheet-expand').onclick = () => toggleFull(sheetEl.classList.contains('peek'));
  function goCity(i, scroll) {
    const list = state.cities[sheet.code] || [];
    if (!list[i]) return;
    activeCity = i;
    $$('#city-cards [data-ci]').forEach(el => el.classList.toggle('on', +el.dataset.ci === i));
    if (scroll) $(`#city-cards [data-ci="${i}"]`).scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    if (state.mode === 'globe') globe.flyTo(list[i].c, Math.max(4, globe.zoom ? globe.zoom() : 4));
    else plan.panTo(list[i].c);
    globe.dirty = true; plan.redraw();
  }
  $('#city-cards').addEventListener('click', async e => {
    const code = sheet.code, list = state.cities[code] || [];
    const d = e.target.closest('[data-del]');
    if (d) {
      const c = list[+d.dataset.del];
      if (!await ask(`Retirer ${c.n} de tes villes ?`, 'Retirer')) return;
      list.splice(+d.dataset.del, 1);
      if (!list.length) delete state.cities[code];
      activeCity = -1;
      save(); renderCities(); globe.dirty = true; plan.redraw();
      return;
    }
    const b = e.target.closest('[data-ci]');
    if (b) goCity(+b.dataset.ci, true);
  });
  const cityCache = {};
  async function loadCities(code) {
    const sub = SUBMAP.get(code);
    const tryLoad = async cc => {
      if (cityCache[cc]) return cityCache[cc];
      try { const r = await fetch(`data/cities/${cc.toUpperCase()}.json`); if (!r.ok) throw 0; return (cityCache[cc] = await r.json()); }
      catch { return null; }
    };
    if (!sub) return (await tryLoad(code)) || [];
    const own = sub.f && sub.f.toUpperCase() !== sub.p ? await tryLoad(sub.f) : null;
    if (own) return own;
    const all = (await tryLoad(sub.p)) || [];
    const geo = GEO.get(code);
    if (!geo) return [];
    const b = geo.feats.map(f => d3.geoBounds(f));
    return all.filter(([, x, y]) => b.some(([[x0, y0], [x1, y1]]) => x >= x0 - 0.05 && x <= x1 + 0.05 && y >= y0 - 0.05 && y <= y1 + 0.05));
  }
  let pickCode = null, pickList = [];
  async function openCityPick(code) {
    pickCode = code;
    $('#city-title').textContent = info(code).name;
    $('#city-search').value = '';
    $('#city-results').innerHTML = '<li class="empty">Chargement…</li>';
    $('#citypick').classList.add('show');
    pickList = await loadCities(code);
    renderCityResults();
  }
  const closeCityPick = () => { $('#citypick').classList.remove('show'); $('#city-search').blur(); };
  // recherche aussi dans les noms alternatifs (ex. « Cologne » trouve Köln)
  function findCities(list, raw) {
    const q = norm(raw);
    if (!q) return list.slice(0, 40).map(c => [c, null]);
    const a = [], b = [], d = [];
    for (const c of list) {
      const n = norm(c[0]);
      if (n.startsWith(q)) { a.push([c, null]); if (a.length >= 60) break; continue; }
      const al = (c[3] || []).find(x => norm(x).startsWith(q));
      if (al) b.push([c, al]);
      else if (n.includes(q)) d.push([c, null]);
      else { const ai = (c[3] || []).find(x => norm(x).includes(q)); if (ai) d.push([c, ai]); }
    }
    return a.concat(b, d).slice(0, 60);
  }
  function renderCityResults() {
    const raw = $('#city-search').value.trim();
    const have = new Set((state.cities[pickCode] || []).map(c => c.n));
    let res = findCities(pickList, raw);
    res = res.map(([c, alt]) => [c[0], c[1], c[2], alt]);
    $('#city-results').innerHTML = res.map((c, i) =>
      `<li><button data-pick="${i}"${have.has(c[0]) ? ' class="on"' : ''}><span>${esc(c[0])}${c[3] ? ` <em>${esc(c[3])}</em>` : ''}</span>${have.has(c[0]) ? CHECK : ''}</button></li>`).join('')
      + (raw ? `<li><button class="place" data-place="1"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg><span>Placer « ${esc(raw)} » sur la carte</span></button></li>` : '')
      + (!res.length && !raw ? '<li class="empty">Aucune ville en base pour ce lieu. Tape un nom pour la placer sur la carte.</li>' : '');
    $('#city-results').dataset.res = JSON.stringify(res.map(c => [c[0], c[1], c[2]]));
  }
  let cityTimer;
  $('#city-search').addEventListener('input', () => { clearTimeout(cityTimer); cityTimer = setTimeout(renderCityResults, 90); });
  $('#city-close').onclick = closeCityPick;
  function addCity(code, n, ll) {
    const list = state.cities[code] || (state.cities[code] = []);
    if (list.some(c => c.n === n)) return toast(`${n} est déjà dans tes villes`);
    list.push({ n, c: [+ll[0].toFixed(4), +ll[1].toFixed(4)], d: Date.now() });
    if (!isVisited(code)) state.visited[code] = Date.now();
    save();
    renderCounters();
    updateVisitedUI(code);
    if (sheet.code === code) renderCities();
    globe.dirty = true; plan.redraw();
    toast(`${n} ajoutée`);
  }
  $('#city-results').addEventListener('click', e => {
    const b = e.target.closest('[data-pick]');
    if (b) {
      const c = JSON.parse($('#city-results').dataset.res || '[]')[+b.dataset.pick];
      if (!c) return;
      addCity(pickCode, c[0], [c[1], c[2]]);
      closeCityPick();
      if (sheet.open && sheet.code === pickCode) { setPeek(true); requestAnimationFrame(() => { focusArea(pickCode); goCity((state.cities[pickCode] || []).length - 1, true); }); }
      return;
    }
    if (e.target.closest('[data-place]')) startPlacing(pickCode, $('#city-search').value.trim());
  });

  let placing = null;
  function startPlacing(code, name) {
    placing = { code, name };
    closeCityPick();
    sheetEl.classList.remove('show');
    $('#scrim').classList.remove('show');
    $('#place-name').textContent = name;
    $('#placebar').classList.add('show');
  }
  function stopPlacing() {
    const p = placing;
    placing = null;
    $('#placebar').classList.remove('show');
    if (p && sheet.open && sheet.code === p.code) {
      sheetEl.classList.add('show');
      $('#scrim').classList.add('show');
      sheet.openedAt = performance.now();
    }
  }
  function placeAt(ll) {
    if (!placing || !ll) return;
    addCity(placing.code, placing.name, ll);
    stopPlacing();
  }
  $('#place-cancel').onclick = stopPlacing;

  /* ---------- Visionneuse (stories) ---------- */
  const DUR = 5000;
  const story = { open: false, i: 0, urls: {}, t0: 0, elapsed: 0, paused: true, ready: false };
  const sImg = $('#story-img');
  const sVid = $('#story-video');
  function openViewer(i) {
    story.open = true;
    buildBars();
    $('#story-shape').innerHTML = shapeSVG(sheet.code);
    $('#story-name').textContent = info(sheet.code).name;
    $('#viewer').classList.add('show');
    $('#viewer').setAttribute('aria-hidden', 'false');
    goStory(i);
    requestAnimationFrame(storyLoop);
  }
  const urlFor = async i => {
    const p = sheet.photos[i];
    if (!p) return null;
    if (!story.urls[p.id]) story.urls[p.id] = await photoSrc(p);
    return story.urls[p.id];
  };
  function goStory(i) {
    const n = sheet.photos.length;
    if (i >= n) return closeViewer();
    story.i = Math.max(0, i);
    story.elapsed = 0; story.paused = false; story.ready = false;
    const p = sheet.photos[story.i];
    const isVid = p.type === 'video';
    story.video = isVid;
    sVid.pause();
    sVid.hidden = !isVid; sImg.hidden = isVid;
    sImg.onload = () => { story.ready = true; story.t0 = performance.now(); };
    const token = story.token = (story.token || 0) + 1;
    urlFor(story.i).then(u => {
      if (!u || token !== story.token) return;
      if (isVid) {
        sImg.removeAttribute('src');
        sVid.classList.add('wait');
        sVid.onplaying = sVid.onloadeddata = () => sVid.classList.remove('wait');
        sVid.src = u;
        sVid.onloadedmetadata = () => { story.ready = true; };
        sVid.muted = false;
        sVid.play().catch(() => { sVid.muted = true; sVid.play().catch(() => {}); });
      } else { sVid.removeAttribute('src'); sImg.src = u; }
    }).catch(() => {});
    const nx = sheet.photos[story.i + 1];
    if (nx && nx.type !== 'video') urlFor(story.i + 1).then(u => { if (u) new Image().src = u; }).catch(() => {});
    $('#story-date').textContent = new Date(p.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    if (sheet.photos.length > MANY) setBar(0);
    else $$('#story-bars b').forEach((b, k) => { b.style.width = k < story.i ? '100%' : '0%'; });
  }
  function progress() {
    if (!story.ready) return 0;
    return story.elapsed + (story.paused ? 0 : performance.now() - story.t0);
  }
  const MANY = 15;
  function buildBars() {
    const n = sheet.photos.length;
    $('#story-bars').classList.toggle('one', n > MANY);
    $('#story-bars').innerHTML = n > MANY ? '<i><b></b></i><span id="story-num"></span>' : sheet.photos.map(() => '<i><b></b></i>').join('');
  }
  function setBar(k) {
    const n = sheet.photos.length;
    if (n > MANY) {
      $('#story-bars b').style.width = ((story.i + k) / n) * 100 + '%';
      $('#story-num').textContent = `${story.i + 1} / ${n}`;
    } else {
      const bar = $$('#story-bars b')[story.i];
      if (bar) bar.style.width = k * 100 + '%';
    }
  }
  function storyLoop() {
    if (!story.open) return;
    const k = story.video
      ? (story.ready && sVid.duration ? Math.min(1, sVid.currentTime / sVid.duration) : 0) + (sVid.ended ? 1 : 0)
      : Math.min(1, progress() / DUR);
    setBar(k);
    if (k >= 1) goStory(story.i + 1);
    requestAnimationFrame(storyLoop);
  }
  const pause = () => { if (!story.paused) { story.elapsed = progress(); story.paused = true; if (story.video) sVid.pause(); } };
  const resume = () => { if (story.paused) { story.paused = false; story.t0 = performance.now(); if (story.video) sVid.play().catch(() => {}); } };
  function closeViewer() {
    story.open = false;
    sheet.openedAt = performance.now();
    sVid.pause();
    $('#viewer').classList.remove('show');
    $('#viewer').setAttribute('aria-hidden', 'true');
    $('#viewer').style.transform = '';
    setTimeout(() => {
      if (story.open) return;
      Object.values(story.urls).forEach(u => u.startsWith('blob:') && URL.revokeObjectURL(u));
      story.urls = {}; sImg.removeAttribute('src'); sVid.removeAttribute('src'); sVid.load();
    }, 300);
  }
  $('#viewer-close').onclick = closeViewer;
  $('#viewer-delete').onclick = async () => {
    pause();
    if (!await ask('Supprimer cette photo de l\'album ?', 'Supprimer')) return resume();
    const p = sheet.photos[story.i];
    try { await deletePhoto(p); } catch { resume(); return toast('Suppression impossible'); }
    if (story.urls[p.id]) { if (story.urls[p.id].startsWith('blob:')) URL.revokeObjectURL(story.urls[p.id]); delete story.urls[p.id]; }
    photoCounts[sheet.code] = Math.max(0, (photoCounts[sheet.code] || 1) - 1);
    renderPhotoCounts();
    const i = story.i;
    await loadAlbum();
    if (!sheet.photos.length) return closeViewer();
    buildBars();
    goStory(Math.min(i, sheet.photos.length - 1));
  };
  (() => {
    const tap = $('#story-tap');
    let g = null;
    tap.addEventListener('pointerdown', e => {
      tap.setPointerCapture(e.pointerId);
      g = { x: e.clientX, y: e.clientY, t: performance.now(), dy: 0 };
      pause();
    });
    tap.addEventListener('pointermove', e => {
      if (!g) return;
      g.dy = Math.max(0, e.clientY - g.y);
      if (g.dy > 10) $('#viewer').style.transform = `translateY(${g.dy}px) scale(${1 - g.dy / 2000})`;
    });
    const end = e => {
      if (!g) return;
      const quick = performance.now() - g.t < 250 && Math.abs(e.clientX - g.x) < 12 && g.dy < 12;
      const dy = g.dy;
      g = null;
      $('#viewer').style.transform = '';
      if (dy > 110) return closeViewer();
      if (quick) return goStory(e.clientX < window.innerWidth / 3 ? story.i - 1 : story.i + 1);
      resume();
    };
    tap.addEventListener('pointerup', end);
    tap.addEventListener('pointercancel', end);
  })();

  /* ---------- Réglages ---------- */
  function renderSettings() {
    $$('#colors-card .crow2').forEach(b => {
      const c = state[b.dataset.k] || '#ffffff';
      b.querySelector('i').style.background = c;
      b.querySelector('em').textContent = colorName(c);
    });
    $$('#theme button').forEach(b => b.classList.toggle('active', b.dataset.theme === state.theme));
    $('#autorotate').checked = state.autoRotate;
    $('#show-wish').checked = state.showWish;
    const h = byCode.get(state.home);
    $('#home-value').textContent = h ? h.name : 'Choisir';
  }
  /* Sélecteur de couleur : teinte + luminosité */
  const PALETTE = ['#FF5A5F', '#FF9F1C', '#FFC93C', '#2EBD59', '#2BC4B6', '#4CC9F0', '#4C7BD9', '#8B6CD6', '#FF4FD8', '#FFFFFF'];
  const SAT = 82;
  function hexToHsl(hex) {
    const n = parseInt(String(hex).slice(1, 7), 16) || 0;
    const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0, l * 100];
  }
  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
    return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
  }
  function colorName(hex) {
    const [h, s, l] = hexToHsl(hex);
    if (l > 92 || s < 12 && l > 75) return 'Blanc';
    if (s < 12) return l < 30 ? 'Noir' : 'Gris';
    const names = [[12, 'Rouge'], [25, 'Corail'], [42, 'Orange'], [62, 'Jaune'], [90, 'Citron'], [150, 'Vert'], [180, 'Turquoise'], [205, 'Bleu ciel'], [240, 'Bleu'], [275, 'Violet'], [320, 'Rose'], [345, 'Framboise'], [361, 'Rouge']];
    return names.find(([m]) => h < m)[1];
  }
  const cp = { k: null, h: 0, l: 60 };
  const cpEl = $('#cpick');
  const cpOpen = () => cpEl.classList.contains('show');
  function cpSet(hex, fromSliders) {
    state[cp.k] = hex;
    applyTheme(); globe.dirty = true;
    if (!fromSliders) { const [h, , l] = hexToHsl(hex); cp.h = h; cp.l = Math.max(30, Math.min(100, l)); }
    $('#cp-preview').style.setProperty('--c', hex);
    $('#cp-preview').classList.toggle('lt', isLight(hex));
    $('#cp-name').textContent = colorName(hex);
    $('#cp-hex').textContent = hex.toUpperCase();
    $('#cp-hue i').style.left = `${cp.h / 360 * 100}%`;
    $('#cp-hue i').style.background = `hsl(${cp.h} ${SAT}% 55%)`;
    $('#cp-light').style.background = `linear-gradient(90deg, hsl(${cp.h} ${SAT}% 30%), hsl(${cp.h} ${SAT}% 60%), #fff)`;
    $('#cp-light i').style.left = `${(cp.l - 30) / 70 * 100}%`;
    $('#cp-light i').style.background = hex;
    $$('#cp-presets button').forEach(b => b.classList.toggle('active', b.dataset.c.toLowerCase() === hex.toLowerCase()));
  }
  const isLight = c => { const n = parseInt(String(c).slice(1, 7), 16); return (((n >> 16) & 255) * .299 + ((n >> 8) & 255) * .587 + (n & 255) * .114) > 170; };
  $('#cp-presets').innerHTML = PALETTE.map(c => `<button style="--c:${c}" class="${isLight(c) ? 'lt' : ''}" data-c="${c}" aria-label="${colorName(c)}"></button>`).join('');
  $('#cp-presets').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) cpSet(b.dataset.c); });
  function cpSlider(el, onPos) {
    const go = e => { const r = el.getBoundingClientRect(); onPos(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))); };
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); el.classList.add('drag'); go(e); });
    el.addEventListener('pointermove', e => { if (el.hasPointerCapture(e.pointerId)) go(e); });
    const up = () => el.classList.remove('drag');
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  cpSlider($('#cp-hue'), x => { cp.h = x * 359.9; cpSet(hslToHex(cp.h, cp.l >= 99 ? 0 : SAT, cp.l), true); });
  cpSlider($('#cp-light'), x => { cp.l = 30 + x * 70; cpSet(hslToHex(cp.h, SAT, cp.l), true); });
  function openColor(k, title) {
    cp.k = k;
    $('#cp-title').textContent = title;
    cpSet(state[k] || '#FFFFFF');
    cpEl.classList.add('show');
  }
  function closeColor() {
    if (!cpOpen()) return;
    cpEl.classList.remove('show');
    save(); renderSettings();
    globe.dirty = true; plan.redraw();
  }
  $('#colors-card').addEventListener('click', e => { const b = e.target.closest('.crow2'); if (b) openColor(b.dataset.k, b.dataset.t); });
  $('#cp-done').onclick = closeColor;
  cpEl.querySelector('.cp-scrim').onclick = closeColor;
  $('#show-wish').addEventListener('change', e => {
    state.showWish = e.target.checked; save(); renderSettings();
    globe.dirty = true; plan.redraw();
  });
  $('#theme').addEventListener('click', e => {
    const b = e.target.closest('[data-theme]');
    if (!b) return;
    state.theme = b.dataset.theme; save(); applyTheme(); renderSettings();
  });
  $('#autorotate').addEventListener('change', e => { state.autoRotate = e.target.checked; save(); });
  holdToConfirm($('#reset'), 1400, () => {
    const codes = Object.keys(state.visited);
    state.visited = {};
    save();
    renderCounters();
    codes.forEach(updateVisitedUI);
    toast('Pays visités réinitialisés');
  });

  /* ---------- Export / import JSON ---------- */
  const toDataURL = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
  const busy = (on, label) => {
    ['#export', '#import'].forEach(s => { $(s).disabled = on; });
    if (label) toast(label);
  };

  $('#export').onclick = async () => {
    busy(true, 'Préparation de l\'export…');
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const name = `nomad-${stamp}.json`;
      const head = JSON.stringify({
        app: 'nomad', format: 1, exportedAt: new Date().toISOString(),
        settings: { color: state.color, theme: state.theme, autoRotate: state.autoRotate },
        visited: state.visited,
        years: state.years,
        cities: state.cities,
        wish: state.wish,
        trips: state.trips
      });
      const FS = Plugins.Filesystem, Share = Plugins.Share;
      const native = FS && Share && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
      const parts = [];
      const write = async (data, first) => {
        if (!native) return parts.push(data);
        const o = { path: name, data, directory: 'CACHE', encoding: 'utf8' };
        await (first ? FS.writeFile(o) : FS.appendFile(o));
      };
      await write(head.slice(0, -1) + ',"photos":[', true);
      const ids = await PhotoDB.keys();
      let skippedVideos = 0, wrote = 0;
      for (let i = 0; i < ids.length; i++) {
        const p = await PhotoDB.get(ids[i]);
        if (!p) continue;
        if (p.type === 'video') { skippedVideos++; continue; }
        const item = { id: p.id, country: p.country, date: p.date, image: await photoDataURL(p) };
        await write((wrote++ ? ',' : '') + JSON.stringify(item));
      }
      await write(']}');
      if (native) {
        const { uri } = await FS.getUri({ path: name, directory: 'CACHE' });
        await Share.share({ title: 'Export Nomad', files: [uri], dialogTitle: 'Enregistrer l\'export Nomad' });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
      toast(`Export prêt · ${visitedCount()} pays, ${wrote} photo${wrote > 1 ? 's' : ''}${skippedVideos ? ` (vidéos non incluses)` : ''}`);
    } catch (e) {
      if (!/cancel/i.test(String(e && e.message))) toast('Échec de l\'export');
    } finally { busy(false); }
  };

  $('#import').onclick = () => $('#import-file').click();
  $('#import-file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
      if (!data || data.app !== 'nomad' || typeof data.visited !== 'object') throw 0;
    } catch { return toast('Fichier invalide'); }
    const codes = Object.keys(data.visited).filter(known);
    const photos = Array.isArray(data.photos) ? data.photos.filter(p => p && p.image && known(p.country)) : [];
    if (!await ask(`Importer ${codes.length} pays et ${photos.length} photo${photos.length > 1 ? 's' : ''} ? Ils s'ajoutent à vos données actuelles.`, 'Importer')) return;
    busy(true, 'Import en cours…');
    let ok = 0;
    try {
      codes.forEach(c => { if (!state.visited[c]) state.visited[c] = Number(data.visited[c]) || Date.now(); });
      Object.keys(data.wish || {}).filter(known).forEach(c => { if (!state.visited[c]) state.wish[c] = state.wish[c] || Date.now(); });
      Object.entries(data.cities || {}).forEach(([c, list]) => {
        if (!known(c) || !Array.isArray(list)) return;
        const cur = state.cities[c] || (state.cities[c] = []);
        list.forEach(x => { if (x && x.n && Array.isArray(x.c) && !cur.some(y => y.n === x.n)) cur.push({ n: String(x.n), c: [Number(x.c[0]), Number(x.c[1])] }); });
      });
      Object.entries(data.years || {}).forEach(([c, y]) => { if (known(c) && !state.years[c] && Number(y) > 1900) state.years[c] = Number(y); });
      trips.merge(data.trips);
      const s = data.settings || {};
      if (/^#[0-9a-f]{6}$/i.test(s.color)) state.color = s.color;
      if (['auto', 'light', 'dark'].includes(s.theme)) state.theme = s.theme;
      if (typeof s.autoRotate === 'boolean') state.autoRotate = s.autoRotate;
      save();
      for (const p of photos) {
        try {
          const blob = await (await fetch(p.image)).blob();
          await storePhoto(p.country, blob, Number(p.date) || Date.now(), String(p.id || newId()));
          ok++;
        } catch {}
      }
      photoCounts = await PhotoDB.counts().catch(() => photoCounts);
      applyTheme();
      renderSettings();
      renderCounters();
      renderPhotoCounts();
      [...COUNTRIES, ...SUBS].forEach(c => updateVisitedUI(c.c));
      toast(`Import terminé · ${codes.length} pays, ${ok} photo${ok > 1 ? 's' : ''}`);
    } catch { toast('Échec de l\'import'); }
    finally { busy(false); }
  });

  /* ---------- Sauvegarde Google Drive ---------- */
  const DB = Plugins.DriveBackup;
  const driveOK = () => !!(DB && NATIVE_FS);
  const ago = t => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return "à l'instant";
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `il y a ${h} h`;
    return `le ${new Date(t).toLocaleDateString('fr-FR')}`;
  };
  function renderDrive() {
    const d = state.drive;
    $('#drive-title').textContent = !driveOK() ? 'Disponible dans l\'app Android' : d.on ? (d.last ? `Dernière sauvegarde ${ago(d.last)}` : 'Connecté · pas encore sauvegardé') : 'Non connecté';
    $('#drive-sub').textContent = d.on ? `${d.count || 0} souvenir${(d.count || 0) > 1 ? 's' : ''} · dossier caché Nomad de ton Drive` : 'Sauvegarde tes pays, villes, photos et vidéos dans ton Google Drive.';
    $('#drive-connect').hidden = d.on;
    $('#drive-backup').hidden = !d.on;
    $('#drive-auto-row').hidden = !d.on;
    $('#drive-auto').checked = d.auto;
    $('#drive-mobile-row').hidden = !d.on;
    $('#drive-mobile').checked = !!d.mobile;
    $('#drive-pc-row').hidden = !d.on;
    $('#drive-pc').checked = d.pc !== false;
    $('#drive-pc-sub').textContent = d.pc === false ? 'Désactivé' : pcSync.error || pcSync.note || (d.pcLast ? `À jour ${ago(d.pcLast)}` : 'Connecte le même compte Google dans Nomad PC');
  }
  async function backupPayload() {
    const photos = [];
    for (const id of await PhotoDB.keys()) {
      const p = await PhotoDB.get(id);
      if (!p || !p.file) continue;
      const { blob, ...rest } = p;
      photos.push(rest);
    }
    return {
      payload: JSON.stringify({
        app: 'nomad', format: 2, savedAt: new Date().toISOString(),
        settings: { color: state.color, theme: state.theme, autoRotate: state.autoRotate, cityColor: state.cityColor, wishColor: state.wishColor, showWish: state.showWish, unit: state.unit },
        home: state.home, visited: state.visited, years: state.years, cities: state.cities, wish: state.wish, trips: state.trips, photos
      }),
      count: photos.length
    };
  }
  function driveProgress(title) {
    const ov = $('#importer');
    $('#imp-title').textContent = title;
    $('#imp-name').textContent = 'Google Drive';
    $('#imp-count').textContent = '…';
    $('#imp-file').textContent = 'Connexion…';
    $('#imp-bar').style.width = '0%';
    $('#imp-cancel').hidden = true;
    ov.classList.add('show');
    let h = null;
    let last = Date.now();
    DB.addListener('progress', d => {
      last = Date.now();
      if (d.phase === 'end') { close(); return; }
      if (d.phase === 'info') { $('#imp-file').textContent = d.text; return; }
      $('#imp-count').textContent = d.total ? `${d.done} / ${d.total}` : (d.phase === 'upload' ? 'À jour' : '…');
      $('#imp-file').textContent = d.text || (d.phase === 'upload' ? 'Envoi des photos et vidéos' : 'Téléchargement des photos et vidéos');
      $('#imp-bar').style.width = d.total ? `${(d.done / d.total) * 100}%` : '100%';
    }).then(x => { h = x; });
    const wd = setInterval(() => {
      if (Date.now() - last > 45000) $('#imp-file').textContent = 'Toujours en cours… (réseau lent ou gros fichier)';
    }, 5000);
    $('#imp-cancel').hidden = false;
    $('#imp-cancel').disabled = false;
    $('#imp-note').hidden = false;
    $('#imp-cancel').onclick = () => { $('#imp-cancel').disabled = true; DB.cancel().catch(() => {}); setTimeout(close, 2500); };
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearInterval(wd); $('#imp-note').hidden = true; ov.classList.remove('show'); $('#imp-cancel').hidden = false;
      if (h) h.remove(); else setTimeout(() => h && h.remove(), 500);
    }
    return close;
  }
  async function ensureNotif() {
    try {
      const r = await DB.notifications();
      if (r && r.on) return;
      if (await ask('Active les notifications de Nomad pour suivre la sauvegarde quand l\'app est en arrière-plan.', 'Ouvrir les réglages')) await DB.openNotifSettings();
    } catch (e) {}
  }
  let driveJob = null;
  async function driveBackup(silent) {
    if (!driveOK()) return;
    if (driveJob) {
      if (silent) return;
      const done = driveProgress('Sauvegarde');
      await driveJob.catch(() => {});
      done(); renderDrive();
      return;
    }
    driveJob = driveRun(silent);
    try { await driveJob; } finally { driveJob = null; }
  }
  async function driveRun(silent) {
    if (!silent) await ensureNotif();
    const { payload, count } = await backupPayload();
    const done = silent ? () => {} : driveProgress('Sauvegarde');
    try {
      const r = await DB.backup({ data: payload, wifiOnly: !!silent && !state.drive.mobile, interactive: !silent });
      if (r && r.skipped) return;
      state.drive.on = true; state.drive.last = Date.now(); state.drive.count = count;
      save();
      if (!silent) toast('Sauvegarde terminée');
    } catch (e) {
      const m = String(e && e.message || e);
      if (/NEED_SIGNIN/.test(m)) { state.drive.on = false; save(); }
      if (/BUSY/.test(m)) return;
      if (!silent) await ask(m.replace('NEED_SIGNIN', 'Reconnecte-toi à Google.'), 'OK', true);
    } finally { done(); renderDrive(); }
  }
  $('#drive-connect').onclick = async () => {
    if (!driveOK()) return toast('Disponible dans l\'app Android');
    try {
      await DB.signIn();
      state.drive.on = true; save(); renderDrive();
      driveBackup(false);
    } catch (e) { await ask(`Connexion impossible. ${String(e && e.message || e)}`, 'OK', true); }
  };
  $('#drive-backup').onclick = () => driveBackup(false);
  $('#drive-auto').addEventListener('change', e => { state.drive.auto = e.target.checked; save(); renderDrive(); });
  $('#drive-mobile').addEventListener('change', e => { state.drive.mobile = e.target.checked; save(); pcSync.plan(300); });
  $('#drive-restore').onclick = async () => {
    if (!driveOK()) return toast('Disponible dans l\'app Android');
    if (!await ask('Restaurer la sauvegarde Google Drive ? Elle s\'ajoute à ce qui est déjà sur ce téléphone.', 'Restaurer')) return;
    await ensureNotif();
    const done = driveProgress('Restauration');
    try {
      const r = await DB.restore();
      const d = JSON.parse(r.data);
      Object.entries(d.visited || {}).forEach(([c, t]) => { if (known(c) && !state.visited[c]) state.visited[c] = t; });
      Object.entries(d.years || {}).forEach(([c, y]) => { if (known(c) && !state.years[c]) state.years[c] = y; });
      Object.entries(d.wish || {}).forEach(([c, t]) => { if (known(c) && !state.visited[c]) state.wish[c] = t; });
      Object.entries(d.cities || {}).forEach(([c, list]) => {
        if (!known(c) || !Array.isArray(list)) return;
        const cur = state.cities[c] || (state.cities[c] = []);
        list.forEach(x => { if (x && x.n && !cur.some(y => y.n === x.n)) cur.push(x); });
      });
      trips.merge(d.trips);
      if (!state.home && d.home) state.home = d.home;
      Object.assign(state, d.settings || {});
      state.drive.on = true; state.drive.last = Date.now(); state.drive.count = (d.photos || []).length;
      save();
      for (const p of d.photos || []) { if (p && p.id && known(p.country)) await PhotoDB.add(p).catch(() => {}); }
      done();
      await ask(`Restauration terminée : ${Object.keys(d.visited || {}).length} pays, ${(d.photos || []).length} souvenirs.`, 'OK', true);
      location.reload();
    } catch (e) {
      done();
      await ask(String(e && e.message || e).replace('NEED_SIGNIN', 'Connecte-toi à Google.'), 'OK', true);
    }
  };
  /* synchro avec le PC, par le même dossier Drive */
  const pcSync = (() => {
    const K = 'nomad.sync', o = { error: '', note: '' };
    let more = false, run = null, again = false, wait = 0, tries = 0, timer = 0, mute = false;
    const ok = () => driveOK() && state.drive.on && state.drive.pc !== false;
    const ad = {
      state, known,
      load: () => { try { return JSON.parse(localStorage.getItem(K)); } catch { return null; } },
      store: m => localStorage.setItem(K, JSON.stringify(m)),
      save: () => { mute = true; try { save(); } finally { mute = false; } },
      busy: () => !!driveJob || /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox' || trips.busy(),
      mobile: () => !!state.drive.mobile,
      progress: (dir, n, all) => { o.note = `${dir === 'up' ? 'Envoi' : 'Réception'} des photos : ${n} sur ${all}`; if (current === 'settings') $('#drive-pc-sub').textContent = o.note; },
      drive: {
        list: interactive => DB.syncList({ interactive }),
        read: async id => (await DB.syncRead({ id })).data,
        write: (name, id, data) => DB.syncWrite({ name, id, data })
      },
      photos: {
        all: async () => (await PhotoDB.all()).filter(p => p.file),
        put: async v => PhotoDB.add({ ...(await PhotoDB.get(v.id)), ...v }),
        del: async id => { const p = await PhotoDB.get(id); if (p) await deletePhoto(p); },
        send: async (p, names) => { for (const name of names) await DB.syncPut({ name }); },
        fetch: async (p, id) => {
          for (const f of [p.file, p.thumbFile]) if (f && id(f)) await DB.syncGet({ id: id(f), name: f.split('/').pop() });
          await PhotoDB.add(p); return true;
        }
      },
      changed: (P, ph) => {
        const ks = Object.keys(P);
        if (ks.length) {
          applyTheme(); renderCounters(); renderSettings();
          new Set(ks.filter(k => /^[vwc]:/.test(k)).map(k => k.split(':')[1])).forEach(updateVisitedUI);
          trips.refresh(P);
          if (sheet.open) renderCities();
        }
        if (ph) { PhotoDB.counts().then(c => { photoCounts = c; renderPhotoCounts(); }).catch(() => {}); if (sheet.open) loadAlbum(); }
      }
    };
    o.now = async interactive => {
      if (!ok() || document.hidden) return;
      if (run) { again = true; return run; }
      clearTimeout(timer);
      run = NomadSync.run(ad, { interactive }).then(r => { o.error = ''; if (r.later) again = true; else { state.drive.pcLast = Date.now(); more = r.more; o.note = r.hold ? `${r.hold} photo${r.hold > 1 ? 's attendent' : ' attend'} le Wi-Fi` : r.more ? o.note : ''; wait = r.wait; tries = r.got || !wait ? 0 : tries + 1; } }, e => {
        const m = String(e && e.message || e);
        o.error = /NEED_SIGNIN/.test(m) ? 'Reconnecte-toi à Google : touche « Sauvegarder maintenant »' : /BUSY/.test(m) ? '' : 'En attente de connexion';
      });
      await run; run = null; ad.save(); renderDrive();
      o.plan(more ? 300 : again ? 4000 : wait && tries < 12 ? 6000 : 30000); again = false;
    };
    o.plan = ms => { clearTimeout(timer); timer = setTimeout(o.now, ms); };
    onSave = () => { if (!mute && ok()) run ? (again = true) : o.plan(2500); };
    ['add', 'remove'].forEach(k => { const f = PhotoDB[k]; PhotoDB[k] = async x => { const r = await f(x); onSave(); return r; }; });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) o.plan(600); });
    $('#drive-pc').addEventListener('change', e => { state.drive.pc = e.target.checked; o.error = ''; save(); renderDrive(); });
    return o;
  })();
  renderDrive();
  pcSync.plan(3500);
  if (driveOK() && state.drive.on && state.drive.auto && Date.now() - (state.drive.last || 0) > 20 * 3600e3) {
    setTimeout(() => driveBackup(true), 8000);
  }

  /* ---------- Voyages ---------- */
  const trips = (() => {
    const PLUS = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>', BACK = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
      EXT = '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
      PLANE = '<svg class="vf-pl" viewBox="0 0 24 24"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.500V19l-2 1.500V22l3.500-1 3.500 1v-1.500L13 19v-5.500z"/></svg>';
    const QR = '<svg viewBox="0 0 24 24"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM20 14v6h-3"/></svg>';
    const FR = { Lisbon: 'Lisbonne', Brussels: 'Bruxelles', London: 'Londres', Rome: 'Rome', Milan: 'Milan', Venice: 'Venise', Florence: 'Florence', Naples: 'Naples', Turin: 'Turin', Genoa: 'Gênes', Barcelona: 'Barcelone', Sevilla: 'Séville', Valencia: 'Valence', Athens: 'Athènes', Vienna: 'Vienne', Prague: 'Prague', Warsaw: 'Varsovie', 'Kraków': 'Cracovie', Copenhagen: 'Copenhague', Moscow: 'Moscou', Geneva: 'Genève', 'Köln': 'Cologne', Munich: 'Munich', Hamburg: 'Hambourg', Frankfurt: 'Francfort', Antwerpen: 'Anvers', Gent: 'Gand', Brugge: 'Bruges', 'The Hague': 'La Haye', Edinburgh: 'Édimbourg', Bucharest: 'Bucarest', 'Reykjavík': 'Reykjavik', Marrakesh: 'Marrakech', Tangier: 'Tanger', Algiers: 'Alger', Cairo: 'Le Caire', Beijing: 'Pékin', Seoul: 'Séoul', Singapore: 'Singapour', 'New York City': 'New York', 'Mexico City': 'Mexico', Havana: 'La Havane', 'Montréal': 'Montréal', Jerusalem: 'Jérusalem', Dubai: 'Dubaï', Luxembourg: 'Luxembourg' };
    const fr = n => FR[n] || n;
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
    const plus = (s, n) => { const d = day(s); d.setDate(d.getDate() + n); return iso(d); };
    const gap = (a, b) => Math.round((day(b) - day(a)) / 864e5);
    const today = () => iso(new Date());
    const f = (s, o) => day(s).toLocaleDateString('fr-FR', o);
    const range = t => {
      if (t.from === t.to) return f(t.from, { day: 'numeric', month: 'long' });
      return t.from.slice(0, 7) === t.to.slice(0, 7) ? `${day(t.from).getDate()} – ${f(t.to, { day: 'numeric', month: 'long' })}` : `${f(t.from, { day: 'numeric', month: 'short' })} – ${f(t.to, { day: 'numeric', month: 'short' })}`;
    };
    const title = t => (t.city ? fr(t.city) : info(t.code).name);
    const daysOf = t => Array.from({ length: Math.min(366, gap(t.from, t.to) + 1) }, (_, i) => plus(t.from, i));
    const count = t => { const n = gap(today(), t.from); return n > 0 ? [n, `${n > 1 ? 'jours' : 'jour'} avant le\u00a0départ`] : t.to > today() ? [gap(today(), t.to) + 1, 'jours restants'] : t.to === today() ? [1, 'dernier jour'] : [day(t.to).getFullYear(), '']; };
    const roll = n => `<span class="vroll" aria-label="${n}">${[...String(n)].map((c, i) => `<i style="--d:${i * .07}s">${c}</i>`).join('')}</span>`;
    const sorted = () => [...state.trips].sort((a, b) => (a.from < b.from ? -1 : 1));
    const box = $('#vt-list'), D = $('#vd'), W = $('#vw');

    /* météo : prévisions sur 16 jours, moyenne des 3 dernières années au-delà */
    let wx; try { wx = JSON.parse(localStorage.getItem('nomad.wx') || '{}'); } catch { wx = {}; }
    const KIND = c => (c === 0 ? 's' : c <= 2 ? 'm' : c <= 48 ? 'c' : c >= 95 ? 't' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'n' : 'r');
    const LABEL = { s: 'Grand soleil', m: 'Éclaircies', c: 'Nuageux', r: 'Pluie', n: 'Neige', t: 'Orage' };
    const SUN = '<g class="w-ray"><path d="M32 6v7M32 51v7M6 32h7M51 32h7M13.600 13.600l5 5M45.400 45.400l5 5M50.400 13.600l-5 5M18.600 45.400l-5 5" stroke="#FFC93C" stroke-width="4"/></g><circle cx="32" cy="32" r="12" fill="#FFC93C" stroke="none"/>';
    const CLOUD = '<path class="w-cl" d="M19 50a11 11 0 0 1-1-22 15 15 0 0 1 29-2.500A12.300 12.300 0 0 1 46 50z" fill="#B4BDCA" stroke="none"/>';
    const fall = (color, dash) => `<g stroke="${color}" stroke-width="${dash ? 3.4 : 5}">${[21, 32, 43].map((x, i) => `<path class="w-dr" style="--d:${i * -.35}s" d="M${x} 46${dash ? 'l-2 7' : 'v.1'}"/>`).join('')}</g>`;
    const up = s => `<g transform="translate(0 -8)">${s}</g>`;
    const ART = { s: SUN, m: `<g transform="translate(16 -4) scale(.75)">${SUN}</g>${CLOUD}`, c: CLOUD, r: fall('#4CC9F0', 1) + up(CLOUD), n: fall('#FFFFFF') + up(CLOUD), t: up(CLOUD) + '<path class="w-bolt" d="M34 38l-8 11h7l-3 10 10-13h-7z" fill="#FFC93C" stroke="none"/>' };
    const art = k => `<svg class="wx" viewBox="0 0 64 64" aria-hidden="true">${ART[k]}</svg>`;
    const getJ = async u => { const r = await fetch(u); if (!r.ok) throw 0; return r.json(); };
    async function loadWx(t) {
      const key = t.c.join() + t.from + t.to, old = wx[t.id];
      if (!t.c.length || t.to < today() || (old && old.key === key && Date.now() - old.t < 3 * 3600e3)) return;
      const o = { key, t: Date.now(), d: {}, avg: old && old.key === key ? old.avg : null }, end = plus(today(), 15), q = `latitude=${t.c[1].toFixed(2)}&longitude=${t.c[0].toFixed(2)}&timezone=auto`;
      try {
        if (t.from <= end) {
          const r = (await getJ(`https://api.open-meteo.com/v1/forecast?${q}&forecast_days=16&daily=weather_code,temperature_2m_max,temperature_2m_min`)).daily;
          r.time.forEach((d, i) => { if (r.temperature_2m_max[i] != null) o.d[d] = [KIND(r.weather_code[i]), Math.round(r.temperature_2m_max[i]), Math.round(r.temperature_2m_min[i])]; });
        }
        if (t.to > end && !o.avg) {
          const last = plus(t.from, Math.min(13, gap(t.from, t.to))), lim = plus(today(), -10);
          let y0 = 1; const back = (s, n) => `${+s.slice(0, 4) - n}${s.slice(4).replace('-02-29', '-02-28')}`;
          while (back(last, y0) > lim) y0++;
          const rs = await Promise.all([0, 1, 2].map(i => getJ(`https://archive-api.open-meteo.com/v1/archive?${q}&start_date=${back(t.from, y0 + i)}&end_date=${back(last, y0 + i)}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum`)));
          const all = k => rs.flatMap(r => r.daily[k]).filter(v => v != null), mean = a => Math.round(d3.mean(a));
          if (all('temperature_2m_max').length) o.avg = [d3.mean(all('precipitation_sum'), v => +(v >= 1)) >= .45 ? 'r' : 'm', mean(all('temperature_2m_max')), mean(all('temperature_2m_min'))];
        }
      } catch { return false; }
      wx[t.id] = o;
      Object.keys(wx).forEach(k => { if (!state.trips.some(x => x.id === k)) delete wx[k]; });
      try { localStorage.setItem('nomad.wx', JSON.stringify(wx)); } catch {}
      return true;
    }

    /* liste */
    function render() {
      const T = sorted(), now = T.filter(t => t.to >= today()), back = T.filter(t => t.to < today() && !t.done), old = T.filter(t => t.to < today() && t.done).reverse();
      const wish = Object.keys(state.wish).filter(c => known(c) && !isVisited(c) && !now.some(t => t.code === c));
      box.innerHTML = back.map(t => `<div class="vback"><img src="${flagSrc(t.code)}" alt=""><h3>De retour de voyage ?</h3><p>${esc(title(t))}, ${range(t)}</p><button class="vbtn go" data-back="${t.id}">Ajouter à mon passeport</button><button class="vbtn no" data-nogo="${t.id}">Je n'y suis pas allé</button></div>`).join('')
        + now.map(t => { const [n, u] = count(t); return `<button class="vcard" data-trip="${t.id}" aria-label="${esc(title(t))}, ${range(t)}"><img src="${flagSrc(t.code)}" alt=""><i class="vsh"></i>${head(t, n, u)}</button>`; }).join('')
        + (now.length || back.length ? '' : `<div class="vempty"><svg viewBox="0 0 200 120"><path class="ve-p" pathLength="1" d="M14 98C50 20 140 8 184 40"/><circle cx="14" cy="98" r="5"/><circle cx="184" cy="40" r="5"/></svg><h3>Où vas-tu ensuite ?</h3><p>Choisis un pays et tes dates, Nomad garde le reste au même endroit.</p><button class="vbtn go" data-new>Préparer un voyage</button></div>`)
        + (wish.length ? `<h2 class="vh2">En projet</h2><div class="vwish">${wish.map(c => `<button data-plan="${c}"><img src="${flagSrc(c)}" alt=""><b>${esc(info(c).name)}</b><span>Planifier</span></button>`).join('')}</div>` : '')
        + (old.length ? `<h2 class="vh2">Terminés</h2>${old.map(t => `<button class="vold" data-trip="${t.id}"><img src="${flagSrc(t.code)}" alt=""><span><b>${esc(title(t))}</b><small>${range(t)} ${day(t.to).getFullYear()}</small></span></button>`).join('')}` : '');
    }
    const head = (t, n, u) => `<div class="vhd"><div class="vnum">${roll(n)}<em>${u}</em></div><b>${esc(title(t))}</b><small>${range(t)}</small></div>`;

    /* détail */
    let cur = null, sel = null, from = null, io = null;
    const q = s => D.querySelector(s);
    function open(id, card) {
      const t = cur = state.trips.find(x => x.id === id); if (!t) return;
      const all = daysOf(t), [n, u] = count(t);
      sel = all.includes(today()) ? today() : all[0];
      D.innerHTML = `<div class="vd-bg"></div><div class="vd-sc"><div class="vhero"><img src="${flagSrc(t.code)}" alt=""><i class="vsh"></i><div class="vmini"><span><b>${esc(title(t))}</b><small>${range(t)}</small></span><strong>${n}<em>${u.replace(/ avant.*/, '')}</em></strong></div></div><div class="vd-in">
        <div class="vdays" id="vdays"></div><div id="vwx"></div>
        <section class="rv"><h2>Programme</h2><div id="vacts"></div></section>
        ${t.to >= today() ? '<section class="rv" id="vdis"></section>' : ''}
        <section class="rv"><h2>Vols</h2><div id="vfl"></div></section>
        <section class="rv"><h2>Logement</h2><div id="vst"></div></section>
        <section class="rv vend"><button class="vbtn" data-act="dates">Changer les dates</button><button class="vbtn no" data-act="del">Supprimer le voyage</button></section>
        </div></div><div class="vbar">${esc(title(t))}</div><button class="vbk" data-act="close" aria-label="Retour">${BACK}</button><i class="vfoot"></i>`;
      days(); meteo(); acts(); flights(); stays(); discover();
      D.classList.add('on');
      from = card || null;
      const h = q('.vhero'), k = q('.vd-in');
      const e = 'cubic-bezier(.2,.85,.2,1)';
      if (card && card.classList.contains('vcard')) {
        const a = card.getBoundingClientRect(), b = h.getBoundingClientRect();
        // la carte rétrécit en bandeau : l'image garde sa taille et seule son échelle change
        const z = a.width / b.width, im = h.querySelector('img');
        h.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${z})`, height: `${a.height / z}px`, borderRadius: '30px' }, { transform: 'none', height: `${b.height}px`, borderRadius: '0px' }], { duration: 620, easing: e });
        im.animate([{ transform: `scale(${Math.max(1, a.height / z / im.offsetHeight)})` }, { transform: 'none' }], { duration: 620, easing: e });
        h.querySelector('.vmini').animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 200, easing: e, fill: 'backwards' });
      } else h.animate([{ opacity: 0, transform: 'scale(1.08)' }, { opacity: 1, transform: 'none' }], { duration: 500, easing: e });
      q('.vd-bg').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320 });
      k.animate([{ opacity: 0, transform: 'translateY(60px)' }, { opacity: 1, transform: 'none' }], { duration: 640, delay: 140, easing: e, fill: 'backwards' });
      const sc = q('.vd-sc'), img = h.querySelector('img');
      sc.onscroll = () => { const y = sc.scrollTop; if (y < 500) img.style.transform = `translateY(${y * .35}px)`; q('.vbar').classList.toggle('on', y > h.offsetHeight - 96); };
      io && io.disconnect();
      io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { root: sc, threshold: .12 });
      D.querySelectorAll('.rv').forEach(x => io.observe(x));
      const pull = n => loadWx(t).then(ok => { if (cur !== t) return; if (ok) meteo(); else if (ok === false && n) setTimeout(() => cur === t && pull(n - 1), 2500); else if (ok === false) meteo(true); });
      pull(2);
      home().then(() => cur === t && flights());
      setTimeout(() => cur === t && t.st.forEach(grab), 900);
    }
    function close() {
      if (!cur) return false;
      cur = null; io && io.disconnect(); render();
      const h = q('.vhero'), sc = q('.vd-sc'), c = from && box.querySelector(`[data-trip="${from.dataset.trip}"].vcard`), o = { duration: 420, easing: 'cubic-bezier(.3,.8,.2,1)', fill: 'forwards' };
      D.classList.add('out');
      q('.vd-in').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
      q('.vd-bg').animate([{ opacity: 1 }, { opacity: 0 }], o);
      let an;
      if (c && sc.scrollTop < 160) {
        const a = c.getBoundingClientRect(), b = h.getBoundingClientRect();
        const z = a.width / b.width, im = h.querySelector('img');
        h.querySelector('.vmini').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' });
        im.animate([{ transform: 'none' }, { transform: `scale(${Math.max(1, a.height / z / im.offsetHeight)})` }], o);
        an = h.animate([{ transform: 'none', height: `${b.height}px`, borderRadius: '0px' }, { transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(${z})`, height: `${a.height / z}px`, borderRadius: '30px' }], o);
      } else an = h.animate([{ opacity: 1 }, { opacity: 0 }], { ...o, duration: 220 });
      an.onfinish = () => { D.classList.remove('on', 'out'); if (!cur) D.innerHTML = ''; };
      return true;
    }
    const wOf = (t, d) => { const w = wx[t.id]; return !w ? null : w.d[d] ? [...w.d[d], 1] : d > plus(today(), 15) && w.avg ? [...w.avg, 0] : null; };
    function days() {
      const el = q('#vdays'), x = el.scrollLeft;
      el.innerHTML = daysOf(cur).map(d => `<button data-day="${d}" class="${d === sel ? 'on' : ''}" aria-label="${f(d, { weekday: 'long', day: 'numeric', month: 'long' })}"><small>${f(d, { weekday: 'short' })}</small><b>${day(d).getDate()}</b><i class="${(cur.acts[d] || []).length ? 'has' : ''}"></i></button>`).join('');
      el.scrollLeft = x || Math.max(0, (el.querySelector('.on')?.offsetLeft || 0) - 120);
    }
    function meteo(fail) {
      const w = wOf(cur, sel), past = sel < today();
      q('#vwx').innerHTML = `<div class="vwx k-${w ? w[0] : 'x'}"><div><small>${f(sel, { weekday: 'long', day: 'numeric', month: 'long' })}</small>${w ? `<strong>${w[1]}°</strong><b>${w[3] ? LABEL[w[0]] : 'Temps habituel'}</b><span>${w[2]}° la nuit${cur.wn ? ` · ${esc(fr(cur.wn))}` : ''}</span>` : `<b class="wait">${past ? 'Journée passée' : fail || !cur.c.length ? 'Météo indisponible' : 'Météo…'}</b>`}</div>${w ? art(w[0]) : ''}</div>${w && !w[3] ? `<p class="vhab">Ce n'est pas encore une prévision : c'est la moyenne des 3 dernières années à cette période. La vraie météo arrive le ${f(plus(sel, -15), { day: 'numeric', month: 'long' })}.</p>` : ''}`;
    }
    function acts(anim) {
      const l = cur.acts[sel] || [];
      q('#vacts').className = 'vacts' + (anim ? ' sw' : '');
      q('#vacts').innerHTML = (l.length ? l.map((a, i) => `<div class="vact${a.ok ? ' ok' : ''}" style="--n:${i}"><button class="vck" data-ck="${i}" aria-label="Fait">${CHECK}</button><button class="vtx" data-ea="${i}"><small>${a.t || 'Journée'}</small><b>${esc(a.n)}</b></button>${/^https?:/.test(a.u) ? `<a class="vgo" href="${esc(a.u)}" target="_blank" rel="noopener" aria-label="Ouvrir le lien">${EXT}</a>` : ''}</div>`).join('') : `<p class="vnone">Rien de prévu le ${f(sel, { weekday: 'long', day: 'numeric' })}.</p>`)
        + `<button class="vbtn" data-act="act">${PLUS}Ajouter une activité</button>`;
    }
    /* à découvrir : lieux connus autour de la ville (Wikidata), triés par notoriété puis filtrés par type */
    const KINDS = 'Q570116 Q33506 Q4989906 Q22698 Q24398318 Q23413 Q16560 Q12518 Q174782 Q12280 Q1107656 Q43501 Q330284 Q40080 Q2281788 Q839954 Q194195 Q153562 Q142031'.split(' ').map(k => 'wd:' + k).join(' ');
    const FOOD = [['Restaurants', 'restaurants', '#E4572E', '<path d="M7 3v7a2.500 2.500 0 0 0 5 0V3M9.500 3v18M17 21v-7h-2.500c0-6 1-10 2.500-11z"/>'], ['Snacks', 'street food', '#D98E04', '<path d="M4 11a8 6 0 0 1 16 0zM3 14.500h18M5 18h14a1 1 0 0 1-1 2H6a1 1 0 0 1-1-2z"/>'], ['Cafés', 'cafés', '#8A5A3B', '<path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8.500 3v2.500M12.500 3v2.500"/>'], ['Bars', 'bars', '#7A4FC9', '<path d="M5 5h14l-7 8zM12 13v7M8.500 20h7"/>']];
    let dis; try { dis = JSON.parse(localStorage.getItem('nomad.dis') || '{}'); } catch { dis = {}; }
    const place = t => fr(t.city || t.wn) || info(t.code).name;
    const maps = x => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(x);
    const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
    const sparql = async q => { const c = new AbortController(), k = setTimeout(() => c.abort(), 40000); try { const r = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { signal: c.signal }); if (!r.ok) throw 0; return (await r.json()).results.bindings; } finally { clearTimeout(k); } };
    const pending = {};
    function loadDis(t) {
      const key = t.c.map(v => v.toFixed(2)).join();
      if (!key || (dis[key] && Date.now() - dis[key].t < 60 * 864e5)) return Promise.resolve();
      return pending[key] || (pending[key] = (async () => {
        try {
          let l = [];
          for (const min of [16, 3]) {
            const a = await sparql(`SELECT ?p ?pLabel ?pDescription ?s (SAMPLE(?i) AS ?img) (GROUP_CONCAT(DISTINCT ?t;separator=" ") AS ?ts) WHERE { SERVICE wikibase:around { ?p wdt:P625 ?c. bd:serviceParam wikibase:center "Point(${key.replace(',', ' ')})"^^geo:wktLiteral; wikibase:radius "10". } ?p wikibase:sitelinks ?s; wdt:P18 ?i; wdt:P31 ?t. FILTER(?s>=${min}) SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en,mul". } } GROUP BY ?p ?pLabel ?pDescription ?s ORDER BY DESC(?s) LIMIT 220`);
            const ty = [...new Set(a.flatMap(x => x.ts.value.split(' ')))].map(u => u.split('/').pop()).filter(u => /^Q\d+$/.test(u));
            const ok = ty.length ? new Set((await sparql(`SELECT DISTINCT ?t WHERE { VALUES ?t { ${ty.map(x => 'wd:' + x).join(' ')} } VALUES ?k { ${KINDS} } ?t wdt:P279* ?k. }`)).map(x => x.t.value)) : new Set();
            l = a.filter(x => x.pLabel && !/^Q\d+$/.test(x.pLabel.value) && x.ts.value.split(' ').some(u => ok.has(u))).slice(0, 24).map(x => ({ n: cap(x.pLabel.value), d: cap((x.pDescription || { value: '' }).value).slice(0, 90), i: x.img.value.replace(/^http:/, 'https:') }));
            if (l.length >= 12) break;
          }
          dis[key] = { t: Date.now(), l };
          Object.keys(dis).sort((a, b) => dis[b].t - dis[a].t).slice(10).forEach(k => delete dis[k]);
          try { localStorage.setItem('nomad.dis', JSON.stringify(dis)); } catch {}
        } finally { delete pending[key]; }
      })());
    }
    const planned = n => Object.values(cur.acts).some(l => l.some(a => a.n === n));
    function discover() {
      const el = q('#vdis'), t = cur; if (!el) return;
      const key = t.c.map(v => v.toFixed(2)).join(), where = place(t);
      const paint = busyNow => {
        const l = (dis[key] || { l: [] }).l;
        el.innerHTML = `<h2>À découvrir</h2>${l.length ? `<div class="vsee">${l.map((x, i) => `<div class="vs" style="--n:${Math.min(i, 4)}"><a href="${esc(maps(`${x.n}, ${where}`))}" target="_blank" rel="noopener"><img src="${esc(x.i)}?width=500" alt="" loading="lazy"><i></i><span><b>${esc(x.n)}</b><small>${esc(x.d)}</small></span></a><button data-see="${i}" class="${planned(x.n) ? 'on' : ''}" aria-label="Ajouter au programme">${PLUS}${CHECK}</button></div>`).join('')}</div>` : busyNow ? '<div class="vsee"><div class="vs sk"></div><div class="vs sk"></div></div>' : ''}
          <h3 class="vh3">Où manger</h3><div class="vfood">${FOOD.map(([n, k, c, ic]) => `<a href="${esc(maps(`${k} ${where}`))}" target="_blank" rel="noopener" style="background:${c}"><svg viewBox="0 0 24 24">${ic}</svg><b>${n}</b></a>`).join('')}</div>
          <a class="vbtn" href="${esc(`https://www.getyourguide.fr/s/?q=${encodeURIComponent(where)}&date_from=${t.from > today() ? t.from : today()}&date_to=${t.to}`)}" target="_blank" rel="noopener">Activités GetYourGuide${EXT}</a>`;
      };
      paint(t.c.length && !dis[key]);
      loadDis(t).then(() => 1, () => 0).then(() => cur === t && el.isConnected && el.querySelector('.sk') && paint());
    }
    let orig = '';
    const home = async () => { if (!orig && state.home) { const l = await loadCities(state.home); orig = l[0] ? l[0][0] : ''; } };
    const gUrl = () => { const to = cur.city || cur.wn || info(cur.code).name; return 'https://www.google.com/travel/flights?hl=fr&curr=EUR&q=' + encodeURIComponent(`Flights ${orig ? `from ${orig} ` : ''}to ${to} on ${cur.from}${cur.to > cur.from ? ` through ${cur.to}` : ''}`); };
    function flights() {
      q('#vfl').innerHTML = cur.fl.map((x, i) => `<button class="vtk" data-ef="${i}"><div class="vtk-a"><span><b>${x.t1 || '--:--'}</b><small>${esc(x.a)}</small></span><svg class="vtk-p" viewBox="0 0 120 44"><path d="M6 38Q60 -14 114 38" pathLength="1"/><circle cx="6" cy="38" r="3"/><circle cx="114" cy="38" r="3"/></svg><i class="vtk-f">${PLANE}</i><span><b>${x.t2 || '--:--'}</b><small>${esc(x.b)}</small></span></div><div class="vtk-b"><span>${x.d ? f(x.d, { weekday: 'long', day: 'numeric', month: 'long' }) : ''}</span><b>${esc(x.n)}</b></div></button><button class="vbtn vpb${(x.q || []).length ? ' go' : ''}" data-pass="${i}">${QR}${(x.q || []).length ? 'Afficher ma carte d\'embarquement' : 'Ajouter ma carte d\'embarquement'}</button>`).join('')
        + (cur.to >= today() ? `<a class="vbtn${cur.fl.length ? '' : ' go'}" href="${esc(gUrl())}" target="_blank" rel="noopener">Chercher sur Google Flights${EXT}</a>` : '')
        + `<button class="vbtn" data-act="fl">${PLUS}${cur.fl.length ? 'Ajouter un vol' : "J'ai déjà mon vol"}</button>`;
    }
    function stays() {
      q('#vst').innerHTML = cur.st.map((s, i) => { let h = ''; try { h = new URL(s.u).hostname; } catch {} return `<div class="vstay">${s.p ? `<img class="vsp" src="${s.p}" alt="">` : s.w ? '<div class="vsp sk"></div>' : ''}<button data-es="${i}"><svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/></svg><span><b>${esc(s.n)}</b>${s.i ? `<small>${esc(s.i)}</small>` : ''}</span></button>${h ? `<a class="vbtn" href="${esc(s.u)}" target="_blank" rel="noopener">${/(^|\.)airbnb\./.test(h) ? 'Ouvrir dans Airbnb' : /(^|\.)booking\.com$/.test(h) ? 'Ouvrir dans Booking' : 'Ouvrir le lien'}${EXT}</a>` : ''}${s.p || s.w ? '' : `<button class="vbtn" data-sp="${i}">${PLUS}Ajouter une photo</button>`}</div>`; }).join('')
        + `<button class="vbtn" data-act="st">${PLUS}Ajouter un logement</button>`;
    }

    /* photo et nom du logement, lus dans l'aperçu public de la page */
    const HTTP = Plugins.CapacitorHttp;
    const shrink = async src => {
      const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; }), k = Math.min(1, 720 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', .76);
    };
    const setPic = (s, p) => { const old = s.p; s.p = p; delete s.w; try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { if (old) s.p = old; else delete s.p; toast('Plus assez de place pour cette photo'); return false; } };
    async function grab(s) {
      if (!HTTP || !s.u || s.p || s.w) return;
      const url = s.u, headers = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 'Accept-Language': 'fr-FR,fr;q=0.9' }, opt = { method: 'GET', headers, connectTimeout: 12000, readTimeout: 15000 };
      const show = () => { if (cur && cur.st.includes(s)) stays(); };
      Object.defineProperty(s, 'w', { value: 1, configurable: true, enumerable: false }); show();
      try {
        const r = await HTTP.request({ ...opt, url, responseType: 'text' }), doc = new DOMParser().parseFromString(String(r.data), 'text/html'), og = k => (doc.querySelector(`meta[property="og:${k}"]`) || { content: '' }).content;
        const img = og('image'), parts = og('title').split(' · ').map(x => x.trim()).filter(Boolean);
        if (s.u !== url) return;
        if (/(^|\.)airbnb\./.test(new URL(url).hostname) && parts.length > 1) {
          if (s.n === 'Logement Airbnb') s.n = parts.slice(0, 2).join(' · ').slice(0, 120);
          if (!s.i) s.i = parts.slice(2, 5).join(' · ').slice(0, 120);
          save();
        }
        if (/^https:\/\//.test(img)) {
          const b = await HTTP.request({ ...opt, url: img, responseType: 'blob' }), pic = await shrink(`data:image/jpeg;base64,${String(b.data).replace(/\s/g, '')}`);
          if (s.u === url) setPic(s, pic);
        }
      } catch {} finally { delete s.w; show(); }
    }
    let picOf = null;
    $('#vs-file').onchange = async e => {
      const file = e.target.files[0], s = picOf; if (!file || !s) return;
      const url = URL.createObjectURL(file);
      try { setPic(s, await shrink(url)); } catch { toast('Image illisible'); } finally { URL.revokeObjectURL(url); }
      if (cur) stays();
    };

    /* saisie plein écran */
    let bk = null, submit = null;
    function page(h, body, onBack, fwd = true) {
      bk = onBack; submit = null;
      W.innerHTML = `<div class="vw-top"><button data-w="back" aria-label="Retour">${BACK}</button></div><div class="vw-in" style="--x:${fwd ? 40 : -40}px"><h2>${h}</h2>${body}</div>`;
      W.classList.add('show');
    }
    const shut = () => { W.classList.remove('show'); bk = null; document.activeElement && document.activeElement.blur(); };
    const wback = () => { if (P.classList.contains('show')) { hidePass(); return true; } if (!W.classList.contains('show')) return false; const b = bk; b ? b() : shut(); return true; };
    const SEARCH = p => `<div class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input id="vq" type="search" placeholder="${p}" autocomplete="off"></div><ul class="vlist" id="vl"></ul>`;
    function pickCountry(fwd = true) {
      page('Où vas-tu ?', SEARCH('Rechercher un pays'), null, fwd);
      const all = [...byCode.values(), ...subsOn()].sort((a, b) => !!state.wish[b.c] - !!state.wish[a.c] || a.name.localeCompare(b.name, 'fr'));
      const list = () => { const k = norm($('#vq').value.trim()); $('#vl').innerHTML = all.filter(c => !k || searchKey(c).includes(k)).map(c => `<li><button data-c0="${c.c}"><img src="${flagSrc(c.c)}" alt="" loading="lazy"><span>${esc(c.name)}</span>${state.wish[c.c] ? '<em>En projet</em>' : ''}</button></li>`).join('') || '<li class="vnone">Aucun pays trouvé.</li>'; };
      $('#vq').oninput = list; list();
      $('#vl').onclick = e => { const b = e.target.closest('[data-c0]'); if (b) pickCity(b.dataset.c0, () => pickCountry(false)); };
    }
    async function pickCity(code, onBack, fwd = true) {
      page('Quelle ville ?', SEARCH('Rechercher une ville'), onBack, fwd);
      const ul = $('#vl'), all = await loadCities(code), big = all[0];
      if (!ul.isConnected) return;
      const base = big ? { wn: big[0], c: [big[1], big[2]] } : { wn: '', c: [] };
      if (!big) { const g = GEO.get(code); if (g && g.center) base.c = [...g.center]; }
      let res = [];
      const list = () => {
        const raw = $('#vq').value.trim(); res = findCities(all, raw);
        ul.innerHTML = (raw ? '' : `<li><button data-k="all"><img src="${flagSrc(code)}" alt=""><span>Tout le pays</span></button></li>`)
          + res.map(([c, alt], i) => `<li><button data-k="${i}"><span>${esc(fr(c[0]))}${alt && norm(alt) !== norm(fr(c[0])) ? ` <em>${esc(alt)}</em>` : ''}</span></button></li>`).join('')
          + (raw && !res.length ? `<li><button data-k="raw"><span>Utiliser « ${esc(raw)} »</span></button></li>` : '');
      };
      $('#vq').oninput = list; list();
      ul.onclick = e => {
        const b = e.target.closest('[data-k]'); if (!b) return;
        const k = b.dataset.k, c = res[+k] && res[+k][0];
        const t = k === 'all' ? { city: '', ...base } : k === 'raw' ? { ...base, city: $('#vq').value.trim() } : { city: c[0], wn: c[0], c: [c[1], c[2]] };
        pickDates(null, null, () => pickCity(code, onBack, false), (a, z) => {
          const n = { id: newId(), code, ...t, from: a, to: z, acts: {}, fl: [], st: [] };
          state.trips.push(n); save(); shut(); render();
          box.scrollTo({ top: 0 }); setTimeout(() => open(n.id, box.querySelector(`[data-trip="${n.id}"]`)), 330);
        });
      };
    }
    function pickDates(a, z, onBack, done) {
      page('Quand pars-tu ?', `<div class="vcal"><div class="vcal-h"><button data-m="-1" aria-label="Mois précédent">${BACK}</button><b></b><button data-m="1" aria-label="Mois suivant"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div><div class="vcal-w">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<i>${x}</i>`).join('')}</div><div class="vcal-g"></div></div><p class="vcal-r"></p><button class="vbtn go" id="vok">Valider</button>`, onBack);
      let m = day((a || today()).slice(0, 8) + '01');
      const G = W.querySelector('.vcal-g');
      const draw = dir => {
        W.querySelector('.vcal-h b').textContent = m.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
        const n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), p = iso(m).slice(0, 8);
        G.innerHTML = '<i></i>'.repeat((m.getDay() + 6) % 7) + Array.from({ length: n }, (_, i) => { const d = p + String(i + 1).padStart(2, '0'); return `<button data-d="${d}" class="${d === a ? 'a ' : ''}${d === (z || a) ? 'z ' : ''}${z && d > a && d < z ? 'in ' : ''}${d === today() ? 'now' : ''}"><span>${i + 1}</span></button>`; }).join('');
        if (dir) G.animate([{ opacity: 0, transform: `translateX(${dir * 40}px)` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
        const nn = a && z ? gap(a, z) : 0;
        W.querySelector('.vcal-r').textContent = !a ? 'Touche ton jour de départ' : !z ? 'Puis ton jour de retour' : `${range({ from: a, to: z })} · ${nn ? `${nn} nuit${nn > 1 ? 's' : ''}` : 'une journée'}`;
        $('#vok').disabled = !(a && z);
      };
      W.querySelector('.vcal').onclick = e => {
        const s = e.target.closest('[data-m]'), d = e.target.closest('[data-d]');
        if (s) { m.setMonth(m.getMonth() + +s.dataset.m); return draw(+s.dataset.m); }
        if (!d) return;
        const v = d.dataset.d;
        if (!a || z || v < a) { a = v; z = null; } else if (gap(a, v) > 365) return toast('Un an maximum'); else z = v;
        draw();
      };
      $('#vok').onclick = () => done(a, z);
      draw();
    }
    const F = (id, label, type, v = '', ph = '') => `<label class="vfd"><span>${label}</span><input id="${id}" type="${type}" value="${esc(v)}" placeholder="${esc(ph)}" autocomplete="off"${type === 'text' ? ' maxlength="300"' : ''}></label>`;
    const val = id => $('#' + id).value.trim();
    function form(h, fields, del, ok) {
      page(h, `<form>${fields}<button class="vbtn go">Enregistrer</button>${del ? '<button type="button" class="vbtn no" id="vdel">Supprimer</button>' : ''}</form>`, null);
      W.querySelector('form').onsubmit = e => { e.preventDefault(); if (ok() !== false) { save(); shut(); } };
      if (del) $('#vdel').onclick = () => { del(); save(); shut(); };
    }
    function editAct(i) {
      const l = cur.acts[sel] || [], a = l[i];
      const re = () => { if (!(cur.acts[sel] || []).length) delete cur.acts[sel]; acts(); days(); discover(); };
      form(a ? "Modifier l'activité" : 'Nouvelle activité', F('va-n', 'Activité', 'text', a && a.n, 'Visite du château') + F('va-t', 'Heure, si tu la connais', 'time', a && a.t) + F('va-u', 'Lien Google Maps ou site', 'text', a && a.u, 'Colle le lien ici'), a && (() => { l.splice(i, 1); re(); }), () => {
        if (!val('va-n')) { toast('Donne un nom à l\'activité'); return false; }
        const x = { n: val('va-n'), t: val('va-t'), ok: a ? a.ok : 0, u: (val('va-u').match(/https?:\/\/\S+/i) || [''])[0] };
        if (val('va-u') && !x.u) { toast('Ce lien ne marche pas'); return false; }
        a ? l[i] = x : l.push(x);
        l.sort((p, r) => (p.t || '').localeCompare(r.t || '')); cur.acts[sel] = l; re();
      });
    }
    function editFl(i) {
      const x = cur.fl[i], A = fr(orig), B = title(cur), ret = !x && cur.fl.length === 1;
      const d = x || { a: ret ? cur.fl[0].b : A, b: ret ? cur.fl[0].a : B, d: ret ? cur.to : cur.from, t1: '', t2: '', n: '' };
      form(x ? 'Modifier le vol' : ret ? 'Vol retour' : 'Ton vol', `<div class="v2">${F('vf-a', 'Départ', 'text', d.a, 'Bruxelles')}${F('vf-1', 'Heure', 'time', d.t1)}</div><div class="v2">${F('vf-b', 'Arrivée', 'text', d.b, 'Lisbonne')}${F('vf-2', 'Heure', 'time', d.t2)}</div>${F('vf-d', 'Date', 'date', d.d)}${F('vf-n', 'Numéro de vol', 'text', d.n, 'SN 3815')}`, x && (() => { cur.fl.splice(i, 1); flights(); }), () => {
        if (!val('vf-a') || !val('vf-b')) { toast('Indique le départ et l\'arrivée'); return false; }
        const v = { a: val('vf-a'), b: val('vf-b'), d: val('vf-d'), t1: val('vf-1'), t2: val('vf-2'), n: val('vf-n'), ...(x && x.q ? { q: x.q } : {}) };
        x ? cur.fl[i] = v : cur.fl.push(v);
        cur.fl.sort((p, r) => (p.d + p.t1).localeCompare(r.d + r.t1)); flights();
      });
    }
    function editSt(i) {
      const s = cur.st[i];
      form(s ? 'Modifier le logement' : 'Ton logement', F('vs-u', 'Lien Airbnb ou autre', 'text', s && s.u, 'Colle le lien ici') + F('vs-n', 'Nom', 'text', s && s.n, 'Appartement dans le centre') + F('vs-i', 'À retenir', 'text', s && s.i, 'Arrivée dès 15:00, code 1234'), s && (() => { cur.st.splice(i, 1); stays(); }), () => {
        const raw = val('vs-u'), u = (raw.match(/https?:\/\/\S+/i) || [])[0] || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(raw) ? 'https://' + raw : '');
        if (raw && !u) { toast('Ce lien ne marche pas'); return false; }
        if (!u && !val('vs-n')) { toast('Ajoute un lien ou un nom'); return false; }
        const v = { u, n: val('vs-n') || (/airbnb/i.test(u) ? 'Logement Airbnb' : 'Logement'), i: val('vs-i') };
        if (s && s.p && s.u === u) v.p = s.p;
        s ? cur.st[i] = v : cur.st.push(v); stays(); grab(v);
      });
    }

    W.addEventListener('click', e => { if (e.target.closest('[data-w]')) wback(); });
    $('#vt-add').onclick = () => pickCountry();
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset, t = state.trips.find(x => x.id === (d.back || d.nogo));
      if ('new' in d) return pickCountry();
      if (d.plan) return pickCity(d.plan, null);
      if (d.trip) return open(d.trip, b);
      if (!t) return;
      t.done = 1;
      if (d.nogo) state.trips = state.trips.filter(x => x !== t);
      else {
        if (!isVisited(t.code)) setVisited(t.code, true, day(t.to).getFullYear());
        if (t.city && t.wn === t.city) addCity(t.code, t.city, t.c);
      }
      save(); render();
    });
    D.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || !cur || D.classList.contains('out')) return;
      const d = b.dataset, t = cur;
      if (d.day) { sel = d.day; D.querySelectorAll('[data-day]').forEach(x => x.classList.toggle('on', x === b)); b.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); meteo(); acts(true); return; }
      if (d.ck) { const a = t.acts[sel][+d.ck]; a.ok = a.ok ? 0 : 1; b.parentNode.classList.toggle('ok', !!a.ok); return save(); }
      if (d.ea) return editAct(+d.ea);
      if (d.see) {
        const x = dis[t.c.map(v => v.toFixed(2)).join()].l[+d.see], on = !planned(x.n);
        if (on) (t.acts[sel] || (t.acts[sel] = [])).push({ n: x.n, t: '', ok: 0, u: maps(`${x.n}, ${place(t)}`) });
        else Object.keys(t.acts).forEach(k => { t.acts[k] = t.acts[k].filter(a => a.n !== x.n); if (!t.acts[k].length) delete t.acts[k]; });
        if (on) t.acts[sel].sort((a, z) => (a.t || '').localeCompare(z.t || ''));
        b.classList.toggle('on', on); save(); acts(); days();
        return toast(on ? `Ajouté au ${f(sel, { weekday: 'long', day: 'numeric' })}` : 'Retiré du programme');
      }
      if (d.ef) return editFl(+d.ef);
      if (d.pass) return (cur.fl[+d.pass].q || []).length ? showPass(cur.fl[+d.pass]) : addPass(cur.fl[+d.pass]);
      if (d.es) return editSt(+d.es);
      if (d.sp) { picOf = t.st[+d.sp]; $('#vs-file').value = ''; return $('#vs-file').click(); }
      if (d.act === 'close') return close();
      if (d.act === 'act') return editAct();
      if (d.act === 'fl') return editFl();
      if (d.act === 'st') return editSt();
      if (d.act === 'dates') return pickDates(t.from, t.to, null, (a, z) => {
        const o = {}, n = gap(a, z);
        Object.keys(t.acts).sort().forEach(k => { const nk = plus(a, Math.max(0, Math.min(n, gap(t.from, k)))); o[nk] = (o[nk] || []).concat(t.acts[k]); });
        Object.assign(t, { from: a, to: z, acts: o }); if (z >= today()) delete t.done;
        save(); shut(); render(); open(t.id);
      });
      if (d.act === 'del' && await ask(`Supprimer le voyage à ${title(t)} ?`, 'Supprimer')) { state.trips = state.trips.filter(x => x !== t); save(); close(); }
    });

    /* cartes d'embarquement : le code est repéré, recadré puis relu pour être sûr qu'il passe */
    const P = $('#vp');
    let passOf = null;
    const zxing = () => (window.ZXing ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/zxing.js'; s.onload = ok; s.onerror = no; document.head.append(s); }));
    const draw = (src, x, y, w, h, W0, H0, pad = 0) => { const c = document.createElement('canvas'), g = (c.width = Math.round(W0 + pad * 2), c.height = Math.round(H0 + pad * 2), c.getContext('2d')); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, x, y, w, h, pad, pad, W0, H0); return c; };
    function decode(c) {
      const Z = window.ZXing, B = Z.BarcodeFormat, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, l = new Uint8ClampedArray(c.width * c.height);
      for (let i = 0, j = 0; j < l.length; i += 4, j++) l[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
      const src = new Z.RGBLuminanceSource(l, c.width, c.height), hints = new Map([[Z.DecodeHintType.TRY_HARDER, true]]);
      for (const R of [Z.QRCodeReader, Z.AztecCodeReader, Z.PDF417Reader, Z.DataMatrixReader])
        for (const Bin of [Z.HybridBinarizer, Z.GlobalHistogramBinarizer]) { try { const r = new R().decode(new Z.BinaryBitmap(new Bin(src)), hints); if (r && r.getText()) return r; } catch {} }
      return null;
    }
    async function readPass(file) {
      const url = URL.createObjectURL(file);
      try {
        const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; }), w = im.naturalWidth, h = im.naturalHeight;
        await zxing();
        for (const max of [1500, 900, 2400]) {
          const k = Math.min(1, max / Math.max(w, h));
          if (max > 1500 && k === 1 && Math.max(w, h) <= 1500) break;
          const r = decode(draw(im, 0, 0, w, h, w * k, h * k)), pt = r && (r.getResultPoints() || []).filter(Boolean);
          if (!r || pt.length < 2) continue;
          const xs = pt.map(p => p.getX() / k), ys = pt.map(p => p.getY() / k), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
          const long = Math.max(x1 - x0, y1 - y0), flat = Math.min(x1 - x0, y1 - y0) < long * .5 ? .25 : 1;
          for (const f of [.34, .5, .8]) {
            const m = long * f * flat, a = Math.max(0, x0 - m), b = Math.max(0, y0 - m), cw = Math.min(w, x1 + m) - a, ch = Math.min(h, y1 + m) - b, z = Math.min(1, 900 / Math.max(cw, ch));
            const c = draw(im, a, b, cw, ch, cw * z, ch * z, 24), again = decode(c);
            if (again && again.getText() === r.getText()) { const png = c.toDataURL('image/png'); return { i: png.length < 9e4 ? png : c.toDataURL('image/jpeg', .9), t: r.getText() }; }
          }
        }
        const k = Math.min(1, 1300 / Math.max(w, h));
        return { i: draw(im, 0, 0, w, h, w * k, h * k).toDataURL('image/jpeg', .82), t: '' };
      } finally { URL.revokeObjectURL(url); }
    }
    const addPass = x => { passOf = x; $('#vp-file').value = ''; $('#vp-file').click(); };
    $('#vp-file').onchange = async e => {
      const file = e.target.files[0], x = passOf; if (!file || !x) return;
      busy(true);
      await new Promise(r => setTimeout(r, 60));
      let r; try { r = await readPass(file); } catch { busy(false); return toast('Image illisible'); }
      busy(false);
      // format IATA des cartes d'embarquement : prénom, vol et siège à positions fixes
      const b = /^M\d.{20}/.test(r.t) && r.t.length >= 52 ? r.t : '', first = b && (b.slice(2, 22).split('/')[1] || '').trim().replace(/\s?(MR|MRS|MS|MISS|MSTR)$/, '').toLowerCase();
      const p = { i: r.i, s: b ? b.slice(48, 52).trim().replace(/^0+/, '') : '', p: first ? first[0].toUpperCase() + first.slice(1) : '' }, n0 = x.n;
      (x.q || (x.q = [])).push(p);
      if (b && !x.n) x.n = `${b.slice(36, 39).trim()} ${b.slice(39, 44).trim().replace(/^0+/, '')}`;
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { x.q.pop(); x.n = n0; return toast('Plus assez de place pour cette image'); }
      if (cur) flights();
      showPass(x, x.q.length - 1);
      if (!r.t) toast('Code non repéré, image gardée entière');
    };
    const bright = on => { try { const p = Plugins.Screen && Plugins.Screen.bright({ on }); p && p.catch && p.catch(() => {}); } catch {} };
    function showPass(x, at = 0) {
      passOf = x;
      P.innerHTML = `<div class="vp-top"><button data-p="x" aria-label="Fermer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button><button data-p="del">Retirer</button></div>
        <h2>${esc(x.a)}<svg viewBox="0 0 24 24"><path d="M4 12h16M14 6l6 6-6 6"/></svg>${esc(x.b)}</h2><p class="vp-s">${[x.d && f(x.d, { day: 'numeric', month: 'long' }), x.t1, esc(x.n)].filter(Boolean).join(' · ')}</p>
        <div class="vp-l">${x.q.map(p => `<figure><img src="${p.i}" alt="Code de la carte d'embarquement"><figcaption>${[esc(p.p), p.s && `Siège ${esc(p.s)}`].filter(Boolean).join(' · ')}</figcaption></figure>`).join('')}</div>
        <div class="vp-d">${x.q.length > 1 ? x.q.map(() => '<i></i>').join('') : ''}</div><button class="vbtn" data-p="add">${PLUS}Ajouter un passager</button>`;
      const l = P.querySelector('.vp-l'), dots = () => P.querySelectorAll('.vp-d i').forEach((d, i) => d.classList.toggle('on', i === Math.round(l.scrollLeft / l.clientWidth)));
      l.onscroll = dots; P.classList.add('show'); l.scrollLeft = at * l.clientWidth; dots(); bright(true);
    }
    const hidePass = () => { P.classList.remove('show'); bright(false); };
    P.addEventListener('click', async e => {
      const b = e.target.closest('[data-p]'), x = passOf; if (!b || !x) return;
      if (b.dataset.p === 'x') return hidePass();
      if (b.dataset.p === 'add') return addPass(x);
      const l = P.querySelector('.vp-l'), i = Math.round(l.scrollLeft / l.clientWidth);
      if (!await ask('Retirer cette carte d\'embarquement ?', 'Retirer')) return;
      x.q.splice(i, 1); save(); if (cur) flights();
      x.q.length ? showPass(x, Math.max(0, i - 1)) : hidePass();
    });

    /* fusion d'une sauvegarde : on ne garde que ce qui a la bonne forme */
    const S = (v, n = 300) => String(v == null ? '' : v).slice(0, n), DAY = /^\d{4}-\d\d-\d\d$/, HM = v => (/^\d\d:\d\d$/.test(v) ? v : '');
    function merge(list) {
      (Array.isArray(list) ? list : []).forEach(t => {
        if (!t || !known(t.code) || !DAY.test(t.from) || !DAY.test(t.to) || t.to < t.from || !/^[\w-]+$/.test(t.id) || state.trips.some(x => x.id === t.id)) return;
        const A = {};
        Object.entries(t.acts || {}).forEach(([d, l]) => { if (DAY.test(d) && Array.isArray(l)) A[d] = l.filter(Boolean).map(a => ({ n: S(a.n), t: HM(a.t), ok: a.ok ? 1 : 0, u: /^https?:\/\//i.test(a.u) ? S(a.u, 2000) : '' })); });
        const arr = v => (Array.isArray(v) ? v.filter(Boolean) : []);
        const c = arr(t.c).map(Number);
        state.trips.push({ id: t.id, code: t.code, city: S(t.city), wn: S(t.wn), c: c.length === 2 && c.every(isFinite) ? c : [], from: t.from, to: t.to, acts: A,
          fl: arr(t.fl).map(x => ({ a: S(x.a), b: S(x.b), d: DAY.test(x.d) ? x.d : '', t1: HM(x.t1), t2: HM(x.t2), n: S(x.n), q: arr(x.q).filter(p => /^data:image\/(png|jpeg);base64,[\w+/=]+$/.test(p.i)).map(p => ({ i: p.i, s: S(p.s, 5), p: S(p.p, 40) })) })),
          st: arr(t.st).map(x => ({ n: S(x.n), i: S(x.i), u: /^https?:\/\//i.test(x.u) ? S(x.u, 2000) : '', ...(/^data:image\/jpeg;base64,[\w+/=]+$/.test(x.p) ? { p: x.p } : {}) })), ...(t.done ? { done: 1 } : {}) });
      });
    }
    /* des changements arrivent du PC pendant que la page est affichée */
    function refresh(P) {
      if (!cur) { if (current === 'trips') render(); return; }
      const t = cur, ks = Object.keys(P);
      if (!state.trips.includes(t)) return close();
      if (!ks.some(k => k.split(':')[1] === t.id)) return;
      if (P[`t:${t.id}`]) { const y = q('.vd-sc').scrollTop; open(t.id); q('.vd-sc').scrollTop = y; return; }
      days(); acts(); flights(); stays();
    }
    return { render: () => { if (!cur) render(); }, back: () => close(), wback, merge, refresh, busy: () => W.classList.contains('show') };
  })();

  /* ---------- Bouton retour Android ---------- */
  try {
    Plugins.App && Plugins.App.addListener('backButton', () => {
      if ($('#confirm').classList.contains('show')) return closeConfirm(false);
      if (cpOpen()) return closeColor();
      if ($('#onboard').classList.contains('show')) { if (!onboardFirst) closeOnboard(); return; }
      if ($('#years').classList.contains('show')) return yearResolve ? closeYears(undefined) : hideModal();
      if (story.open) return closeViewer();
      if (pvOpen()) return closePhoto();
      if (galleryOpen()) return closeGallery();
      if ($('#citypick').classList.contains('show')) return closeCityPick();
      if (placing) return stopPlacing();
      if (finderOpen()) return closeFinder();
      if (sheet.open) return closeSheet();
      if (trips.wback()) return;
      if (current === 'trips' && trips.back()) return;
      if (current === 'flags' && cards.close()) return;
      if (current !== 'map') return show('map');
      Plugins.App.exitApp();
    });
  } catch {}

  /* ---------- Pays d'origine + animation de lancement ---------- */
  /* ---------- Animation de lancement ---------- */
  const intro = (() => {
    const el = $('#intro'), canvas = $('#intro-globe'), ctx = canvas.getContext('2d');
    const proj = d3.geoOrthographic().clipAngle(90);
    const path = d3.geoPath(proj, ctx);
    const C = { ocean: '#141414', ocean2: '#2a2a2a', land: '#D9D9D9', line: '#141414' };
    const stars = d3.range(110).map(() => [Math.random(), Math.random(), 0.5 + Math.random() * 1.3, Math.random()]);
    const PLANE = new Path2D('M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z');
    const TILT = -0.32;
    let W, H, dpr, skip = false;
    const size = () => {
      const r = el.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = r.width; H = r.height;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    };
    // position sur l'orbite de l'avion (ellipse inclinée autour du globe)
    const orbit = (X, Y, R, a) => {
      const ex = Math.cos(a) * R * 1.5, ey = Math.sin(a) * R * 0.42;
      return [X + ex * Math.cos(TILT) - ey * Math.sin(TILT), Y + ex * Math.sin(TILT) + ey * Math.cos(TILT), Math.sin(a)];
    };
    function drawPlane(X, Y, R, a, alpha, front) {
      if (alpha <= 0) return;
      for (let k = 14; k >= 1; k--) {
        const [x, y, z] = orbit(X, Y, R, a - k * 0.09);
        if ((z > 0) !== front) continue;
        ctx.globalAlpha = alpha * (1 - k / 15) * 0.8;
        ctx.beginPath(); ctx.arc(x, y, 1.1 + (1 - k / 15) * 1.6, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
      }
      const [x, y, z] = orbit(X, Y, R, a);
      if ((z > 0) !== front) return;
      const [x2, y2] = orbit(X, Y, R, a + 0.02);
      const s = (0.75 + 0.35 * z) * R / 90;
      ctx.globalAlpha = alpha;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(y2 - y, x2 - x) + Math.PI / 2);
      ctx.scale(s, s);
      ctx.translate(-11.5, -12);
      ctx.fillStyle = '#fff';
      ctx.fill(PLANE);
      ctx.restore();
    }
    function draw(o) {
      if (el.clientWidth !== W || el.clientHeight !== H) size();
      const X = W / 2, Y = H / 2 - 20 + (o.dy || 0), R = Math.min(W, H) * 0.25 * o.f;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      stars.forEach(([sx, sy, sr, ph]) => {
        const x = sx * W, y = sy * H;
        ctx.globalAlpha = o.stars * (0.25 + 0.6 * Math.abs(Math.sin(ph * 6 + performance.now() / 700)));
        ctx.beginPath(); ctx.arc(x, y, sr, 0, 7); ctx.fillStyle = C.land; ctx.fill();
      });
      drawPlane(X, Y, R, o.pa, o.plane, false);
      if (R > 0.5) {
        ctx.globalAlpha = o.a ?? 1;
        ctx.save();
        // étirement / écrasement façon dessin animé
        ctx.translate(X, Y); ctx.scale(o.sx, o.sy); ctx.translate(-X, -Y);
        proj.translate([X, Y]).scale(R).rotate(o.rot).precision(1.6);
        const sea = ctx.createRadialGradient(X - R * 0.35, Y - R * 0.4, R * 0.1, X, Y, R);
        sea.addColorStop(0, C.ocean2); sea.addColorStop(1, C.ocean);
        ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.fillStyle = sea; ctx.fill();
        const G = o.f > 2.5 ? MID : LO;
        ctx.beginPath(); path(G.land); ctx.fillStyle = C.land; ctx.fill();
        const g = GEO.get(state.home);
        if (o.hl > 0) {
          ctx.beginPath(); ((o.f > 2.5 ? null : LO.byC.get(state.home)) || g.feats).forEach(f => path(f));
          ctx.fillStyle = d3.interpolateRgb(C.land, colors.accent)(o.hl); ctx.fill();
        }
        ctx.beginPath(); path(G.borders); ctx.strokeStyle = C.line; ctx.lineWidth = 0.5; ctx.stroke();
        // reflet brillant
        const gl = ctx.createRadialGradient(X - R * 0.45, Y - R * 0.5, 0, X - R * 0.45, Y - R * 0.5, R * 0.7);
        gl.addColorStop(0, 'rgba(255,255,255,.16)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.fillStyle = gl; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = C.ocean; ctx.stroke();
        if (o.ring > 0 && o.ring < 1) {
          const p = proj(g.center);
          if (p) {
            ctx.globalAlpha = 1 - o.ring;
            ctx.beginPath(); ctx.arc(p[0], p[1], 4 + o.ring * R * 0.45, 0, 7);
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * (1 - o.ring) + 0.5; ctx.stroke();
          }
        }
        ctx.restore();
      }
      drawPlane(X, Y, R, o.pa, o.plane, true);
      ctx.globalAlpha = 1;
    }
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const run = (dur, fn) => new Promise(res => {
      const t0 = performance.now();
      const step = () => {
        const k = skip ? 1 : Math.min(1, (performance.now() - t0) / dur);
        fn(k);
        k < 1 ? requestAnimationFrame(step) : res();
      };
      requestAnimationFrame(step);
    });
    const seg = (k, a, b) => Math.max(0, Math.min(1, (k - a) / (b - a)));
    async function play() {
      const code = state.home, geo = GEO.get(code);
      skip = false;
      introAt = performance.now();
      el.style.opacity = '';
      el.classList.add('show');
      document.body.classList.add('intro');
      size();
      const nm = $('#intro-name');
      nm.classList.remove('out');
      nm.innerHTML = ''
        + 'NOMAD'.split('').map((l, i) => `<text x="${24 + i * 58}" y="70" style="--i:${i}">${l}</text>`).join('');
      const tx = [...nm.querySelectorAll('text')], ws = tx.map(t => t.getComputedTextLength() || 50);
      let x = 160 - (ws.reduce((a, b) => a + b, 0) + 8 * (ws.length - 1)) / 2;
      tx.forEach((t, i) => { t.setAttribute('x', x.toFixed(1)); x += ws[i] + 8; });
      globe.lookAt(code, geo.small ? 2.2 : 1);
      const target = [-geo.center[0], Math.max(-35, Math.min(35, -geo.center[1] * 0.6))];
      const close = [-geo.center[0], Math.max(-70, Math.min(70, -geo.center[1]))];
      const spin = d3.interpolate([target[0] - 540, 10], target);
      const soft = d3.easeBackOut.overshoot(1.6);
      // apparition en douceur depuis le noir, puis rebond, rotation et tour de l'avion
      await run(2500, k => {
        const kp = seg(k, 0, 0.36), w = Math.sin(seg(k, 0.12, 0.6) * Math.PI * 3) * (1 - seg(k, 0.12, 0.6)) * 0.08;
        draw({
          f: 0.55 + 0.45 * soft(kp), a: d3.easeCubicOut(seg(k, 0, 0.28)), sx: 1 + w, sy: 1 - w,
          rot: spin(d3.easeCubicOut(seg(k, 0, 0.78))),
          stars: d3.easeCubicIn(seg(k, 0, 0.4)),
          pa: -Math.PI * 0.85 + d3.easeSinInOut(seg(k, 0.16, 1)) * Math.PI * 2.3,
          plane: seg(k, 0.16, 0.26) * (1 - seg(k, 0.88, 1)),
          hl: 0, ring: seg(k, 0.66, 0.94),
        });
      });
      await run(450, () => draw({ f: 1, sx: 1, sy: 1, rot: target, stars: 1, pa: 0, plane: 0, hl: 0, ring: 1 }));
      nm.classList.add('out');
      // zoom marqué sur le pays d'origine
      const mn = Math.min(W, H), ang = Math.sqrt(Math.max(geo.area, 2e-6) / Math.PI);
      const zApp = Math.max(2.5, Math.min(36, (0.16 * mn / ang) / globe.base()));
      const fEnd = Math.max(2, (zApp * globe.base()) / (0.25 * mn));
      const toClose = d3.interpolate(target, close);
      await run(300, k => {
        const q = d3.easeSinInOut(k);
        draw({ f: 1 - 0.07 * q, sx: 1 + 0.04 * q, sy: 1 - 0.04 * q, rot: target, stars: 1, pa: 0, plane: 0, hl: 0, ring: 0 });
      });
      await run(1300, k => {
        const q = d3.easeCubicInOut(k);
        draw({ f: 0.93 * Math.pow(fEnd / 0.93, q), dy: 26 * q, sx: 1, sy: 1, rot: toClose(d3.easeCubicOut(k)), stars: 1 - q, pa: 0, plane: 0, hl: 0, ring: 0 });
      });
      // même cadrage sur la vraie carte, fondu enchaîné puis léger recul
      globe.lookAt(code, zApp);
      globe.reveal(code, C.land, 380, 2000);
      globe.hold(4500);
      document.body.classList.remove('intro');
      await run(550, k => { el.style.opacity = String(1 - d3.easeSinInOut(k)); });
      el.classList.remove('show');
      el.style.opacity = '';
      await wait(0);
    }
    el.addEventListener('click', () => { skip = true; });
    return { play };
  })();
  let introAt = 0;
  const playIntro = () => intro.play();

  let onboardFirst = false;
  function openOnboard(first) {
    onboardFirst = first;
    $('#onboard-title').textContent = first ? 'Bienvenue sur Nomad' : "Pays d'origine";
    $('#onboard-close').hidden = first;
    const ul = $('#onboard-list');
    if (!ul.children.length) {
      ul.innerHTML = COUNTRIES.map(c =>
        `<li data-q="${searchKey(c)}"><button data-home="${c.c}"><img src="${flagSrc(c.c)}" alt="" loading="lazy"><span>${c.name}</span></button></li>`).join('');
    }
    $$('[data-home]', ul).forEach(b => b.classList.toggle('on', b.dataset.home === state.home));
    $('#onboard-search').value = '';
    $$('li', ul).forEach(li => { li.hidden = false; });
    $('#onboard').classList.add('show');
  }
  const closeOnboard = () => $('#onboard').classList.remove('show');
  $('#onboard-close').onclick = closeOnboard;
  $('#onboard-search').addEventListener('input', e => {
    const q = norm(e.target.value.trim());
    $$('#onboard-list li').forEach(li => { li.hidden = !!q && !li.dataset.q.includes(q); });
  });
  $('#onboard-list').addEventListener('click', e => {
    const b = e.target.closest('[data-home]');
    if (!b) return;
    const code = b.dataset.home;
    state.home = code;
    if (!isVisited(code)) state.visited[code] = Date.now();
    save();
    renderCounters();
    updateVisitedUI(code);
    renderSettings();
    closeOnboard();
    if (onboardFirst) setTimeout(playIntro, 350);
  });
  $('#home-row').onclick = () => openOnboard(false);

  /* ---------- Démarrage ---------- */
  // pré-calcul des tuiles détaillées pendant les temps morts (pas d'à-coup au premier zoom)
  setTimeout(() => {
    const jobs = [() => landTiles(MID), () => landTiles(HI), ...[MID, HI].flatMap(G => visitedGeo().map(c => () => countryTiles(G, c)))];
    const idle = window.requestIdleCallback || (f => setTimeout(() => f({ timeRemaining: () => 8 }), 60));
    const step = d => { while (jobs.length && d.timeRemaining() > 4) jobs.shift()(); if (jobs.length) idle(step); };
    idle(step);
  }, 3000);
  state.mode = 'globe';
  applyTheme();
  renderSettings();
  renderCounters();
  syncMode();
  setTimeout(() => cards.preload(), 9000);
  if (state.home && byCode.has(state.home)) playIntro();
  else { $("#intro").classList.remove("show"); document.body.classList.remove("intro"); openOnboard(true); }
  window.addEventListener('resize', () => {
    globe.resize();
    plan.invalidate();
    if (current === 'map' && state.mode === 'plan') plan.init();
    if (current === 'passport') { ppGlobe.start(); carousel.lay(); }
  });
  const redrawAll = () => {
    // intro bloquée (app mise en arrière-plan pendant l'animation) : on la termine
    if (document.body.classList.contains('intro') && performance.now() - introAt > 8000) {
      $('#intro').classList.remove('show');
      document.body.classList.remove('intro');
    }
    if (!document.body.classList.contains('intro')) {
      const v = $('#veil'); v.getAnimations().forEach(a => a.cancel()); v.style.opacity = 0;
    }
    // force le navigateur à repeindre toute la page
    document.body.style.transform = 'translateZ(0)';
    requestAnimationFrame(() => { document.body.style.transform = ''; });
    globe.resize(); globe.dirty = true;
    plan.redraw();
    if (globe.active) globe.start();
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) requestAnimationFrame(() => { redrawAll(); if (current === 'passport') ppGlobe.start(); }); });
  $('#plan').addEventListener('contextrestored', redrawAll);
  try { Plugins.App && Plugins.App.addListener('resume', () => requestAnimationFrame(redrawAll)); } catch {}
  migratePhotos().catch(() => {}).then(() => PhotoDB.counts()).then(c => { photoCounts = c; renderPhotoCounts(); }).catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
