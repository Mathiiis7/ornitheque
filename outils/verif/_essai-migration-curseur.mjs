// Animation de migration : après des sauts de curseur, l'image montrée est bien celle de la semaine demandée.
// La même empreinte est attendue avec l'ouvrier, sans lui (page seule), et en revenant sur une semaine déjà vue.
// node outils/verif/_essai-migration-curseur.mjs   (en ligne : ADRESSE=..., un cas a la fois avec CAS=ouvrier, sinon les captures calent)
import { chromium } from 'playwright';
const nav = await chromium.launch({ channel:'chrome' }), base = process.env.ADRESSE || 'http://localhost:8765/', vues = {};
let ok = true, outil;
const dit = (nom, bon, plus = '') => { ok &&= bon; console.log(bon ? 'OK    ' : 'DÉFAUT', nom, plus); };
await Promise.all([['ouvrier', ''], ['page seule', 'delete window.Worker; window.Worker = undefined;'], ['sans image prête', 'window.Worker = undefined; window.ImageBitmapRenderingContext = undefined;']].filter(x => !process.env.CAS || x[0] === process.env.CAS).map(async ([nom, avant]) => {
  const c = await nav.newContext({ locale:'fr-FR', serviceWorkers:'block', viewport:{ width:1300, height:900 } }), p = await c.newPage(), err = [];
  p.on('pageerror', e => err.push(e.message)); p.on('console', m => { if(/Refused|Security Policy/.test(m.text())) err.push(m.text().slice(0, 200)); });
  if(avant) await p.addInitScript(avant);
  await p.route(/tile\.openstreetmap|api\.inaturalist/, q => q.abort());
  await p.goto(base); await p.waitForTimeout(2500);
  const ouvre = s => p.evaluate(s => { document.getElementById('migFsClose')?.click(); const b = document.createElement('button'); b.className = 'mig-fs-btn'; b.dataset.sci = s; document.body.appendChild(b); b.click(); b.remove(); }, s);
  const prete = () => p.waitForFunction(() => document.querySelectorAll('#migFsMapEl .leaflet-image-layer').length === 2, null, { timeout:40000 });
  const va = l => p.evaluate(async l => { const s = document.getElementById('migFsSlider'); for(const v of l){ s.value = v; s.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 15)); } }, l);
  // Jugé sur une CAPTURE de la carte (fond de carte coupé) : un canvas « bitmaprenderer » ne se relit pas avec drawImage.
  const empreinte = async () => (await p.locator('#migFsMapEl').screenshot()).toString('base64');
  const ecart = (x, y) => p.evaluate(async l => { const [a, b] = await Promise.all(l.map(async u => { const i = new Image(); i.src = 'data:image/png;base64,' + u; await i.decode(); const k = document.createElement('canvas'); k.width = i.width; k.height = i.height; const c = k.getContext('2d'); c.drawImage(i, 0, 0); return c.getImageData(0, 0, k.width, k.height).data; })); if(a.length !== b.length) return -1; let n = 0; for(let q = 0; q < a.length; q += 4) if(Math.abs(a[q] - b[q]) + Math.abs(a[q + 1] - b[q + 1]) + Math.abs(a[q + 2] - b[q + 2]) > 24) n++; return n; }, [x, y]);
  outil = ecart;
  const v = vues[nom] = {};
  await ouvre('Ciconia ciconia'); await prete(); await p.waitForTimeout(1500); v.s0 = await empreinte();
  await va(Array.from({ length:30 }, (_, i) => i)); await va([20]); await p.waitForTimeout(3500); v.s20 = await empreinte();
  await va([21]); await p.waitForTimeout(2000); v.s21 = await empreinte();
  await va([20, 21, 20]); await p.waitForTimeout(3000); { const n = await ecart(await empreinte(), v.s20); dit(nom + ' : retour en arrière', n === 0, n + ' pixels'); }
  await va([0]); await p.waitForTimeout(2500); { const n = await ecart(await empreinte(), v.s0); dit(nom + ' : retour au début', n === 0, n + ' pixels'); }
  { const n = [await ecart(v.s0, v.s20), await ecart(v.s20, v.s21)]; dit(nom + ' : les semaines diffèrent', Math.min(...n) > 50, n.join(' et ') + ' pixels'); }
  await ouvre('Grus grus'); await prete(); await p.waitForTimeout(1500); await ouvre('Ciconia ciconia'); await prete(); await p.waitForTimeout(1500);
  { const n = await ecart(await empreinte(), v.s0); dit(nom + ' : rouverte après une autre espèce', n === 0, n + ' pixels'); }
  dit(nom + ' : aucune erreur', !err.length, err.join(' | '));
}));
const [a, b = a, d = b] = Object.values(vues);
for(const k of ['s0', 's20', 's21']){ const n = [await outil(a[k], b[k]), await outil(a[k], d[k])]; dit('mêmes images dans les trois cas, ' + k, Math.max(...n) === 0 && Math.min(...n) === 0, n.join(' et ') + ' pixels'); }
await nav.close(); console.log(ok ? 'CONFORME' : 'DÉFAUT');
