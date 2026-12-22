// Le prénom se change dans « Modifier mon profil » (2026-12-22), sur la démo.  node outils/verif/_essai-prenom-profil.mjs DOSSIER
import { chromium, devices } from 'playwright';
const S = process.argv[2] || '.', nav = await chromium.launch();
await Promise.all([['ordi', { viewport:{ width:1280, height:900 } }], ['tel', { ...devices['iPhone 13'], deviceScaleFactor:1 }]].map(async ([n, o]) => {
  const c = await nav.newContext({ locale:'fr-FR', serviceWorkers:'block', ...o }), p = await c.newPage(), err = [];
  p.setDefaultTimeout(6000); p.on('pageerror', e => err.push(e.message)); p.on('dialog', d => { err.push('alerte ' + d.message()); d.accept(); });
  // Le verrou des 24 h est repoussé, pour essayer aussi le changement (« verrou » en 2e mot le laisse).
  if(process.argv[3] !== 'verrou') await p.route(/\/app\.js/, async q => { const t = (await (await q.fetch()).text()).replace('NAME_GRACE_MS = 24 * 60 * 60 * 1000', 'NAME_GRACE_MS = 1e15'); await q.fulfill({ body:t, contentType:'text/javascript' }); });
  const va = v => p.evaluate(v => document.querySelector(`.tab[data-view="${v}"]`).click(), v);
  try{
    await p.goto('http://localhost:8765/demo/'); await p.waitForTimeout(2500);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await va('load'); await p.waitForTimeout(700); await p.keyboard.press('Escape');
    await p.screenshot({ path:`${S}/p-${n}-liste.png` });
    console.log(n, 'box', await p.evaluate(() => [...document.querySelectorAll('.ml-box')].filter(b => b.getClientRects().length).map(b => b.textContent.trim())));
    await va('profil'); await p.waitForTimeout(700); await p.click('[data-profil-modifier]'); await p.waitForTimeout(400);
    const lu = () => p.evaluate(() => ({ valeur:document.getElementById('myName').value, verrou:document.getElementById('myName').readOnly, note:document.getElementById('prenomVerrou').textContent, titre:document.querySelector('.prof-nom span').textContent, visible:document.getElementById('myName').getClientRects().length > 0, debord:document.documentElement.scrollWidth - innerWidth }));
    const avant = await lu(); console.log(n, 'avant', avant);
    await p.locator('#profile').scrollIntoViewIfNeeded(); await p.screenshot({ path:`${S}/p-${n}-profil.png` });
    if(!avant.verrou){ await p.fill('#myName', 'Essai'); await p.keyboard.press('Tab'); await p.waitForTimeout(900); console.log(n, 'après', await lu()); }
    // Un nouveau venu : l'accueil pose toujours le champ dans sa fenêtre.
    await va('load'); await p.evaluate(() => { document.getElementById('onboarding').hidden = false; document.querySelector('[data-acc-go="prenom"]').click(); }); await p.waitForTimeout(400);
    console.log(n, 'accueil', await p.evaluate(() => ({ ouverte:document.getElementById('prenomDialog').open, champ:!!document.querySelector('#prenomDialog #myName'), bouton:document.getElementById('prenomOk').textContent })));
  }catch(e){ console.log(n, 'ECHEC', e.message.slice(0, 300)); }
  console.log(n, 'erreurs', err);
}));
await nav.close();
