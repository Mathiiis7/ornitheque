// Aires iNaturalist Open Range Map (Geomodel, CC BY) posées sur la grille de 0,25° des cartes. Partagé par
// teintes-inat.mjs (la teinte « aire estimée » sous la carte) et cartes-gbif.mjs (les observations isolées ne
// comblent une case que dans l'aire, depuis le 2026-10-22).
// Entrées : notes-privees/essai-cartes/inat-aires/iNaturalist_geomodel_Aves_{1,2}.gpkg (stockage public
// d'iNaturalist, version 2.34, 6 981 aires, téléchargés le 2026-10-21) ; pour les aires cassées de ce fichier,
// les tuiles du site (voir aireTuiles).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

export const NI = 1440, NJ = 720, CASE = 0.25;

// ---------- géométrie GeoPackage : en-tête « GP », puis WKB (Polygon 3, MultiPolygon 6) ----------
export function polygones(blob) {
  const b = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  if (b[0] !== 0x47 || b[1] !== 0x50) throw new Error('pas une géométrie GeoPackage');
  const env = (b[3] >> 1) & 7, taille = [0, 32, 48, 48, 64][env];
  let p = 8 + taille;
  const lire = () => {
    const le = b[p] === 1; p += 1;
    const u32 = () => { const v = le ? b.readUInt32LE(p) : b.readUInt32BE(p); p += 4; return v; };
    const f64 = () => { const v = le ? b.readDoubleLE(p) : b.readDoubleBE(p); p += 8; return v; };
    const type = u32() % 1000;
    if (type === 3) {
      const anneaux = [];
      for (let r = u32(); r > 0; r--) { const pts = []; for (let n = u32(); n > 0; n--) pts.push([f64(), f64()]); anneaux.push(pts); }
      return [anneaux];
    }
    if (type === 6) { const out = []; for (let n = u32(); n > 0; n--) out.push(...lire()); return out; }
    throw new Error('type WKB ' + type);
  };
  return lire();
}

// ---------- polygone -> cases dont le centre est dedans ----------
// Pair-impair à l'intérieur d'un polygone (ses trous), OU entre polygones (certaines aires ont des polygones
// qui se recouvrent : un OU exclusif les annulait, vu sur la Pie bavarde le 2026-10-21).
// Antiméridien : un polygone dont deux sommets voisins sont à plus de 180° d'écart le traverse. Ses longitudes
// négatives sont alors décalées de +360, et les cases ramenées modulo 1440 ; sans ça, le balayage remplissait
// toute la bande de latitude.
// SAUF le long d'un pôle : un contour qui entoure le pôle passe de (180, 90) à (-180, 90), et ce saut n'est pas une
// traversée. Pris pour une (jusqu'au 2026-12-23), il décalait la moitié du contour : l'aire de la Bernache cravant
// s'arrêtait net à 72° nord (vu par Mathis). Mesuré : 39 contours de 27 espèces, et ce sont les SEULS sauts du fichier.
export const stat = { traversent: 0, polygones: 0 };
// Un anneau autour de l'Antarctique (Manchot Adélie, Pétrel des neiges) arrive en deux moitiés inversées : tout ce
// qui est au sud de son bord extérieur, et tout ce qui est au nord de la côte. Ensemble elles couvrent le globe
// entier ; l'aire est leur partie COMMUNE.
const touche = (polys, pole) => polys.filter(p => p.some(a => a.some(([, y]) => y * pole > 89.99)));
export function rasteriser(polys, g) {
  const nord = touche(polys, 1), sud = touche(polys, -1);
  if (nord.length && sud.length) {
    const n = new Uint8Array(NI * NJ), s = new Uint8Array(NI * NJ);
    remplir(nord, n); remplir(sud, s);
    if (n.every((v, k) => v || s[k])) {
      for (let k = 0; k < g.length; k++) if (n[k] && s[k]) g[k] = 1;
      polys = polys.filter(p => !nord.includes(p) && !sud.includes(p));
    }
  }
  remplir(polys, g);
}
function remplir(polys, g) {
  for (const anneaux of polys) {
    stat.polygones++;
    let traverse = false;
    for (const a of anneaux) for (let q = 1; q < a.length && !traverse; q++) if (Math.abs(a[q][0] - a[q - 1][0]) > 180 && !(Math.abs(a[q][1]) > 89.99 && Math.abs(a[q - 1][1]) > 89.99)) traverse = true;
    const ann = traverse ? anneaux.map(a => a.map(([x, y]) => [x < 0 ? x + 360 : x, y])) : anneaux;
    if (traverse) stat.traversent++;
    // cadre sur TOUS les anneaux : le premier n'est pas toujours le contour extérieur
    let x0 = Infinity, x1 = -Infinity, y0 = 90, y1 = -90;
    for (const a of ann) for (const [x, y] of a) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const i0 = Math.floor((x0 + 180) / CASE), i1 = Math.floor((x1 + 180) / CASE);
    const j0 = Math.max(0, Math.floor((90 - y1) / CASE)), j1 = Math.min(NJ - 1, Math.floor((90 - y0) / CASE));
    for (let j = j0; j <= j1; j++) {
      const lat = 90 - (j + 0.5) * CASE, xs = [];
      for (const a of ann) for (let q = 0, p = a.length - 1; q < a.length; p = q++) {
        const [xa, ya] = a[p], [xb, yb] = a[q];
        if ((ya > lat) !== (yb > lat)) xs.push(xa + (lat - ya) / (yb - ya) * (xb - xa));
      }
      xs.sort((a, b) => a - b);
      for (let t = 0; t + 1 < xs.length; t += 2) {
        const ia = Math.max(i0, Math.ceil((xs[t] + 180) / CASE - 0.5)), ib = Math.min(i1, Math.floor((xs[t + 1] + 180) / CASE - 0.5));
        for (let i = ia; i <= ib; i++) g[j * NI + (((i % NI) + NI) % NI)] = 1;
      }
    }
  }
}

