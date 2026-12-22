// La Carte à trois grandes cases (2026-12-22) : chaque parcours, à l'ordinateur et au doigt, sur la démo.
// node outils/verif/_essai-carte-trois-choix.mjs DOSSIER_DES_CAPTURES
import { chromium, devices } from 'playwright';
const S = process.argv[2] || '.', nav = await chromium.launch();
const etat = () => { const v = s => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; };
  const l = window.innerWidth, m = document.getElementById('mapEl').getBoundingClientRect();
  return { on:[...document.querySelectorAll('.ct-couche[aria-pressed=true]')].map(b => b.dataset.couche).join(), panneau:v('#ctZone'),
    volet:[...document.querySelectorAll('[data-volet]')].filter(x => !x.hidden).map(x => x.dataset.volet).join(), nom:document.getElementById('ctZoneNom').textContent,
    bulle:v('#ctBulle') ? document.querySelector('#ctBulle span').textContent + (v('#ctBulleLieu') ? ' + liste' : '') : '', crayon:v('#mapDrawStart'), res:v('#ctBtnReserves'), leg:v('#ctBtnLegende'), legOuverte:v('#ctLegende'),
    credit:document.querySelector('#mapEl .leaflet-control-attribution').textContent, carte:Math.round(m.width), debord:document.documentElement.scrollWidth - l,
    tuilesVides:(() => { const t = [...document.querySelectorAll('#mapEl .leaflet-tile')].map(x => x.getBoundingClientRect()); return Math.round(m.right - Math.max(...t.map(x => x.right))) > 0; })(),
    liste:document.querySelectorAll('[data-volet]:not([hidden]) .ct-rang').length }; };
async function essai(nom, opts, gestes){
  const ctx = await nav.newContext({ locale:'fr-FR', serviceWorkers:'block', ...opts }), p = await ctx.newPage(), err = [];
  p.on('pageerror', e => err.push(e.message));
  const lignes = [];
  try{
    await p.goto('http://localhost:8765/demo/', { waitUntil:'load' }); await p.waitForTimeout(1500);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.evaluate(() => document.querySelector('.tab[data-view="map"]').click()); await p.waitForTimeout(2500); await p.keyboard.press('Escape');
    const pas = async (q, f, ms = 2500) => { if(f) await f(); await p.waitForTimeout(ms); lignes.push(q + ' ' + JSON.stringify(await p.evaluate(etat))); await p.screenshot({ path:`${S}/b-${nom}-${lignes.length}.png` }); };
    await gestes(p, pas);
  }catch(e){ lignes.push('ECHEC ' + e.message.split('\n')[0]); }
  console.log(`\n== ${nom}\n` + lignes.join('\n') + '\nerreurs ' + JSON.stringify(err)); await ctx.close();
}
const clic = (p, s) => () => p.click(s), region = p => () => p.evaluate(() => { const s = document.getElementById('mapEbRegion'); s.value = 'FR-BRE'; s.dispatchEvent(new Event('change', { bubbles:true })); });
const france = p => async () => {  await p.click('#ctBulleLieu'); await p.waitForTimeout(900); await p.locator('.cp-modal-backdrop .cp-item, .cp-modal-backdrop [data-code]').filter({ hasText:'France' }).first().click(); await p.waitForTimeout(500); await p.click('.cp-modal-backdrop .cp-modal-close, .cp-modal-backdrop [aria-label="Fermer"]', { timeout:3000 }).catch(() => p.keyboard.press('Escape')); };
const o = { viewport:{ width:1280, height:1000 } }, t = { ...devices['iPhone 13'], deviceScaleFactor:1 };
const parcours = async (p, pas) => {
  await pas('arrivée', null, 300);
  await pas('vu récemment', clic(p, '[data-couche=recent]'));
  await pas('France par la liste', france(p), 5000);
  await pas('Bretagne', region(p), 9000);
  await pas('réserves', clic(p, '#ctBtnReserves'), 2500);
  await pas('légende', clic(p, '#ctBtnLegende'), 500);
};
const suite = async (p, pas) => {
  await pas('la ligue', clic(p, '[data-couche=ligue]'));
  await pas('Bretagne', region(p), 3000);
  await pas('hotspots', clic(p, '[data-couche=hot]'), 9000);
  await pas('retour ligue', clic(p, '[data-couche=ligue]'), 1500);
  await pas('ligue éteinte', clic(p, '[data-couche=ligue]'), 800);
  await pas('récent', clic(p, '[data-couche=recent]'), 6000);
  await pas('tous les pays', clic(p, '#ctFrance'), 3000);
};
const recherche = async (p, pas) => {
  await pas('espèce cherchée sans rien allumer', async () => { await p.fill('#mapSearch', 'Bruant lapon'); await p.waitForTimeout(900); await p.locator('#mapSearchSuggest .map-search-suggest-item').filter({ hasText:'Bruant lapon' }).first().click(); }, 6000);
  await pas('Bretagne, espèce gardée', region(p), 5000);
  await pas('crayon', clic(p, '#mapDrawStart'), 500);
};
const clicPays = async (p, pas) => {
  await pas('hotspots', clic(p, '[data-couche=hot]'), 1500);
  await pas('clic sur la France', async () => { const b = await p.locator('#mapEl').boundingBox(); await p.mouse.click(b.x + b.width * .495, b.y + b.height * .5); }, 6000);
};
// Un seul mot après le dossier : ce parcours-là seulement.
const seul = process.argv[3];
if(seul !== 'reste') await Promise.all([essai('cherche', o, recherche), essai('pays', o, async (p, pas) => { await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await clicPays(p, pas); })]);
if(seul !== 'recherche') await Promise.all([essai('ordi', o, parcours), essai('ordi2', o, suite), essai('tel', t, parcours), essai('tel2', t, suite)]);
await nav.close();
