/* node test/essai.js <exécutable> : ouvre le logiciel compilé, importe une sauvegarde et vérifie les pages */
const { _electron } = require('playwright-core'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert');
const exe = path.resolve(process.argv[2]), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomad-')), out = path.join(__dirname, '../dist/essai');
const save = { app: 'nomad', format: 1, home: 'BE', visited: { BE: 1, FR: 2, IT: 3, 'IT-SIC': 4 }, years: { FR: 2009, IT: 2014 }, cities: { IT: [{ n: 'Rome', c: [12.5, 41.9] }] }, wish: { JP: 1 }, trips: [{ id: 'a1', code: 'PT', city: 'Lisbon', wn: 'Lisbon', c: [-9.14, 38.72], from: '2099-01-08', to: '2099-01-12', acts: {}, fl: [], st: [] }], photos: [] };
const launch = async () => { const app = await _electron.launch({ executablePath: exe, args: process.platform === 'linux' ? ['--no-sandbox'] : [], env: { ...process.env, NOMAD_DATA: path.join(dir, 'data') } }), p = await app.firstWindow(); p.setDefaultTimeout(15000); await p.waitForSelector('body.done', { state: 'attached', timeout: 60000 }); return [app, p]; };
(async () => {
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(dir, 's.json'), JSON.stringify(save));
  const errors = []; let [app, p] = await launch(); p.on('pageerror', e => errors.push(e.message));
  await p.setInputFiles('#f-json', path.join(dir, 's.json')); await p.waitForFunction(() => document.querySelector('#cn').textContent === '3'); await p.waitForTimeout(2500); await p.screenshot({ path: path.join(out, 'globe.png') });
  await p.keyboard.press('Control+k'); await p.keyboard.type('ital'); await p.keyboard.press('Enter'); await p.waitForSelector('#panel.on'); assert.equal(await p.textContent('#panel h2'), 'Italie'); await p.waitForTimeout(2500); await p.screenshot({ path: path.join(out, 'pays.png') });
  for (const v of ['trips', 'pass', 'cards', 'me']) { await p.click(`[data-v=${v}]`); await p.waitForTimeout(2300); await p.screenshot({ path: path.join(out, v + '.png') }); }
  await app.close(); [app, p] = await launch(); assert.equal(await p.textContent('#cn'), '3', 'données gardées après fermeture'); await app.close();
  assert.deepEqual(errors, []); console.log('Essai réussi');
})().catch(e => { console.error(e); process.exit(1); });
