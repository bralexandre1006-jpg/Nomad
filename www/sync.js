/* Synchro téléphone <-> PC : cœur commun aux deux apps, sans réseau ni affichage.
   Chaque donnée a une clé et une date de modification ; la plus récente gagne, une suppression est gardée comme telle. */
window.NomadSync = (() => {
  const DEF = { color: '#2EBD59', cityColor: '#FFC93C', wishColor: '#FF5A5F', showWish: true, autoRotate: true, home: null };
  const sort = v => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, sort(v[k])])) : v);
  const canon = v => JSON.stringify(sort(v));
  const hash = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v), str = (v, n = 300) => String(v == null ? '' : v).slice(0, n), num = v => typeof v === 'number' && isFinite(v);
  const DAY = /^\d{4}-\d\d-\d\d$/, ID = /^[\w-]{1,80}$/, hm = v => (/^\d\d:\d\d$/.test(v) ? v : ''), web = v => (/^https?:\/\//i.test(v) ? str(v, 2000) : ''), list = v => (Array.isArray(v) ? v.filter(isObj) : []), pt = v => (Array.isArray(v) && v.length === 2 && v.every(num) ? [v[0], v[1]] : null);

  /* état de l'app -> entrées à plat */
  function flatten(state, photos) {
    const o = {};
    Object.entries(state.visited || {}).forEach(([c, t]) => { const y = (state.years || {})[c]; o[`v:${c}`] = { t: Number(t) || 1, ...(y ? { y: Number(y) } : {}) }; });
    Object.entries(state.wish || {}).forEach(([c, t]) => { if (!(state.visited || {})[c]) o[`w:${c}`] = Number(t) || 1; });
    Object.entries(state.cities || {}).forEach(([c, l]) => (l || []).forEach(x => { o[`c:${c}:${x.n}`] = x.c; }));
    (state.trips || []).forEach(t => {
      o[`t:${t.id}`] = { code: t.code, city: t.city || '', wn: t.wn || '', c: t.c || [], from: t.from, to: t.to, done: t.done ? 1 : 0 };
      Object.entries(t.acts || {}).forEach(([d, l]) => { if (l && l.length) o[`d:${t.id}:${d}`] = l; });
      if ((t.fl || []).length) o[`f:${t.id}`] = t.fl; if ((t.st || []).length) o[`h:${t.id}`] = t.st;
    });
    Object.keys(DEF).forEach(k => { o[`s:${k}`] = state[k] === undefined ? DEF[k] : state[k]; });
    (photos || []).forEach(({ blob, thumb, thumbData, part, tf, ...p }) => { o[`p:${p.id}`] = p; });
    return o;
  }

  /* ce qui a changé ici depuis la dernière synchro */
  function detect(state, photos, meta, now) {
    let k = meta && isObj(meta.k) ? { ...meta.k } : null, clock = Math.max(now, ((meta && meta.clock) || 0) + 1); const L = flatten(state, photos), live = p => Object.keys(k || {}).filter(x => x.startsWith(p) && k[x][1]).length;
    /* données locales disparues d'un coup (réinstallation, stockage vidé) : on récupère, on ne propage pas de suppression */
    if (k && !Object.keys(state.visited || {}).length && !(state.trips || []).length && !state.home && live('v:') + live('t:') > 1) k = null;
    const first = !k, M = k || {};
    if (!photos || (!photos.length && live('p:') > 3)) Object.keys(M).forEach(x => { if (x.startsWith('p:')) delete M[x]; });
    Object.entries(L).forEach(([x, v]) => {
      const h = hash(canon(v));
      if (!M[x]) { if (x.startsWith('s:') && canon(DEF[x.slice(2)]) === canon(v)) return; M[x] = [first ? 1 : clock, h]; } else if (M[x][1] !== h) M[x] = [Math.max(clock, M[x][0] + 1), h];
    });
    Object.keys(M).forEach(x => { if (!(x in L) && M[x][1]) M[x] = [Math.max(clock, M[x][0] + 1), '']; });
    return { M, L, clock, first };
  }

  /* vérification de la forme : rien d'inattendu n'entre dans l'app */
  function clean(key, v, known) {
    const [p, a, ...r] = key.split(':'), b = r.join(':');
    if (p === 'v') return known(a) && isObj(v) ? { t: Number(v.t) || 1, ...(Number(v.y) > 1900 && Number(v.y) < 2200 ? { y: Number(v.y) } : {}) } : null;
    if (p === 'w') return known(a) ? Number(v) || 1 : null;
    if (p === 'c') return known(a) && b ? pt(v) : null;
    if (p === 's') return a === 'home' ? (v === null || known(v) ? v : undefined) : /olor$/.test(a) ? (/^#[0-9a-f]{6}$/i.test(v) ? v : undefined) : a in DEF && typeof v === 'boolean' ? v : undefined;
    if (!ID.test(a)) return null;
    if (p === 't') return isObj(v) && known(v.code) && DAY.test(v.from) && DAY.test(v.to) && v.from <= v.to ? { code: v.code, city: str(v.city), wn: str(v.wn), c: pt(v.c) || [], from: v.from, to: v.to, done: v.done ? 1 : 0 } : null;
    if (p === 'd') return DAY.test(b) ? list(v).map(x => ({ n: str(x.n), t: hm(x.t), ok: x.ok ? 1 : 0, u: web(x.u) })) : null;
    if (p === 'f') return list(v).map(x => ({ a: str(x.a), b: str(x.b), d: DAY.test(x.d) ? x.d : '', t1: hm(x.t1), t2: hm(x.t2), n: str(x.n), q: list(x.q).filter(q => /^data:image\/(png|jpeg);base64,[\w+/=]+$/.test(q.i)).map(q => ({ i: q.i, s: str(q.s, 5), p: str(q.p, 40) })) }));
    if (p === 'h') return list(v).map(x => ({ n: str(x.n), i: str(x.i), u: web(x.u), ...(/^data:image\/jpeg;base64,[\w+/=]+$/.test(x.p) ? { p: x.p } : {}) }));
    if (p === 'p') { if (!isObj(v) || v.id !== a || !known(v.country)) return null; const o = {}; Object.entries(v).forEach(([k, x]) => { if (/^\w{1,24}$/.test(k) && k !== 'thumbData' && k !== 'part' && k !== 'tf' && (num(x) || typeof x === 'boolean' || typeof x === 'string')) o[k] = typeof x === 'string' ? str(x, 400) : x; }); return ['file', 'thumbFile'].every(k => o[k] === undefined || /^photos\/[\w-][\w.-]*$/.test(o[k])) ? o : null; }
    return null;
  }

  /* entrées plus récentes chez l'autre appareil */
  function incoming({ M, L }, docs, known) {
    const P = {};
    docs.forEach(d => {
      if (!d || d.app !== 'nomad-sync' || !isObj(d.e)) return;
      Object.entries(d.e).forEach(([k, x]) => {
        if (!Array.isArray(x) || !num(x[0]) || k === '__proto__') return; const [m, raw] = x, mine = P[k] || (M[k] ? [M[k][0], M[k][1] ? L[k] : null] : null);
        const v = raw === null && k[0] !== 's' ? null : clean(k, raw, known); if (v === undefined || (v === null && raw !== null)) return;
        if (mine && (m < mine[0] || (m === mine[0] && (canon(v) === canon(mine[1]) || !better(v, mine[1]))))) return;
        P[k] = [m, v];
      });
    });
    return P;
  }
  /* même date des deux côtés (première synchro) : on garde la version la plus complète */
  const better = (a, b) => { if (b === null) return a !== null; if (a === null) return false; const x = canon(a), y = canon(b); return x.length !== y.length ? x.length > y.length : x > y; };

  /* applique au state (objets modifiés sur place) ; les photos sont rendues à l'app */
  function apply(state, P) {
    const add = [], del = [], R = { v: 0, w: 1, c: 2, t: 3, d: 4, f: 5, h: 6, s: 7, p: 8 };
    ['visited', 'years', 'wish', 'cities'].forEach(k => { if (!isObj(state[k])) state[k] = {}; }); if (!Array.isArray(state.trips)) state.trips = [];
    Object.entries(P).sort((a, b) => R[a[0][0]] - R[b[0][0]]).forEach(([key, [, v]]) => {
      const [p, a, ...r] = key.split(':'), b = r.join(':'), trip = () => state.trips.find(t => t.id === a);
      if (p === 'v') { if (v) { state.visited[a] = v.t; if (v.y) state.years[a] = v.y; else delete state.years[a]; delete state.wish[a]; } else { delete state.visited[a]; delete state.years[a]; } }
      if (p === 'w') { if (v && !state.visited[a]) state.wish[a] = v; else delete state.wish[a]; }
      if (p === 'c') { const l = (state.cities[a] || []).filter(x => x.n !== b || v), x = l.find(y => y.n === b); if (v) x ? (x.c = v) : l.push({ n: b, c: v }); if (l.length) state.cities[a] = l; else delete state.cities[a]; }
      if (p === 't') { const t = trip(); if (!v) { if (t) state.trips.splice(state.trips.indexOf(t), 1); } else { const { done, ...c } = v, n = t || { id: a, acts: {}, fl: [], st: [] }; Object.assign(n, c); if (done) n.done = 1; else delete n.done; if (!t) state.trips.push(n); } }
      if (p === 'd') { const t = trip(); if (t) { if (v && v.length) t.acts[b] = v; else delete t.acts[b]; } }
      if (p === 'f') { const t = trip(); if (t) t.fl = v || []; }
      if (p === 'h') { const t = trip(); if (t) t.st = v || []; }
      if (p === 's') state[a] = v;
      if (p === 'p') v ? add.push(v) : del.push(a);
    });
    return { add, del };
  }

  /* après application : carnet de dates à garder ici, et contenu du fichier à publier */
  function commit(state, photos, D, P) {
    const L = flatten(state, photos), M = { ...D.M }; let clock = D.clock;
    Object.entries(P).forEach(([k, [m]]) => { M[k] = [m, k in L ? hash(canon(L[k])) : '']; clock = Math.max(clock, m); });
    const e = {}; Object.keys(M).sort().forEach(k => { e[k] = [M[k][0], M[k][1] && k in L ? sort(L[k]) : k.startsWith('s:') ? DEF[k.slice(2)] : null]; });
    return { meta: { clock, k: M }, e, sum: hash(JSON.stringify(e)) };
  }
  /* une synchro complète ; « ad » relie à l'app : état, photos, carnet et accès Drive */
  const BASE = p => String(p).split('/').pop(), FILES = p => [p.file, p.thumbFile].filter(Boolean).map(BASE);
  async function run(ad, opt = {}) {
    const meta = ad.load() || {}; if (!meta.dev) meta.dev = hash(Math.random() + ':' + Math.random()); ['seen', 'wait'].forEach(k => { if (!isObj(meta[k])) meta[k] = {}; }); if (!Array.isArray(meta.gone)) meta.gone = [];
    const own = `nomad-sync-${meta.dev}.json`, store = () => ad.store(meta), purge = async () => { while (meta.gone.length) { await ad.photos.del(meta.gone[0]); meta.gone.shift(); } store(); };
    if (meta.gone.length) await purge();
    if (ad.dropped) ad.dropped().forEach(i => delete meta.wait[i]);
    const { files, metered } = await ad.drive.list(!!opt.interactive), remote = new Map(files.map(f => [f.name, f]));
    const local = async () => { const l = (await ad.photos.all()).filter(p => ID.test(p.id)), h = new Set(l.map(p => p.id)); Object.keys(meta.wait).forEach(i => { if (h.has(i)) delete meta.wait[i]; }); return l; };
    if (detect(ad.state, (await local()).concat(Object.values(meta.wait)), meta, Date.now()).first) meta.seen = {};
    const docs = [], seen = {};
    for (const f of files) {
      if (f.name === own || !NAME.test(f.name)) continue; if (meta.seen[f.name] === f.v) { seen[f.name] = f.v; continue; }
      try { docs.push(JSON.parse(await ad.drive.read(f.id))); seen[f.name] = f.v; } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
    }
    const mine = await local(); if (ad.busy()) return { later: true };
    /* d'ici à store(), aucune attente : l'utilisateur ne peut rien modifier au milieu */
    const all = mine.concat(Object.values(meta.wait)), D = detect(ad.state, all, meta, Date.now()), P = incoming(D, docs, ad.known), r = apply(ad.state, P), have = new Map(mine.map(p => [p.id, p])), put = [], ph = new Map(all.map(p => [p.id, p]));
    r.add.forEach(v => { const o = have.get(v.id); ph.set(v.id, v); if (o && o.file === v.file) put.push(v); else { if (o) have.delete(v.id); meta.wait[v.id] = v; } });
    r.del.forEach(i => { ph.delete(i); delete meta.wait[i]; have.delete(i); meta.gone.push(i); });
    const c = commit(ad.state, [...ph.values()], D, P); Object.assign(meta, c.meta, { seen }); const n = Object.keys(P).length; if (n) ad.save(); store();
    for (const v of put) await ad.photos.put(v);
    const dels = meta.gone.length; if (dels) await purge(); if (n) ad.changed(P, put.length + dels);
    if (c.sum !== meta.sum || !remote.has(own)) { await ad.drive.write(own, (remote.get(own) || {}).id || '', JSON.stringify({ app: 'nomad-sync', format: 1, e: c.e })); meta.sum = c.sum; store(); }
    const r2 = await media(ad, meta, remote, [...have.values()], !metered || ad.mobile());
    return { n, ...r2, wait: Object.keys(meta.wait).length };
  }

  /* fichiers : miniatures, puis photos, puis vidéos ; un échec n'arrête pas les autres, et on rend la main au bout de 20 s pour garder les données à jour */
  async function media(ad, meta, remote, mine, net) {
    const up = [], down = [], out = { sent: 0, got: 0, hold: 0, bad: 0, more: false }, end = Date.now() + 20000, rank = p => (p.type === 'video' ? 2 : 1), say = ad.progress || (() => {});
    mine.forEach(p => FILES(p).forEach((f, i) => { if (!remote.has(f)) up.push([i ? 0 : rank(p), p, f]); })); if (!net) { out.hold = new Set(up.map(x => x[1].id)).size; return out; }
    Object.values(meta.wait).forEach(p => { const id = x => (remote.get(BASE(x)) || {}).id; if (p.thumbFile && id(p.thumbFile) && ad.photos.preview) down.push([0, p, id]); if (p.file && id(p.file)) down.push([rank(p), p, id]); });
    if (ad.photos.lacks) ad.photos.lacks().forEach(p => { const id = x => (remote.get(BASE(x)) || {}).id; if (id(p.thumbFile)) down.push([0, p, id]); });
    const batch = async (l, dir, one) => {
      l.sort((a, b) => a[0] - b[0]); let i = 0, done = 0, row = 0, fatal = null; const total = l.length; if (!total) return;
      const work = async () => { while (i < total && !fatal) { if (Date.now() > end) { out.more = true; return; } const x = l[i++]; try { await one(x); row = 0; } catch (e) { if (/NEED_SIGNIN|HORS_LIGNE|BUSY/.test(e.message) || ++row > 5) fatal = e; else out.bad++; } say(dir, ++done, total); } };
      const cut = l.findIndex(x => x[0] === 2), small = cut < 0 ? total : cut; await Promise.all(Array.from({ length: Math.min(3, Math.max(1, small)) }, work)); if (fatal) throw fatal;
    };
    await batch(down, 'down', async ([k, p, id]) => { if (k) { if (await ad.photos.fetch(p, id)) { delete meta.wait[p.id]; ad.store(meta); out.got++; } } else if (await ad.photos.preview(p, id)) out.got++; }).finally(() => out.got && ad.changed({}, out.got));
    await batch(up, 'up', async ([, p, f]) => { await ad.photos.send(p, [f]); out.sent++; });
    return out;
  }
  const NAME = /^nomad-sync-[\w-]{4,40}\.json$/;
  return { run, flatten, detect, incoming, apply, commit };
})();
