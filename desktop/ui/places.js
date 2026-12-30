/* pays pas encore visité : ses lieux connus, photos de Wikimedia Commons ; f = [nom, fichier, dossier] */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const API = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist%7CLicenseShortName&titles=File:';
let sites = null, spots = [], turn = 0;

const thumb = (f, w) => { const n = encodeURIComponent(f[1]); return `https://upload.wikimedia.org/wikipedia/commons/thumb/${f[2]}/${n}/${w}px-${n}`; };
/* l'original peut être plus petit que la taille demandée : Commons choisit alors lui-même */
const load = (im, f, w, ok, ko) => {
  const alt = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f[1])}?width=${w}`, next = [[alt, 0], [thumb(f, w), 2500], [alt, 6000]];
  im.onload = ok; im.onerror = () => { const n = next.shift(); if (!n) return ko && ko(); setTimeout(() => { if (im.isConnected) im.src = n[0]; }, n[1]); }; im.src = thumb(f, w);
};

export async function places(c, current) {
  const me = ++turn; spots = [];
  try { sites = sites || await (await fetch('places.json')).json(); } catch { return; }
  const box = $('.wk'); if (me !== turn || !current() || !box) return;
  const l = sites[c] || []; if (!l.length || !navigator.onLine) return; spots = l;
  box.innerHTML = `<h3 class="a" style="--n:4">À découvrir</h3><div class="wg">${l.map((f, i) => `<button class="a" style="--n:${Math.min(i, 4) + 4}" data-spot="${i}"><img alt=""><span>${esc(f[0])}</span></button>`).join('')}</div>`;
  $$('.wk img').forEach((im, i) => load(im, l[i], i ? 500 : 960, () => im.parentElement.classList.add('ok'), () => { if (im.parentElement) im.parentElement.replaceWith(); if (!$('.wg button')) box.innerHTML = ''; }));
}

export async function seeSpot(i, arrows) {
  const l = spots, n = l.length, k = (i + n) % n, f = l[k], S = $('#see'); if (!f) return;
  S.innerHTML = `<img alt=""><div class="wc"><b>${esc(f[0])}</b><a href="https://commons.wikimedia.org/wiki/File:${encodeURIComponent(f[1])}" target="_blank">Wikimedia Commons</a></div>${n > 1 ? `<button class="arr l" data-m="-1">${arrows[0]}</button><button class="arr r" data-m="1">${arrows[1]}</button>` : ''}<div class="acts"><button class="btn" data-x>Fermer</button></div>`;
  load($('#see > img'), f, 1280); const link = $('.wc a'); S.classList.add('on');
  S.onclick = e => { const b = e.target.closest('button'); if (b && b.dataset.m) return seeSpot(k + +b.dataset.m, arrows); if (b || e.target === S) S.classList.remove('on'); };
  try {
    const q = Object.values((await (await fetch(API + encodeURIComponent(f[1]))).json()).query.pages)[0].imageinfo[0].extmetadata, text = x => (new DOMParser().parseFromString((x || {}).value || '', 'text/html').body.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60), a = text(q.Artist);
    link.textContent = [a && 'Photo : ' + a, text(q.LicenseShortName), 'Wikimedia Commons'].filter(Boolean).join(', ');
  } catch {}
}
