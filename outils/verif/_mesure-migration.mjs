// Fluidité de l'animation de migration : semaines réellement affichées, blocages de la page, images par seconde.
// Deux tours : le premier colorie, le second relit la mémoire.  node outils/verif/_mesure-migration.mjs [ordi|tel] [Genre espece] [capture.png]
import { chromium, devices } from 'playwright';
const mode = process.argv[2] || 'ordi', sci = process.argv[3] || 'Circus aeruginosus', cap = process.argv[4];
const nav = await chromium.launch({ channel:'chrome', headless:true });
const c = await nav.newContext({ locale:'fr-FR', serviceWorkers:'block', ...(mode === 'tel' ? devices['iPhone 13'] : { viewport:{ width:1520, height:1150 } }), ...(mode === 'tel' ? { defaultBrowserType:undefined } : {}) });
const p = await c.newPage(), err = [];
// Temps de l'ouvrier par image : le ralentissement du processeur ne le touche pas, multiplier par 4 pour un téléphone.
await p.addInitScript(() => { window.__w = []; const P = Worker.prototype.postMessage; Worker.prototype.postMessage = function(m){ const t = performance.now(); if(m && m.couche) this.addEventListener('message', () => __w.push([m.couche, performance.now() - t]), { once:true }); return P.apply(this, arguments); }; });
p.on('pageerror', e => err.push(e.message));
await p.goto(process.env.ADRESSE || `http://localhost:${process.env.PORT || 8765}/`); await p.waitForTimeout(2500);
const cdp = await c.newCDPSession(p);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: mode === 'tel' ? 4 : +(process.env.LENT || 1) });
const t0 = Date.now();
await p.evaluate(s => { const b = document.createElement('button'); b.className = 'mig-fs-btn'; b.dataset.sci = s; document.body.appendChild(b); b.click(); b.remove(); }, sci);
await p.waitForFunction(() => document.querySelectorAll('#migFsMapEl .leaflet-image-layer').length >= 1, null, { timeout:40000 });
console.log(mode, sci, 'première carte en', Date.now() - t0, 'ms');
await p.waitForTimeout(3000);
if(process.env.PROFIL){ await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
for(const tour of ['1er tour', '2e tour']){
  await p.evaluate(() => {
    window.__m = { libs:[], longs:[], raf:[] };
    const l = document.getElementById('migFsLabel');
    window.__o = new MutationObserver(() => __m.libs.push(performance.now())); __o.observe(l, { childList:true, characterData:true, subtree:true });
    window.__po = new PerformanceObserver(x => x.getEntries().forEach(e => __m.longs.push(e.duration))); __po.observe({ type:'longtask' });
    window.__stop = false; let av = performance.now();
    (function f(t){ const n = performance.now(); __m.raf.push(n - av); av = n; if(!window.__stop) requestAnimationFrame(f); })();
  });
  await p.evaluate(() => document.getElementById('migFsPlayBtn').click());
  // Un tour de 52 semaines, 25 s au plus.
  const t = Date.now(); while(Date.now() - t < 25000 && await p.evaluate(() => __m.libs.length) < 52) await p.waitForTimeout(100);
  await p.evaluate(() => document.getElementById('migFsPlayBtn').click());
  const r = await p.evaluate(() => { __stop = true; __o.disconnect(); __po.disconnect(); const L = __m.libs, d = L.slice(1).map((x, i) => x - L[i]).sort((a, b) => a - b), R = [...__m.raf].sort((a, b) => a - b);
    return { semaines:L.length, msParSemaine:Math.round((L.at(-1) - L[0]) / (L.length - 1)), pireSemaine:Math.round(d.at(-1)), blocages:__m.longs.length, blocageTotal:Math.round(__m.longs.reduce((a, b) => a + b, 0)), pireBlocage:Math.round(Math.max(0, ...__m.longs)), imagesParSec:Math.round(__m.raf.length / (__m.raf.reduce((a, b) => a + b, 0) / 1000)), pireImage:Math.round(R.at(-1)) }; });
  console.log(tour, JSON.stringify(r));
}
if(process.env.PROFIL){ const { profile } = await cdp.send('Profiler.stop'); const m = {}; const dt = profile.timeDeltas, id = new Map(profile.nodes.map(n => [n.id, n]));
  profile.samples.forEach((s, i) => { const f = id.get(s).callFrame, k = f.functionName + ':' + (f.lineNumber + 1); m[k] = (m[k] || 0) + dt[i] / 1000; });
  console.log(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => k + ' ' + Math.round(v)).join('\n')); }
console.log('ouvrier, ms par image', await p.evaluate(() => Object.fromEntries(['f', 'g'].map(k => { const v = __w.filter(x => x[0] === k).map(x => x[1]).slice(3).sort((a, b) => a - b); return [k, [v[v.length >> 1], v.at(-1)].map(Math.round)]; }))));
if(cap) await p.screenshot({ path:cap });
console.log('erreurs', err); await nav.close();
