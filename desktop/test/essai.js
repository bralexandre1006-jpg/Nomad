/* node test/essai.js <exécutable> : ouvre le logiciel compilé, importe une sauvegarde et vérifie les pages */
const { _electron } = require('playwright-core'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert');
const exe = path.resolve(process.argv[2]), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomad-')), out = path.join(__dirname, '../dist/essai');
const save = { app: 'nomad', format: 1, home: 'BE', visited: { BE: 1, FR: 2, IT: 3, 'IT-SIC': 4 }, years: { FR: 2009, IT: 2014 }, cities: { IT: [{ n: 'Rome', c: [12.5, 41.9] }] }, wish: { JP: 1 }, trips: [{ id: 'a1', code: 'PT', city: 'Lisbon', wn: 'Lisbon', c: [-9.14, 38.72], from: '2099-01-08', to: '2099-01-12', acts: {}, fl: [], st: [] }], photos: [] };
const launch = async () => { const app = await _electron.launch({ executablePath: exe, args: process.platform === 'linux' ? ['--no-sandbox'] : [], env: { ...process.env, NOMAD_DATA: path.join(dir, 'data') } }); await app.firstWindow(); let p; while (!(p = app.windows().find(x => /index\.html|app\/$/.test(x.url())))) await new Promise(r => setTimeout(r, 200)); p.setDefaultTimeout(15000); await p.waitForSelector('body.done', { state: 'attached', timeout: 60000 }); return [app, p]; };
(async () => {
  fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(dir, 's.json'), JSON.stringify(save));
  const errors = []; let [app, p] = await launch(); p.on('pageerror', e => errors.push(e.message));
  await p.setInputFiles('#f-json', path.join(dir, 's.json')); await p.waitForFunction(() => document.querySelector('#cn').textContent === '3'); await p.waitForTimeout(2500); await p.screenshot({ path: path.join(out, 'globe.png') });
  await p.keyboard.press('Control+k'); await p.keyboard.type('ital'); await p.keyboard.press('Enter'); await p.waitForSelector('#panel.on'); assert.equal(await p.textContent('#panel h2'), 'Italie'); await p.waitForTimeout(2500); await p.screenshot({ path: path.join(out, 'pays.png') });
  for (const v of ['trips', 'pass', 'cards', 'me']) { await p.click(`[data-v=${v}]`); await p.waitForTimeout(2300); await p.screenshot({ path: path.join(out, v + '.png') }); }
  const next = app.waitForEvent('window'); await p.click('[data-a=widget]'); const w = await next; w.on('pageerror', e => errors.push(e.message)); await w.waitForSelector('body.on'); await w.waitForTimeout(2500); await w.screenshot({ path: path.join(out, 'widget.png'), omitBackground: true });
  assert.equal(await w.evaluate(() => document.body.dataset.n), '3', 'widget à jour'); const seen = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(x => [x.getTitle(), x.isVisible(), x.isMinimized()]));
  if (process.platform === 'win32') {
    assert.equal((await p.evaluate(() => pc.widget('state'))).pinned, true, 'widget attaché au bureau');
    const ps = c => { try { require('node:child_process').execFileSync('powershell', ['-NoProfile', '-Command', c], { timeout: 30000 }); } catch (e) { console.log('bureau non vérifié :', e.message.split('\n')[0]); } };
    const shot = f => ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${path.join(out, f)}')`);
    shot('ecran.png'); ps('(New-Object -ComObject Shell.Application).ToggleDesktop()'); await w.waitForTimeout(2500); shot('bureau.png'); console.log('après Win+D', JSON.stringify(await seen()));
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => x.getTitle() === 'Nomad').close()); await w.waitForTimeout(500); assert.deepEqual((await seen()).map(x => x[1]).sort(), [false, true], 'le widget reste quand on ferme Nomad');
  await app.close(); [app, p] = await launch(); assert.equal(await p.textContent('#cn'), '3', 'données gardées après fermeture'); await app.close();
  assert.deepEqual(errors, []); console.log('Essai réussi');
})().catch(e => { console.error(e); process.exit(1); });