// ---------- aires cassées du GeoPackage, relues dans les tuiles du site ----------
// Le GeoPackage perd le grand morceau des aires qui traversent le 180e méridien : la Pie bavarde n'y a que des
// bouts (Islande, Alaska, Madère), 0 % de nos cases dedans. Les tuiles « aire attendue » du site sont intactes :
// 99,2 % (docs/aires-inaturalist-cassees.md). aires-tuiles.json {nom: taxon_id} liste les espèces remplacées
// (récupérées par notes-privees/essai-cartes/inat-aires/recuperer-tuiles.mjs), tuiles/<taxon_id>/2-x-y.png les
// 16 tuiles de zoom 2 (~0,18° par pixel à l'équateur, plus fin que nos cases).
// Une case est dans l'aire si le pixel de son centre a un alpha d'au moins SEUIL_ALPHA : l'intérieur des
// hexagones est à ~104, leurs bords flous en dessous de 96. Mesuré sur la Huppe, dont le GeoPackage est sain :
// seuil 96, 121 946 cases contre 122 408, 99 % en commun ; seuil 1, 3 % de trop (le bord) ; seuil 120, 40 % de
// moins. Au-delà de ±85° (limite de la projection des tuiles) : rien.
const Z_TUILES = 2, SEUIL_ALPHA = 96;
export function lireRemplacements(dossier) {
  const f = path.join(dossier, 'aires-tuiles.json');
  return fs.existsSync(f) ? new Map(Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) : new Map();
}
function alphaPng(b) {
  let p = 8, W = 0, H = 0, type = 0; const idat = [];
  while (p < b.length) { const len = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len); if (t === 'IHDR') { W = d.readUInt32BE(0); H = d.readUInt32BE(4); type = d[9]; } if (t === 'IDAT') idat.push(d); p += 12 + len; }
  if (type !== 6) throw new Error('tuile attendue en RGBA, type ' + type);
  const L = W * 4, brut = zlib.inflateSync(Buffer.concat(idat)), o = new Uint8Array(L * H), alpha = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const f = brut[y * (L + 1)];
    for (let x = 0; x < L; x++) {
      let v = brut[y * (L + 1) + 1 + x];
      const a = x >= 4 ? o[y * L + x - 4] : 0, h = y ? o[(y - 1) * L + x] : 0, c = x >= 4 && y ? o[(y - 1) * L + x - 4] : 0;
      if (f === 1) v += a; else if (f === 2) v += h; else if (f === 3) v += (a + h) >> 1;
      else if (f === 4) { const q = a + h - c, pa = Math.abs(q - a), pb = Math.abs(q - h), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? h : c; }
      o[y * L + x] = v & 255;
    }
  }
  for (let i = 0; i < W * H; i++) alpha[i] = o[i * 4 + 3];
  return { W, H, alpha };
}
export function aireTuiles(dossier, taxon, g) {
  const N2 = 2 ** Z_TUILES, tuiles = [];
  for (let x = 0; x < N2; x++) for (let y = 0; y < N2; y++) tuiles.push(alphaPng(fs.readFileSync(path.join(dossier, 'tuiles', String(taxon), `${Z_TUILES}-${x}-${y}.png`))));
  for (let j = 0; j < NJ; j++) {
    const lat = 90 - (j + 0.5) * CASE;
    if (Math.abs(lat) > 85) continue;
    const Y = (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2 * N2, ty = Math.floor(Y);
    for (let i = 0; i < NI; i++) {
      const X = (i + 0.5) * CASE / 360 * N2, tx = Math.floor(X), t = tuiles[tx * N2 + ty];
      const px = Math.min(t.W - 1, Math.floor((X - tx) * t.W)), py = Math.min(t.H - 1, Math.floor((Y - ty) * t.H));
      if (t.alpha[py * t.W + px] >= SEUIL_ALPHA) g[j * NI + i] = 1;
    }
  }
}

// ---------- les aires d'espèce d'un dossier de GeoPackage, lues à la demande ----------
// aire(nom, grille) remplit la grille mondiale (NI x NJ, remise à zéro) et rend true, ou rend false si
// iNaturalist n'a pas d'aire sous ce nom exact (pas de renommage : une aire mal rattachée serait pire
// qu'une aire absente). Les aires cassées viennent des tuiles (voir aireTuiles).
export function ouvrirAires(dossier) {
  const ou = new Map(), tuiles = lireRemplacements(dossier);
  for (const f of fs.readdirSync(dossier).filter(f => f.endsWith('.gpkg')).sort()) {
    const db = new DatabaseSync(path.join(dossier, f), { readOnly: true });
    const table = db.prepare("SELECT table_name FROM gpkg_contents WHERE data_type = 'features'").get().table_name;
    const geom = db.prepare(`SELECT geom FROM "${table}" WHERE fid = ?`);
    for (const r of db.prepare(`SELECT fid, name FROM "${table}" WHERE rank = 'species'`).iterate()) ou.set(r.name, [geom, r.fid]);
  }
  return {
    taille: ou.size,
    aire(nom, grille) {
      const o = ou.get(nom);
      if (!o) return false;
      grille.fill(0);
      if (tuiles.has(nom)) aireTuiles(dossier, tuiles.get(nom), grille);
      else rasteriser(polygones(o[0].get(o[1]).geom), grille);
      return true;
    },
  };
}
