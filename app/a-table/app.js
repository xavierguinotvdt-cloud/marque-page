/* À table ! – appli de menus de la famille, entièrement locale.
   Les données vivent dans le navigateur (localStorage) et, si on le souhaite,
   dans un fichier de sauvegarde sur l'ordinateur. */
(function () {
'use strict';

const CLE = 'atable-v1';
const JOURS = [
  { cle: 'lun', nom: 'Lundi', suivant: 'mardi', type: 'semaine' },
  { cle: 'mar', nom: 'Mardi', suivant: 'mercredi', type: 'semaine' },
  { cle: 'mer', nom: 'Mercredi', suivant: 'jeudi', type: 'semaine' },
  { cle: 'jeu', nom: 'Jeudi', suivant: 'vendredi', type: 'semaine' },
  { cle: 'ven', nom: 'Vendredi', suivant: null, type: 'vendredi' },
  { cle: 'dim', nom: 'Dimanche', suivant: 'lundi suivant', type: 'dimanche' }
];
const INTERDITS = [
  { cle: 'dinde', nom: 'Dinde', motif: /dinde/ },
  { cle: 'thon', nom: 'Thon', motif: /\bthon\b/ },
  { cle: 'wok', nom: 'Plats type wok', motif: /\bwok\b/ },
  { cle: 'veau', nom: 'Veau', motif: /\bveau\b/ },
  { cle: 'panais', nom: 'Panais', motif: /panais/ },
  { cle: 'cassoulet', nom: 'Cassoulet', motif: /cassoulet/ }
];
const EPICES = /^(sel|poivre|sel, poivre|muscade|cumin|cannelle|laurier|thym|paprika|curry|origan|ras el hanout|herbes de provence|eau|épices|cumin, paprika|paprika, cumin|paprika, thym|thym, laurier|thym ou laurier)/;
const TYPES = [['gratin', /gratin/], ['hachis', /hachis/], ['lasagnes', /lasagne/], ['curry', /curry|dahl/], ['chili', /chili/],
  ['œufs', /frittata|tortilla|quiche|flan|shakshuka/], ['pizza', /pizza/], ['burger', /burger/], ['sandwich', /croque|wrap|pita|fajita|galette/],
  ['mijoté', /mijoté|bourguignon|blanquette|potée|petit salé/], ['salade', /salade de pâtes|taboulé/]];
const MOIS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/* ---------- état ---------- */
const EN_LIGNE = window.ATABLE_EN_LIGNE || null;
let S = EN_LIGNE ? null : charger();
let vue = { nom: 'semaine', semaine: lundiParDefaut(), recette: null, parts: null, filtre: 'toutes', recherche: '' };

function etatNeuf() {
  const D = window.DONNEES_INITIALES;
  const interdits = {}; INTERDITS.forEach(i => { interdits[i.cle] = true; });
  return {
    version: 1,
    recettes: JSON.parse(JSON.stringify(D.recettes)),
    reglages: { interdits, delaiSemaines: 3, rayons: D.rayons_ordre_magasin.slice() },
    regles_famille: D.regles_famille,
    fruits: D.fruits_de_saison,
    idees: D.idees_non_detaillees,
    historiqueImporte: D.historique_menus,
    semaines: {},
    modifieLe: new Date().toISOString()
  };
}
function charger() {
  try { const t = localStorage.getItem(CLE); if (t) { const s = JSON.parse(t); if (s && s.recettes) return s; } } catch (e) { /* rien */ }
  return etatNeuf();
}
function sauver() {
  S.modifieLe = new Date().toISOString();
  if (EN_LIGNE) { EN_LIGNE.ecrire(S).catch(() => toast('Enregistrement en ligne impossible : vérifiez la connexion')); afficherEtat(); return; }
  try { localStorage.setItem(CLE, JSON.stringify(S)); } catch (e) { toast("Enregistrement impossible dans le navigateur"); }
  ecrireFichier();
  afficherEtat();
}
function getCleIA() { return EN_LIGNE ? EN_LIGNE.cleIA() : localStorage.getItem(CLE_IA); }
function setCleIA(v) { if (EN_LIGNE) return EN_LIGNE.ecrireCleIA(v); if (v) localStorage.setItem(CLE_IA, v); else localStorage.removeItem(CLE_IA); }

/* ---------- sauvegarde dans un fichier (Chrome, Edge) ---------- */
let poignee = null, ecritureEnCours = false, aReecrire = false;
function idb() {
  return new Promise((ok, ko) => { const r = indexedDB.open('atable', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
}
async function idbGet(k) { try { const db = await idb(); return await new Promise(ok => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch (e) { return null; } }
async function idbSet(k, v) { try { const db = await idb(); db.transaction('kv', 'readwrite').objectStore('kv').put(v, k); } catch (e) { /* rien */ } }
async function ecrireFichier() {
  if (!poignee) return;
  if (ecritureEnCours) { aReecrire = true; return; }
  ecritureEnCours = true;
  try {
    if ((await poignee.queryPermission({ mode: 'readwrite' })) !== 'granted') { afficherEtat('autorisation'); return; }
    const w = await poignee.createWritable(); await w.write(JSON.stringify(S, null, 1)); await w.close();
    S._ecritLe = new Date().toISOString();
  } catch (e) { afficherEtat('erreur'); } finally { ecritureEnCours = false; if (aReecrire) { aReecrire = false; ecrireFichier(); } }
  afficherEtat();
}
async function choisirFichier() {
  if (!window.showSaveFilePicker) { toast('Votre navigateur ne le permet pas : utilisez Exporter (ou Chrome / Edge).'); return; }
  try {
    poignee = await window.showSaveFilePicker({ suggestedName: 'a-table-sauvegarde.json', types: [{ description: 'Sauvegarde À table !', accept: { 'application/json': ['.json'] } }] });
    await idbSet('poignee', poignee); await ecrireFichier(); toast('Sauvegarde automatique activée'); rendre();
  } catch (e) { /* annulé */ }
}
async function reprendreFichier() {
  if (!poignee) return;
  try { if ((await poignee.requestPermission({ mode: 'readwrite' })) === 'granted') { await ecrireFichier(); toast('Sauvegarde automatique reprise'); } } catch (e) { /* rien */ }
  afficherEtat();
}
function afficherEtat(pb) {
  const el = document.getElementById('etat-sauvegarde'); if (!el || !S) return;
  if (EN_LIGNE) { el.innerHTML = 'Connecté : ' + esc(EN_LIGNE.email()) + '<br>Données partagées par la famille<br><button class="btn petit" id="deconnexion" style="margin-top:8px">Se déconnecter</button>'; document.getElementById('deconnexion').onclick = () => EN_LIGNE.deconnecter(); return; }
  const d = new Date(S.modifieLe);
  let t = 'Données enregistrées sur cet ordinateur<br>Dernière modification : ' + d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (poignee) t += pb === 'autorisation' ? '<br><button class="btn petit" id="reprendre">Reprendre la sauvegarde fichier</button>' : pb === 'erreur' ? '<br>Fichier de sauvegarde inaccessible' : '<br>Copie dans le fichier : ' + esc(poignee.name);
  el.innerHTML = t;
  const b = document.getElementById('reprendre'); if (b) b.onclick = reprendreFichier;
}

/* ---------- outils ---------- */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(t) { const el = document.getElementById('toast'); el.textContent = t; el.classList.add('vu'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('vu'), 2600); }
function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function deIso(s) { const [a, m, j] = s.split('-').map(Number); return new Date(a, m - 1, j); }
function lundiDe(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const j = (x.getDay() + 6) % 7; x.setDate(x.getDate() - j); return x; }
function lundiParDefaut() { const a = new Date(); const l = lundiDe(a); if (((a.getDay() + 6) % 7) >= 3) l.setDate(l.getDate() + 7); return iso(l); }
function decaler(cle, n) { const d = deIso(cle); d.setDate(d.getDate() + 7 * n); return iso(d); }
function libelleSemaine(cle) {
  const a = deIso(cle), b = deIso(cle); b.setDate(b.getDate() + 6);
  const ma = MOIS[a.getMonth()], mb = MOIS[b.getMonth()];
  return 'Semaine du ' + a.getDate() + (ma === mb ? '' : ' ' + ma) + ' au ' + b.getDate() + ' ' + mb + (a.getFullYear() !== new Date().getFullYear() || b.getFullYear() !== a.getFullYear() ? ' ' + b.getFullYear() : '');
}
function court(cle) { const a = deIso(cle); return a.getDate() + ' ' + MOIS[a.getMonth()]; }
function rec(id) { return S.recettes.find(r => r.id === id); }
function texteRecette(r) { return (r.nom + ' ' + r.ingredients.map(i => i.nom).join(' ')).toLowerCase(); }
function motifsInterdits(r) { const t = texteRecette(r); return INTERDITS.filter(i => i.motif.test(t)).map(i => i.cle); }
function estExclue(r) { return motifsInterdits(r).some(m => S.reglages.interdits[m]); }
function nomInterdit(cle) { const i = INTERDITS.find(x => x.cle === cle); return i ? i.nom.toLowerCase() : cle; }
function typePlat(r) { const n = r.nom.toLowerCase(); const t = TYPES.find(([, re]) => re.test(n)); return t ? t[0] : null; }
function aViandeHachee(r) { return r.ingredients.some(i => /hach/.test(i.nom.toLowerCase())); }
function saisonOk(r, mois) {
  const s = r.saison; if (!s) return true;
  const m = mois + 1;
  const plages = { 'été': [6, 7, 8, 9], "fin d'été": [8, 9], 'automne': [9, 10, 11, 12], 'hiver': [11, 12, 1, 2, 3], 'automne-hiver': [9, 10, 11, 12, 1, 2, 3] };
  return !plages[s] || plages[s].includes(m);
}
function cleSaisonFruits(mois) { const m = mois + 1; if ([12, 1, 2, 3].includes(m)) return 'hiver'; if ([6, 7].includes(m)) return 'été'; if (m === 8) return "fin d'été"; if ([9, 10, 11].includes(m)) return 'automne'; return null; }
function semaine(cle) {
  if (!S.semaines[cle]) S.semaines[cle] = { statut: 'vide', vacances: false, repas: {}, courses: { coches: {}, ajouts: [] } };
  const s = S.semaines[cle]; s.courses = s.courses || { coches: {}, ajouts: [] }; s.repas = s.repas || {};
  return s;
}

/* ---------- historique et dernière fois ---------- */
function semainesHistorique(avant) {
  // de la plus ancienne à la plus récente ; d'abord l'historique importé, puis les semaines validées dans l'appli
  const imp = (S.historiqueImporte || []).map(h => ({ libelle: h.periode, ids: h.menus, importe: true }));
  const app = Object.keys(S.semaines).filter(k => S.semaines[k].statut === 'validee' && (!avant || k < avant)).sort()
    .map(k => ({ libelle: 'semaine du ' + court(k), ids: idsSemaine(S.semaines[k]), cle: k }));
  return imp.concat(app);
}
function idsSemaine(s) { const ids = []; Object.values(s.repas || {}).forEach(p => { if (p && p.id) { ids.push(p.id); (p.avec || []).forEach(x => ids.push(x)); if (p.dessert) ids.push(p.dessert); } }); return ids; }
function derniereFois(id, avant) { const h = semainesHistorique(avant); for (let i = h.length - 1; i >= 0; i--) if (h[i].ids.includes(id)) return { libelle: h[i].libelle, rang: h.length - i }; return null; }
function recents(cleSemaine) { const h = semainesHistorique(cleSemaine); const n = S.reglages.delaiSemaines || 3; const set = new Set(); h.slice(-n).forEach(w => w.ids.forEach(i => set.add(i))); return set; }

/* ---------- proposition des menus ---------- */
function candidats(type, cleSemaine) {
  const mois = deIso(cleSemaine).getMonth();
  return S.recettes.filter(r => r.categorie === 'plat' && !estExclue(r) && saisonOk(r, mois) && (
    type === 'vendredi' ? r.occasion === 'vendredi soir' :
    type === 'dimanche' ? r.occasion === 'dimanche' || (r.parts === 8 && r.occasion !== 'vendredi soir') :
    r.parts === 8 && !r.occasion));
}
function score(r, choisis, recentsSet, type, cleSemaine) {
  let s = Math.random() * 3;
  if (recentsSet.has(r.id)) s += 100;
  const df = derniereFois(r.id, cleSemaine); if (df) s += Math.max(0, 8 - df.rang);
  const feculents = choisis.map(c => c.feculent).filter(Boolean);
  const nf = feculents.filter(f => f === r.feculent && f !== 'aucun').length;
  s += nf >= 2 ? 40 : nf * 6;
  const np = choisis.filter(c => c.proteine_principale === r.proteine_principale).length;
  s += np >= 2 ? 40 : np * 8;
  const t = typePlat(r); if (t && choisis.some(c => typePlat(c) === t)) s += 30;
  if (aViandeHachee(r) && choisis.some(aViandeHachee)) s += 25;
  if (choisis.some(c => c.id === r.id)) s += 1000;
  if (type === 'dimanche' && r.occasion === 'dimanche') s -= 4;
  return s;
}
function choisir(type, choisis, cleSemaine, exclure) {
  const rs = recents(cleSemaine);
  const liste = candidats(type, cleSemaine).filter(r => !exclure || r.id !== exclure)
    .map(r => ({ r, s: score(r, choisis, rs, type, cleSemaine) })).sort((a, b) => a.s - b.s);
  return liste.length ? liste[0].r : null;
}
function dessertDuDimanche(cleSemaine) {
  const mois = deIso(cleSemaine).getMonth(); const rs = recents(cleSemaine);
  const d = S.recettes.filter(r => r.categorie === 'dessert' && !estExclue(r) && saisonOk(r, mois) && !rs.has(r.id));
  return d.length ? d[Math.floor(Math.random() * d.length)].id : null;
}
function platDuJour(r, type, cleSemaine) {
  if (!r) return null;
  const p = { id: r.id };
  if (r.accompagnements) p.avec = r.accompagnements.slice();
  if (type === 'dimanche') { const d = dessertDuDimanche(cleSemaine); if (d) p.dessert = d; }
  return p;
}
function plats(s, sauf) { return JOURS.filter(j => j.cle !== sauf && s.repas[j.cle] && s.repas[j.cle].id).map(j => rec(s.repas[j.cle].id)).filter(Boolean); }
function proposer(cleSemaine, tout) {
  const s = semaine(cleSemaine);
  JOURS.forEach(j => {
    const p = s.repas[j.cle];
    if (!tout && p && p.id && p.garde) return;
    s.repas[j.cle] = null;
  });
  JOURS.forEach(j => {
    if (s.repas[j.cle]) return;
    s.repas[j.cle] = platDuJour(choisir(j.type, plats(s, j.cle), cleSemaine), j.type, cleSemaine);
  });
  s.statut = 'proposition';
  sauver();
}
function changer(cleSemaine, jour) {
  const s = semaine(cleSemaine); const j = JOURS.find(x => x.cle === jour);
  const actuel = s.repas[jour] && s.repas[jour].id;
  s.repas[jour] = platDuJour(choisir(j.type, plats(s, jour), cleSemaine, actuel), j.type, cleSemaine);
  if (s.statut === 'validee') s.statut = 'proposition';
  sauver(); rendre();
}

function controles(cleSemaine) {
  const s = semaine(cleSemaine); const ps = plats(s); const out = [];
  const interdits = ps.filter(estExclue);
  out.push(interdits.length ? { ok: false, t: 'Interdit : ' + interdits.map(r => r.nom).join(', ') } : { ok: true, t: 'Aucun interdit (' + INTERDITS.filter(i => S.reglages.interdits[i.cle]).map(i => i.nom.toLowerCase()).join(', ') + ')' });
  const rs = recents(cleSemaine); const rep = ps.filter(r => rs.has(r.id));
  const n = S.reglages.delaiSemaines;
  out.push(rep.length ? { ok: false, t: 'Mangé ces ' + n + ' dernières semaines : ' + rep.map(r => r.nom).join(', ') } : { ok: true, t: 'Aucun plat mangé ces ' + n + ' dernières semaines' });
  const h = ps.filter(aViandeHachee).length;
  out.push(h > 1 ? { ok: false, t: 'Viande hachée ' + h + ' fois' } : { ok: true, t: 'Viande hachée : ' + (h ? 'une fois' : 'aucune') + ' cette semaine' });
  const f = {}; ps.forEach(r => { if (r.feculent && r.feculent !== 'aucun') f[r.feculent] = (f[r.feculent] || 0) + 1; });
  const doubles = Object.entries(f).filter(([, v]) => v > 1);
  out.push(doubles.length ? { ok: doubles.every(([, v]) => v <= 2) ? 'moyen' : false, t: doubles.map(([k, v]) => k.charAt(0).toUpperCase() + k.slice(1) + ' ' + v + ' fois').join(', ') + (doubles.every(([, v]) => v <= 2) ? ' (accepté)' : '') } : { ok: true, t: 'Aucun féculent répété' });
  const ty = {}; ps.forEach(r => { const t = typePlat(r); if (t) ty[t] = (ty[t] || 0) + 1; });
  const dt = Object.entries(ty).filter(([, v]) => v > 1);
  out.push(dt.length ? { ok: false, t: 'Même type de plat : ' + dt.map(([k, v]) => k + ' ×' + v).join(', ') } : { ok: true, t: 'Pas deux plats du même type' });
  const mois = deIso(cleSemaine).getMonth(); const hs = ps.filter(r => !saisonOk(r, mois));
  out.push(hs.length ? { ok: false, t: 'Hors saison : ' + hs.map(r => r.nom).join(', ') } : { ok: true, t: 'Plats de saison' });
  return out;
}

/* ---------- quantités ---------- */
function nombre(q) { if (q == null) return null; q = String(q).trim(); if (q === '1/2') return 0.5; if (q === '1/4') return 0.25; if (/^\d+(,\d+)?$/.test(q)) return parseFloat(q.replace(',', '.')); return null; }
function fmt(n) { const r = Math.round(n * 100) / 100; return String(r).replace('.', ','); }
function echelle(q, f) {
  if (q == null || f === 1) return q;
  const n = nombre(q); if (n != null) return fmt(n * f);
  return String(q).replace(/\d+(,\d+)?/g, m => fmt(parseFloat(m.replace(',', '.')) * f));
}
function libQ(i, f) {
  const q = echelle(i.quantite, f); if (q == null) return '';
  const n = nombre(q); if (n != null && n < 1 && i.unite === 'kg') return fmt(n * 1000) + ' g';
  if (n != null && n < 1 && i.unite === 'L') return fmt(n * 100) + ' cl';
  return q + (i.unite ? ' ' + i.unite : '');
}

/* ---------- liste de courses ---------- */
function rayonDe(nom) {
  const n = nom.toLowerCase(); const R = S.reglages.rayons;
  const has = (...k) => k.some(x => n.includes(x));
  if (has('surgel', 'petits pois')) return R[5];
  if (has('poulet', 'porc', 'bœuf', 'boeuf', 'dinde', 'jambon', 'lardons', 'bacon', 'merguez', 'saucisse', 'petit salé', 'paleron', 'canard', 'colin', 'lieu', 'poisson', 'crevettes', 'steak') && !has('bouillon', 'sauce', 'mozzarella')) return R[4];
  if (has('huile', 'farine', 'maïzena', 'sucre') || /(^|[^b])œufs?\b/.test(n) || n === 'lait') return R[2];
  if (has('lessive', 'pastille', 'éponge', 'sac poubelle', 'sacs poubelle', 'papier toilette', 'essuie', 'gel douche', 'shampo', 'dentifrice', 'savon', 'déodorant', 'coton')) return R[0];
  if (has('bouillon', 'sauce soja', 'vin ', 'concentré', 'coulis', 'concassées', 'purée de tomates', 'miel', 'moutarde', 'cerneaux', 'cacahuète', 'olives', 'maïs', 'haricots rouges', 'haricots noirs', 'pois chiches', 'lentilles', 'pâtes', 'pâte de curry', 'riz', 'semoule', 'quinoa', 'boulgour', 'blé', 'nouilles', 'tortillas', 'wraps', 'pita', 'pain', 'tapioca', 'lasagnes', 'coquillettes', 'fusilli', 'penne', 'spaghetti', 'tagliatelles', 'lait de coco', 'épices', 'paprika', 'cumin', 'curry', 'ras el hanout', 'cannelle', 'muscade', 'origan', 'laurier', 'thym', 'herbes de provence', 'poivre', 'sel', 'vinaigr', 'flocons', 'thon', 'béchamel', 'noix', 'sirop', 'café', 'thé', 'chocolat', 'biscuit', 'céréales', 'confiture', 'chewing')) return R[1];
  return R[3];
}
function repasDeLaSemaine(s) {
  const out = [];
  JOURS.forEach(j => { const p = s.repas[j.cle]; if (!p || !p.id) return; [p.id].concat(p.avec || [], p.dessert ? [p.dessert] : []).forEach(id => { const r = rec(id); if (r) out.push(r); }); });
  return out;
}
function liste(cleSemaine) {
  const s = semaine(cleSemaine); const R = S.reglages.rayons;
  const par = {}; R.forEach(r => { par[r] = { lignes: {}, placard: new Set() }; });
  repasDeLaSemaine(s).forEach(r => r.ingredients.forEach(i => {
    const nom = i.nom.trim(); const cle = cleNom(nom);
    if (/^eau$/.test(nom.toLowerCase())) return;
    const ray = par[i.rayon] ? i.rayon : rayonDe(nom);
    if (EPICES.test(nom.toLowerCase())) { par[ray].placard.add(nom.replace(/^sel, /, '')); return; }
    const L = par[ray].lignes; L[cle] = L[cle] || { nom, qte: {}, autres: [] };
    if (nom.length > L[cle].nom.length) L[cle].nom = nom;
    let n = nombre(i.quantite);
    if (n != null) { let u = i.unite || ''; if (u === 'kg') { n *= 1000; u = 'g'; } if (u === 'L') { n *= 100; u = 'cl'; } if (u === 'ml') { n /= 10; u = 'cl'; } const ku = u.split(' ').map(w => w.length > 2 ? w.replace(/s$/, '') : w).join(' '); L[cle].formes = L[cle].formes || {}; (L[cle].formes[ku] = L[cle].formes[ku] || new Set()).add(u); L[cle].qte[ku] = (L[cle].qte[ku] || 0) + n; }
    else if (i.quantite != null) L[cle].autres.push(i.quantite + (i.unite ? ' ' + i.unite : ''));
  }));
  const fruits = (S.fruits || {})[cleSaisonFruits(deIso(cleSemaine).getMonth())];
  return R.map(ray => ({
    rayon: ray,
    lignes: Object.entries(par[ray].lignes).map(([cle, l]) => ({
      cle, nom: l.nom.charAt(0).toUpperCase() + l.nom.slice(1),
      q: Object.entries(l.qte).sort((a, b) => (b[0] === 'g') - (a[0] === 'g') || (b[0] === 'cl') - (a[0] === 'cl')).map(([u, v]) => { const fs = [...((l.formes || {})[u] || [u])]; const aff = v > 1 ? (fs.find(f => /s$/.test(f)) || fs[0]) : (fs.find(f => !/s$/.test(f)) || fs[0]); return u === 'g' && v >= 1000 ? fmt(v / 1000) + ' kg' : u === 'cl' && v >= 100 ? fmt(v / 100) + ' L' : fmt(v) + (aff ? ' ' + aff : ''); }).concat(l.autres).join(' + ')
    })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
    placard: [...par[ray].placard],
    ajouts: (s.courses.ajouts || []).map((a, k) => ({ ...a, k })).filter(a => a.rayon === ray),
    toujours: ray === R[3] ? ['Yaourts brassés', 'Skyr', 'Fruits de saison' + (fruits ? ' : ' + fruits.join(', ') : '')] : []
  }));
}
function cleNom(nom) { return nom.toLowerCase().replace(/^(gros|grosses?|petits?|petites?) /, '').split(' ').map(w => w.length > 3 ? w.replace(/(s|x)$/, '') : w).join(' '); }
function texteListe(cleSemaine) {
  const s = semaine(cleSemaine); const L = liste(cleSemaine); let t = 'Courses – ' + libelleSemaine(cleSemaine) + '\n';
  L.forEach(r => {
    const lignes = r.lignes.filter(l => !s.courses.coches[l.cle]).map(l => '- ' + l.nom + (l.q ? ' : ' + l.q : ''))
      .concat(r.ajouts.filter(a => !a.coche).map(a => '- ' + a.nom))
      .concat(r.toujours.filter(x => !s.courses.coches['@' + x]).map(x => '- ' + x));
    if (lignes.length) t += '\n' + r.rayon + '\n' + lignes.join('\n') + '\n';
  });
  return t;
}

/* ---------- saisie d'une recette ---------- */
const UNITES = '(kg|g|cl|ml|L|c\\. à s\\.(?: bombées)?|c\\. à c\\.|boîtes? moyennes?|grandes? boîtes?|boîtes?|briques?|paquets?|sachets?|pots?|tranches?|gousses?|têtes?|bottes?|filets?|poignées?|pincées?|feuilles?|noix|petits? tubes?|boules?|blocs?|cuisses?|pièces?)';
function lireIngredient(s) {
  s = s.trim().replace(/^[-•*]\s*/, '');
  const m = s.match(new RegExp('^(\\d+(?:[,.]\\d+)?(?:\\s*(?:à|ou)\\s*\\d+(?:[,.]\\d+)?)?|1/2|1/4)\\s+(?:' + UNITES + '\\s+)?(?:de |d\')?(.+)$'));
  if (!m) return { brut: s, quantite: null, unite: null, nom: s, rayon: rayonDe(s) };
  return { brut: s, quantite: m[1].replace('.', ','), unite: m[2] || null, nom: m[3], rayon: rayonDe(m[3]) };
}
function slug(t) { return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'recette'; }

/* ---------- rendu ---------- */
const $ = s => document.querySelector(s);
function rendre() {
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('actif', a.dataset.vue === (['fiche', 'edition', 'ia'].includes(vue.nom) ? 'recettes' : vue.nom)));
  const m = $('#vue');
  m.innerHTML = ({ semaine: vSemaine, recettes: vRecettes, fiche: vFiche, edition: vEdition, ia: vIA, courses: vCourses, historique: vHistorique, reglages: vReglages }[vue.nom] || vSemaine)();
  lier();
  afficherEtat();
}
function lienRecette(id, txt, cls) { return '<a href="#fiche/' + esc(id) + '" class="' + (cls || '') + '" data-ouvre="' + esc(id) + '">' + esc(txt) + '</a>'; }

function vSemaine() {
  const cle = vue.semaine; const s = semaine(cle);
  const vide = !JOURS.some(j => s.repas[j.cle]);
  const statut = s.statut === 'validee' ? '<div class="surtitre ok">Menus validés</div>' : vide ? '<div class="surtitre">Pas encore de menus</div>' : '<div class="surtitre">Proposition · à valider</div>';
  let h = '<div class="entete"><div>' + statut + '<h1 class="titre">' + esc(libelleSemaine(cle)) + '</h1></div><div class="actions">' +
    '<button class="btn petit" data-act="sem-prec" aria-label="Semaine précédente">←</button><button class="btn petit" data-act="sem-suiv" aria-label="Semaine suivante">→</button>' +
    (vide ? '<button class="btn principal" data-act="proposer">Proposer les menus</button>' :
      '<button class="btn" data-act="reproposer">Tout reproposer</button>' +
      (s.statut === 'validee' ? '<button class="btn principal" data-act="aller-courses">Voir la liste de courses</button>' : '<button class="btn principal" data-act="valider">Valider les menus → courses</button>')) +
    '</div></div>';
  if (vide) return h + '<div class="carte"><p style="margin:0;font-size:15px;line-height:1.6">Cliquez sur « Proposer les menus » : l\'appli choisit 6 repas en respectant les règles de la famille. Vous pourrez ensuite changer chaque jour avant de valider.</p></div>';
  h += '<div class="grille">';
  JOURS.forEach(j => {
    const p = s.repas[j.cle]; const r = p && rec(p.id);
    const moment = s.vacances ? 'midi' : 'soir';
    const titreJour = j.type === 'dimanche' ? 'Dimanche · joker' : j.nom + ' ' + moment;
    const parts = r ? (r.parts + ' parts') : '';
    let restes = j.type === 'vendredi' ? 'Pas de restes' : 'Restes : ' + (s.vacances ? (j.cle === 'dim' ? 'dimanche soir' : j.nom.toLowerCase() + ' soir') : j.suivant + ' midi');
    if (r && r.parts !== 8) restes = 'Pas de restes';
    h += '<div class="carte repas' + (r ? '' : ' vide') + '"><div class="haut"><b>' + titreJour + '</b><span>' + parts + '</span></div>';
    if (r) {
      h += lienRecette(r.id, r.nom, 'plat');
      const plus = (p.avec || []).map(rec).filter(Boolean).map(x => lienRecette(x.id, x.nom)).concat(p.dessert && rec(p.dessert) ? ['Dessert : ' + lienRecette(p.dessert, rec(p.dessert).nom)] : []);
      if (plus.length) h += '<div class="plus">' + plus.join(' · ') + '</div>';
      h += '<div class="plus">' + restes + '</div><div class="etiquettes">' + (r.proteine_principale ? '<span class="tag p">' + esc(cap(r.proteine_principale)) + '</span>' : '') + (r.feculent && r.feculent !== 'aucun' ? '<span class="tag f">' + esc(cap(r.feculent)) + '</span>' : '') + (r.temps ? '<span class="tag">' + esc(r.temps) + '</span>' : '') + (estExclue(r) ? '<span class="tag x">interdit</span>' : '') + '</div>';
    } else h += '<div class="plat">Aucune recette disponible</div>';
    h += '<div class="actions"><button class="btn petit" data-act="changer" data-jour="' + j.cle + '">Changer</button><button class="btn petit" data-act="choisir" data-jour="' + j.cle + '">Choisir moi-même</button>' +
      (j.type === 'dimanche' ? '<button class="btn petit" data-act="dessert" data-jour="dim">' + (p && p.dessert ? 'Sans dessert' : 'Ajouter un dessert') + '</button>' : '') + '</div></div>';
  });
  h += '</div><div class="ligne"><section class="carte regles"><h2 style="font-size:16px">Règles de la famille</h2><ul>' +
    controles(cle).map(c => '<li class="' + (c.ok === true ? '' : 'alerte') + '">' + (c.ok === true ? '✓ ' : '• ') + esc(c.t) + '</li>').join('') +
    '</ul></section><section class="carte sombre" style="flex:1 1 260px"><h2 style="font-size:16px;margin-bottom:8px">Mode vacances</h2><p style="margin:0 0 12px;font-size:14px;line-height:1.5">On cuisine à midi, les restes font le soir.</p><label class="case"><input type="checkbox" data-act="vacances"' + (s.vacances ? ' checked' : '') + '> Activer pour cette semaine</label></section></div>';
  return h;
}
function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }

function vFiche() {
  const r = rec(vue.recette); if (!r) { vue.nom = 'recettes'; return vRecettes(); }
  const base = typeof r.parts === 'number' ? r.parts : null;
  const cible = vue.parts || base; const f = base && cible ? cible / base : 1;
  const df = derniereFois(r.id);
  const motifs = motifsInterdits(r).filter(m => S.reglages.interdits[m]);
  let h = '<button class="btn lien" data-act="retour">← Retour</button><div class="entete"><div style="flex:1 1 420px"><h1 class="titre" style="margin:0">' + esc(r.nom) + '</h1><div class="etiquettes" style="margin-top:12px">' +
    (r.proteine_principale ? '<span class="tag p">' + esc(cap(r.proteine_principale)) + '</span>' : '') + (r.feculent && r.feculent !== 'aucun' ? '<span class="tag f">' + esc(cap(r.feculent)) + '</span>' : '') +
    (r.saison ? '<span class="tag">' + esc(cap(r.saison)) + '</span>' : '') + (r.occasion ? '<span class="tag">' + esc(cap(r.occasion)) + '</span>' : '') + (r.temps ? '<span class="tag">' + esc(r.temps) + '</span>' : '') +
    '<span class="tag">' + (df ? 'Dernière fois : ' + esc(df.libelle) : 'Jamais au menu') + '</span>' + (motifs.length ? '<span class="tag x">exclue · ' + motifs.map(nomInterdit).join(', ') + '</span>' : '') +
    '</div></div><div class="actions"><button class="btn" data-act="editer">Modifier</button><button class="btn" data-act="imprimer">Imprimer</button></div></div>';
  h += '<div class="recette"><section class="carte ing"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px"><h2 style="font-size:18px">Ingrédients</h2>' +
    (base ? '<div class="bascule" role="group" aria-label="Nombre de parts">' + [4, 8].map(n => '<button data-act="parts" data-n="' + n + '" class="' + (cible === n ? 'on' : '') + '">' + n + ' parts</button>').join('') + '</div>' : '<span class="discret">' + esc(r.parts) + '</span>') + '</div><ul>' +
    r.ingredients.map(i => '<li><span>' + esc(cap(i.nom)) + '</span><b>' + esc(libQ(i, f)) + '</b></li>').join('') + '</ul></section>' +
    '<section class="carte prep"><h2 style="font-size:18px;margin-bottom:14px">Préparation</h2><ol>' + r.etapes.map(e => '<li>' + esc(e) + '</li>').join('') + '</ol>' +
    (r.note ? '<div class="note">' + esc(r.note) + '</div>' : '') + '</section></div>';
  return h;
}

function vRecettes() {
  const q = vue.recherche.trim().toLowerCase();
  const F = { toutes: () => true, poulet: r => /poulet/.test(r.proteine_principale || ''), porc: r => /porc|lardons|jambon|merguez/.test(r.proteine_principale || ''), boeuf: r => /bœuf/.test(r.proteine_principale || ''),
    poisson: r => /poisson|crevettes/.test(r.proteine_principale || ''), vege: r => /légumineuses|œufs|laitage|fromage/.test(r.proteine_principale || '') && !/jambon|lardons/.test(r.proteine_principale), vendredi: r => r.occasion === 'vendredi soir',
    dimanche: r => r.occasion === 'dimanche', saison: r => saisonOk(r, new Date().getMonth()) && !!r.saison, desserts: r => r.categorie !== 'plat', exclues: r => estExclue(r) };
  const libF = [['toutes', 'Toutes'], ['poulet', 'Poulet'], ['porc', 'Porc'], ['boeuf', 'Bœuf'], ['poisson', 'Poisson'], ['vege', 'Sans viande'], ['vendredi', 'Vendredi soir'], ['dimanche', 'Dimanche'], ['saison', 'De saison'], ['desserts', 'Desserts, accompagnements'], ['exclues', 'Exclues']];
  const res = S.recettes.filter(r => (F[vue.filtre] || F.toutes)(r) && (!q || texteRecette(r).includes(q))).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const nEx = S.recettes.filter(estExclue).length;
  let h = '<div class="deux"><div class="large"><div class="entete"><h1 class="titre" style="margin:0">Recettes <span style="font-size:20px;color:var(--gris);font-weight:500">' + (S.recettes.length - nEx) + ' + ' + nEx + ' exclues</span></h1><div class="actions"><button class="btn" data-act="nouvelle">+ Nouvelle recette</button><button class="btn principal" data-act="ia">Ajouter avec l\'IA</button></div></div>' +
    '<label class="champ">Rechercher une recette ou un ingrédient<input type="search" id="recherche" value="' + esc(vue.recherche) + '" placeholder="ex. poireaux, pois chiches, gratin"></label>' +
    '<div class="filtres">' + libF.map(([k, l]) => '<button class="puce' + (vue.filtre === k ? ' on' : '') + '" data-act="filtre" data-f="' + k + '">' + l + '</button>').join('') + '</div>' +
    '<div class="discret">' + res.length + ' recette' + (res.length > 1 ? 's' : '') + '</div><div class="tableau"><table><thead><tr><th>Recette</th><th>Protéine</th><th>Féculent</th><th>Parts</th><th>Dernière fois</th></tr></thead><tbody>' +
    res.map(r => { const df = derniereFois(r.id); const m = motifsInterdits(r).filter(x => S.reglages.interdits[x]); return '<tr><td>' + lienRecette(r.id, r.nom) + (m.length ? ' <span class="tag x">exclue · ' + m.map(nomInterdit).join(', ') + '</span>' : '') + '</td><td>' + esc(cap(r.proteine_principale || '—')) + '</td><td>' + esc(cap(r.feculent || '—')) + '</td><td>' + esc(r.parts) + '</td><td>' + esc(df ? df.libelle : '—') + '</td></tr>'; }).join('') +
    '</tbody></table></div></div><aside class="etroit">' + blocInterdits() + '</aside></div>';
  return h;
}
function blocInterdits() {
  return '<section class="carte"><h2 style="font-size:16px;margin-bottom:4px">Interdits</h2><p class="discret" style="margin:0 0 8px;line-height:1.5">Décochez pour autoriser à nouveau : les recettes reviennent dans les propositions.</p>' +
    INTERDITS.map(i => { const n = S.recettes.filter(r => motifsInterdits(r).includes(i.cle)).length; return '<label class="sw"><span>' + i.nom + ' <small class="discret">(' + (n ? n + ' recette' + (n > 1 ? 's' : '') : 'aucune recette') + ')</small></span><input type="checkbox" data-act="interdit" data-i="' + i.cle + '"' + (S.reglages.interdits[i.cle] ? ' checked' : '') + ' aria-label="' + i.nom + ' interdit"></label>'; }).join('') + '</section>';
}

function vEdition() {
  const r = vue.recette ? rec(vue.recette) : null;
  const v = r || vue.brouillon || { nom: '', categorie: 'plat', parts: 8, proteine_principale: '', feculent: '', saison: '', occasion: '', temps: '', ingredients: [], etapes: [], note: '' };
  const opt = (vals, cur) => vals.map(([k, l]) => '<option value="' + esc(k) + '"' + ((cur || '') === k ? ' selected' : '') + '>' + esc(l) + '</option>').join('');
  return '<button class="btn lien" data-act="retour">← Retour</button><h1 class="titre" style="margin:0">' + (r ? 'Modifier la recette' : 'Nouvelle recette') + '</h1><form id="form-recette" class="carte" style="display:flex;flex-direction:column;gap:16px">' +
    '<label class="champ">Nom<input name="nom" required value="' + esc(v.nom) + '"></label>' +
    '<div class="ligne"><label class="champ" style="flex:1 1 160px">Type<select name="categorie">' + opt([['plat', 'Plat'], ['dessert', 'Dessert'], ['accompagnement', 'Accompagnement']], v.categorie) + '</select></label>' +
    '<label class="champ" style="flex:1 1 120px">Parts<input name="parts" value="' + esc(v.parts) + '"></label>' +
    '<label class="champ" style="flex:1 1 160px">Protéine principale<input name="proteine" value="' + esc(v.proteine_principale || '') + '" placeholder="poulet, porc…"></label>' +
    '<label class="champ" style="flex:1 1 160px">Féculent<input name="feculent" value="' + esc(v.feculent || '') + '" placeholder="riz, pâtes, aucun…"></label></div>' +
    '<div class="ligne"><label class="champ" style="flex:1 1 160px">Saison<select name="saison">' + opt([['', 'Toute l\'année'], ['été', 'Été'], ["fin d'été", 'Fin d\'été'], ['automne', 'Automne'], ['hiver', 'Hiver'], ['automne-hiver', 'Automne-hiver']], v.saison) + '</select></label>' +
    '<label class="champ" style="flex:1 1 160px">Occasion<select name="occasion">' + opt([['', 'Semaine (lundi-jeudi)'], ['vendredi soir', 'Vendredi soir'], ['dimanche', 'Dimanche']], v.occasion) + '</select></label>' +
    '<label class="champ" style="flex:1 1 160px">Temps<input name="temps" value="' + esc(v.temps || '') + '" placeholder="20 min + 30 min"></label></div>' +
    '<label class="champ">Ingrédients, un par ligne (ex. « 600 g lentilles vertes »)<textarea name="ingredients">' + esc(v.ingredients.map(i => i.brut).join('\n')) + '</textarea></label>' +
    '<label class="champ">Étapes, une par ligne<textarea name="etapes">' + esc(v.etapes.join('\n')) + '</textarea></label>' +
    '<label class="champ">Note<input name="note" value="' + esc(v.note || '') + '"></label>' +
    '<div class="actions"><button class="btn principal" type="submit">Enregistrer</button>' + (r ? '<button class="btn" type="button" data-act="supprimer">Supprimer la recette</button>' : '') + '</div></form>';
}

function vCourses() {
  const cle = vue.semaine; const s = semaine(cle);
  const n = JOURS.filter(j => s.repas[j.cle] && s.repas[j.cle].id).length;
  let h = '<div class="entete"><div><div class="surtitre ' + (s.statut === 'validee' ? 'ok' : '') + '">' + (s.statut === 'validee' ? 'Menus validés' : 'Menus pas encore validés') + ' · ' + n + ' repas</div><h1 class="titre">Courses · ' + esc(libelleSemaine(cle).replace('Semaine du ', 'du ')) + '</h1><p class="sous">Dans l\'ordre des rayons du magasin. Les quantités de plusieurs recettes sont additionnées.</p></div>' +
    '<div class="actions"><button class="btn petit" data-act="sem-prec" aria-label="Semaine précédente">←</button><button class="btn petit" data-act="sem-suiv" aria-label="Semaine suivante">→</button><button class="btn principal" data-act="notes">Envoyer dans Notes</button>' + (navigator.share ? '<button class="btn" data-act="partager">Partager</button>' : '') + '<button class="btn" data-act="copier">Copier le texte</button><button class="btn" data-act="imprimer">Imprimer</button></div></div>';
  if (!n) return h + '<div class="carte">Pas encore de menus pour cette semaine. <button class="btn petit" data-act="aller-semaine">Proposer les menus</button></div>';
  const rec2 = (S.regles_famille && S.regles_famille.achats_recurrents_tableau) || [];
  h += '<section class="carte sombre"><h2 style="font-size:15px;margin-bottom:10px">Tableau noir</h2><form id="form-ajout" class="ligne" style="gap:10px;align-items:flex-end"><label class="champ" style="flex:3 1 240px;color:#cfdad2">Article<input id="ajout-nom" placeholder="ex. lessive, gel douche M"></label><label class="champ" style="flex:2 1 200px;color:#cfdad2">Rayon<select id="ajout-rayon"><option value="">Deviner</option>' + S.reglages.rayons.map(r => '<option>' + esc(r) + '</option>').join('') + '</select></label><button class="btn" type="submit">Ajouter</button></form>' +
    (rec2.length ? '<div class="filtres" style="margin-top:12px">' + rec2.map(x => '<button class="puce" data-act="ajout-rapide" data-nom="' + esc(x) + '">+ ' + esc(x) + '</button>').join('') + '</div>' : '') + '</section><div class="colonnes">';
  liste(cle).forEach(r => {
    if (!r.lignes.length && !r.ajouts.length && !r.toujours.length && !r.placard.length) return;
    h += '<section class="carte rayon"><h2>' + esc(r.rayon) + '</h2>' +
      r.ajouts.map(a => '<label class="it' + (a.coche ? ' coche' : '') + '"><input type="checkbox" data-act="coche-ajout" data-k="' + a.k + '"' + (a.coche ? ' checked' : '') + '><span>' + esc(a.nom) + '</span><span class="tag tb" style="flex:none">tableau</span><button class="btn lien" data-act="retirer-ajout" data-k="' + a.k + '" aria-label="Retirer ' + esc(a.nom) + '">✕</button></label>').join('') +
      r.lignes.map(l => { const c = !!s.courses.coches[l.cle]; return '<label class="it' + (c ? ' coche' : '') + '"><input type="checkbox" data-act="coche" data-c="' + esc(l.cle) + '"' + (c ? ' checked' : '') + '><span>' + esc(l.nom) + '</span><b>' + esc(l.q) + '</b></label>'; }).join('') +
      (r.toujours.length ? '<div class="sec">Toujours</div>' + r.toujours.map(x => { const c = !!s.courses.coches['@' + x]; return '<label class="it' + (c ? ' coche' : '') + '"><input type="checkbox" data-act="coche" data-c="@' + esc(x) + '"' + (c ? ' checked' : '') + '><span>' + esc(x) + '</span></label>'; }).join('') : '') +
      (r.placard.length ? '<div class="placard">Placard : ' + esc(r.placard.join(', ')) + '</div>' : '') + '</section>';
  });
  return h + '</div>';
}

function vHistorique() {
  const h = semainesHistorique().slice().reverse();
  return '<h1 class="titre" style="margin:0">Historique</h1><p class="sous" style="margin-top:-12px">Les semaines validées dans l\'appli, puis les menus repris des anciennes conversations.</p><div class="grille histo">' +
    h.map(w => '<div class="carte"><b>' + esc(cap(w.libelle)) + '</b>' + (w.importe ? '<span class="discret">avant l\'appli</span>' : '') + '<ul>' + w.ids.map(id => { const r = rec(id); return '<li>' + (r ? lienRecette(id, r.nom) : esc(id)) + '</li>'; }).join('') + '</ul>' + (w.cle ? '<button class="btn petit" data-act="ouvrir-semaine" data-s="' + w.cle + '">Ouvrir la semaine</button>' : '') + '</div>').join('') + '</div>';
}

function vReglages() {
  const RF = S.regles_famille || {};
  return '<h1 class="titre" style="margin:0">Réglages</h1><div class="deux"><div class="large">' +
    '<section class="carte" style="display:flex;flex-direction:column;gap:12px"><h2 style="font-size:16px">Règles de la semaine</h2><div style="font-size:14px;line-height:1.7">Lundi à jeudi : 8 parts, les restes font le déjeuner du lendemain<br>Vendredi soir : 4 parts, sans restes<br>Dimanche : repas joker (plat et dessert de saison)<br>Mode vacances : on cuisine à midi, les restes font le soir</div>' +
    '<label class="champ" style="max-width:320px">Ne pas reproposer un plat avant (semaines)<input type="number" min="0" max="12" id="delai" value="' + esc(S.reglages.delaiSemaines) + '"></label></section>' +
    (EN_LIGNE ? '<section class="carte" style="display:flex;flex-direction:column;gap:12px"><h2 style="font-size:16px">Membres de la famille</h2><p style="margin:0;font-size:14px;line-height:1.6">Ces adresses peuvent se connecter et ont toutes les mêmes droits.</p><ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.9">' + EN_LIGNE.membres().map(m => '<li>' + esc(m) + (EN_LIGNE.estAdmin() && m !== EN_LIGNE.email() ? ' <button class="btn lien" data-act="retirer-membre" data-m="' + esc(m) + '">retirer</button>' : '') + '</li>').join('') + '</ul>' +
      (EN_LIGNE.estAdmin() ? '<form id="form-membre" class="ligne" style="gap:10px;align-items:flex-end"><label class="champ" style="flex:1 1 280px">Ajouter une adresse e-mail<input type="email" id="nouveau-membre" placeholder="prenom@gmail.com"></label><button class="btn" type="submit">Ajouter</button></form>' : '') + '</section>' +
      '<section class="carte" style="display:flex;flex-direction:column;gap:12px"><h2 style="font-size:16px">Sauvegarde</h2><p style="margin:0;font-size:14px;line-height:1.6">Les données sont en ligne et partagées par la famille. Vous pouvez en garder une copie, ou recharger celle de l\'appli utilisée sur l\'ordinateur.</p><div class="actions"><button class="btn" data-act="exporter">Exporter une copie</button><button class="btn" data-act="importer">Importer une sauvegarde</button><input type="file" id="fichier-import" accept=".json,application/json" hidden></div></section>' :     '<section class="carte" style="display:flex;flex-direction:column;gap:12px"><h2 style="font-size:16px">Sauvegarde</h2><p style="margin:0;font-size:14px;line-height:1.6">Tout est enregistré dans ce navigateur, sur cet ordinateur. Pour ne rien perdre, gardez aussi une copie dans un fichier.</p>' +
    '<div class="actions"><button class="btn principal" data-act="fichier">' + (poignee ? 'Changer de fichier de sauvegarde' : 'Sauvegarde automatique dans un fichier') + '</button><button class="btn" data-act="exporter">Exporter une copie</button><button class="btn" data-act="importer">Importer une sauvegarde</button><input type="file" id="fichier-import" accept=".json,application/json" hidden></div>' +
    '<p class="discret" style="margin:0;line-height:1.5">' + (poignee ? 'Chaque modification est recopiée dans « ' + esc(poignee.name) + ' ».' : 'La sauvegarde automatique fonctionne avec Chrome ou Edge. Avec Safari, utilisez « Exporter une copie » de temps en temps.') + '</p></section>') +
    '<section class="carte" style="display:flex;flex-direction:column;gap:12px"><h2 style="font-size:16px">Assistant IA (Gemini, gratuit)</h2><p style="margin:0;font-size:14px;line-height:1.6">Sert à créer de nouvelles recettes. Il faut une clé gratuite Google : sur <b>aistudio.google.com/apikey</b>, connectez-vous avec votre compte Google, cliquez sur « Create API key », copiez la clé et collez-la ici. ' + (EN_LIGNE ? 'Elle est partagée par les membres de la famille et n\'est jamais exportée.' : 'Elle reste sur cet ordinateur et n\'est jamais exportée.') + '</p>' +
    '<div class="ligne" style="gap:10px;align-items:flex-end"><label class="champ" style="flex:1 1 280px">Clé Gemini<input type="password" id="cle-ia" autocomplete="off" value="' + esc(getCleIA() || '') + '" placeholder="AIza…"></label><button class="btn" data-act="cle-ia">Enregistrer</button><button class="btn" data-act="tester-ia"' + (getCleIA() ? '' : ' disabled') + '>Tester</button></div><p class="discret" id="etat-ia" style="margin:0"></p></section>' +
    '<section class="carte" style="display:flex;flex-direction:column;gap:12px"><h2 style="font-size:16px">Liste de courses dans Notes</h2><p style="margin:0;font-size:14px;line-height:1.6">Le bouton « Envoyer dans Notes » passe par un raccourci de l\'app Raccourcis du Mac, à créer une seule fois :</p><ol style="margin:0;padding-left:20px;font-size:14px;line-height:1.7"><li>Ouvrez l\'app <b>Raccourcis</b> et cliquez sur <b>+</b>.</li><li>Nommez le raccourci exactement comme ci-dessous.</li><li>Ajoutez l\'action <b>Créer une note</b> (app Notes) et mettez dans son texte la variable <b>Presse-papiers</b> (clic droit dans le champ › Insérer une variable › Presse-papiers). L\'appli copie la liste juste avant d\'ouvrir le raccourci.</li><li>Fermez la fenêtre : c\'est enregistré.</li></ol>' +
    '<div class="ligne" style="gap:10px;align-items:flex-end"><label class="champ" style="flex:1 1 280px">Nom du raccourci<input id="nom-raccourci" value="' + esc(S.reglages.raccourci || 'Courses vers Notes') + '"></label><button class="btn" data-act="raccourci">Enregistrer</button></div></section>' +
    (RF.objectifs ? '<section class="carte"><h2 style="font-size:16px;margin-bottom:8px">Objectifs de la famille</h2><p style="margin:0;font-size:14px;line-height:1.6">' + esc(RF.objectifs) + '</p></section>' : '') +
    ((S.idees || []).length ? '<section class="carte"><h2 style="font-size:16px;margin-bottom:8px">Idées pas encore détaillées</h2><ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.7">' + S.idees.map(i => '<li style="margin-bottom:6px">' + esc(i) + ' <button class="btn petit" data-act="ia" data-idee="' + esc(i) + '">Détailler avec l\'IA</button></li>').join('') + '</ul></section>' : '') +
    '</div><aside class="etroit">' + blocInterdits() + '<section class="carte"><h2 style="font-size:16px;margin-bottom:8px">Ordre des rayons</h2><ol style="margin:0;padding-left:20px;font-size:14px;line-height:1.7">' + S.reglages.rayons.map(r => '<li>' + esc(r.replace(/^\d+\.\s*/, '')) + '</li>').join('') + '</ol></section>' +
    (EN_LIGNE ? '' : '<section class="carte"><h2 style="font-size:16px;margin-bottom:8px">Repartir de zéro</h2><p class="discret" style="margin:0 0 10px;line-height:1.5">Efface les semaines et les recettes modifiées, et recharge les recettes de départ.</p><button class="btn petit" data-act="reinit">Réinitialiser</button></section>') + '</aside></div>';
}

/* ---------- choix manuel ---------- */
function ouvrirChoix(jour) {
  const cle = vue.semaine; const s = semaine(cle); const j = JOURS.find(x => x.cle === jour);
  const rs = recents(cle); const mois = deIso(cle).getMonth();
  let q = '';
  const M = $('#modale');
  function dessiner() {
    const res = S.recettes.filter(r => r.categorie === 'plat' && (!q || texteRecette(r).includes(q.toLowerCase()))).sort((a, b) => (candidats(j.type, cle).includes(b) - candidats(j.type, cle).includes(a)) || a.nom.localeCompare(b.nom, 'fr'));
    M.querySelector('.liste').innerHTML = res.map(r => {
      const notes = []; if (estExclue(r)) notes.push('interdit'); if (rs.has(r.id)) notes.push('mangé récemment'); if (!saisonOk(r, mois)) notes.push('hors saison');
      return '<div class="choix"><span><b>' + esc(r.nom) + '</b><br><span class="discret">' + esc(r.parts) + ' parts' + (notes.length ? ' · ' + notes.join(', ') : '') + '</span></span><button class="btn petit" data-id="' + esc(r.id) + '">Choisir</button></div>';
    }).join('') || '<p class="discret">Aucune recette.</p>';
    M.querySelectorAll('.choix button').forEach(b => b.onclick = () => {
      const r = rec(b.dataset.id); s.repas[jour] = platDuJour(r, j.type, cle); if (s.repas[jour]) s.repas[jour].garde = true;
      if (s.statut === 'validee') s.statut = 'proposition'; fermer(); sauver(); rendre();
    });
  }
  M.innerHTML = '<div class="boite" role="dialog" aria-modal="true" aria-label="Choisir une recette"><div class="entete"><h2 class="titre" style="font-size:24px">' + (j.type === 'dimanche' ? 'Dimanche' : j.nom) + ' : choisir une recette</h2><button class="btn petit" data-ferme>Fermer</button></div><label class="champ">Rechercher<input type="search" id="q-choix" placeholder="nom ou ingrédient"></label><div class="liste"></div></div>';
  M.hidden = false; dessiner();
  const inp = M.querySelector('#q-choix'); inp.focus(); inp.oninput = () => { q = inp.value; dessiner(); };
  M.querySelector('[data-ferme]').onclick = fermer;
  M.onclick = e => { if (e.target === M) fermer(); };
}
function fermer() { const M = $('#modale'); M.hidden = true; M.innerHTML = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modale').hidden) fermer(); });

/* ---------- Notes (via l'app Raccourcis) ---------- */
async function copierTexte(t) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(t); return true; } } catch (e) { /* on essaie autrement */ }
  const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } a.remove(); return ok;
}
async function envoyerNotes(texte) {
  const nom = S.reglages.raccourci || 'Courses vers Notes';
  const ok = await copierTexte(texte);
  if (!ok) { toast('Impossible de copier la liste : utilisez « Copier le texte ».'); return; }
  location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(nom) + '&input=clipboard';
  toast('Liste copiée, ouverture du raccourci « ' + nom + ' »…');
}

/* ---------- assistant IA (Gemini) ---------- */
const CLE_IA = 'atable-cle-gemini';
const MODELES_SECOURS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-2.5-flash'];
const API = 'https://generativelanguage.googleapis.com/v1beta/';
async function modeles(cle) {
  const memo = localStorage.getItem('atable-modele'); const liste = [];
  try {
    const r = await fetch(API + 'models?pageSize=200', { headers: { 'x-goog-api-key': cle } });
    if (r.ok) {
      const j = await r.json();
      const ok = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''))
        .filter(n => /^gemini-[\d.]+-flash$/.test(n));
      const v = n => parseFloat(n.match(/gemini-([\d.]+)/)[1]);
      ok.sort((a, b) => v(b) - v(a)).forEach(n => liste.push(n));
    } else if (r.status === 400 || r.status === 401 || r.status === 403) { throw new Error('cle'); }
  } catch (e) { if (e.message === 'cle') throw e; }
  MODELES_SECOURS.forEach(n => { if (!liste.includes(n)) liste.push(n); });
  if (memo && liste.includes(memo)) { liste.splice(liste.indexOf(memo), 1); liste.unshift(memo); }
  return liste;
}
async function appelIA(prompt, schema) {
  try { return await appelIA1(prompt, schema); }
  catch (e) { if (schema && e.message === 'echec') return await appelIA1(prompt + '\nRéponds uniquement avec un objet JSON ayant les clés : ' + Object.keys(schema.properties).join(', ') + '.', null); throw e; }
}
async function appelIA1(prompt, schema) {
  const cle = getCleIA(); if (!cle) throw new Error('sans-cle');
  const corps = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.9 } };
  if (schema) corps.generationConfig.responseSchema = schema;
  const erreurs = [];
  for (const m of await modeles(cle)) {
    for (let essai = 0; essai < 2; essai++) {
      let r;
      try { r = await fetch(API + 'models/' + m + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cle }, body: JSON.stringify(corps) }); }
      catch (e) { erreurs.push({ m, st: 0, msg: 'pas de connexion' }); break; }
      if (r.ok) {
        const j = await r.json(); localStorage.setItem('atable-modele', m);
        const t = (((j.candidates || [])[0] || {}).content || {}).parts; const txt = (t || []).map(p => p.text || '').join('');
        return JSON.parse(txt.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim());
      }
      const corpsErr = await r.text(); let msg = corpsErr.slice(0, 200); try { msg = JSON.parse(corpsErr).error.message; } catch (x) { /* texte brut */ }
      if ((r.status === 400 || r.status === 401 || r.status === 403) && /API key not valid|API_KEY_INVALID|unregistered callers/i.test(corpsErr)) throw new Error('cle');
      erreurs.push({ m, st: r.status, msg });
      if ((r.status === 503 || r.status === 500) && essai === 0) { await new Promise(ok => setTimeout(ok, 2500)); continue; }
      break;
    }
  }
  const utiles = erreurs.filter(e => e.st !== 404);
  const err = new Error(erreurs.some(e => e.st === 429) ? 'quota' : 'echec');
  const e0 = utiles[0] || erreurs[0];
  err.detail = e0 ? (e0.st === 503 ? 'Gemini est surchargé en ce moment' : e0.msg || String(e0.st)) + ' – ' + e0.m : '';
  throw err;
}
function messageErreurIA(e) {
  const m = { 'sans-cle': 'Ajoutez d\'abord votre clé Gemini dans Réglages.', cle: 'La clé Gemini est refusée : vérifiez-la dans Réglages.', quota: 'Quota gratuit atteint pour le moment : réessayez dans une minute (ou demain).' }[e.message];
  if (m) return m;
  if (e instanceof SyntaxError) return 'La réponse de l\'IA était incomplète. Réessayez.';
  return 'L\'IA n\'a pas répondu' + (e.detail ? ' (' + e.detail + ')' : ' (connexion Internet ?)') + '. Réessayez.';
}

async function testerIA() {
  const el = $('#etat-ia'); el.textContent = 'Test en cours…';
  try { const r = await appelIA('Réponds en JSON : {"ok": true}'); el.textContent = 'La clé fonctionne (modèle ' + localStorage.getItem('atable-modele') + ').'; }
  catch (e) { el.textContent = messageErreurIA(e); }
}
const SCHEMA_RECETTE = { type: 'OBJECT', properties: {
  nom: { type: 'STRING' }, categorie: { type: 'STRING', enum: ['plat', 'dessert', 'accompagnement'] }, parts: { type: 'INTEGER' }, temps: { type: 'STRING' },
  proteine_principale: { type: 'STRING' }, feculent: { type: 'STRING' }, saison: { type: 'STRING', description: "été, fin d'été, automne, hiver, automne-hiver, ou vide si toute l'année" },
  occasion: { type: 'STRING', description: 'dimanche, vendredi soir, ou vide' }, ingredients: { type: 'ARRAY', items: { type: 'STRING' } }, etapes: { type: 'ARRAY', items: { type: 'STRING' } }, note: { type: 'STRING' } },
  required: ['nom', 'categorie', 'parts', 'ingredients', 'etapes'] };
function consigneIA(demande, type) {
  const RF = S.regles_famille || {}; const interdits = INTERDITS.filter(i => S.reglages.interdits[i.cle]).map(i => i.nom.toLowerCase());
  const mois = new Date().toLocaleDateString('fr-FR', { month: 'long' });
  const exemples = S.recettes.filter(r => r.categorie === (type || 'plat')).slice(0, 40).map(r => r.nom).join(' ; ');
  return 'Tu es le cuisinier d\'une famille française de 4 personnes. Propose UNE recette en français, réaliste, précise et testée, avec des ingrédients de supermarché.\n' +
    'Demande de la famille : ' + (demande || 'une nouvelle idée') + '\n' + (type ? 'Type de recette attendu : ' + type + '.\n' : '') +
    'Règles de la famille :\n- ' + [RF.organisation, RF.dimanche, RF.objectifs].filter(Boolean).join('\n- ') + '\n' +
    '- Interdits absolus (ne jamais utiliser) : ' + interdits.join(', ') + '.\n- Nous sommes en ' + mois + ' : privilégie les produits de saison.\n' +
    '- Un plat de semaine fait 8 parts (dîner + restes du lendemain midi) ; un plat du vendredi soir ou un dessert fait 4 à 8 parts.\n' +
    '- Recettes déjà connues (ne pas proposer la même chose) : ' + exemples + '.\n' +
    'Format : ingrédients sous la forme « quantité unité nom » avec les unités g, kg, cl, ml, L, c. à s., c. à c. ou un nombre seul (ex. « 600 g lentilles vertes », « 4 carottes », « 20 cl crème liquide ») ; épices sans quantité acceptées (ex. « poivre »). ' +
    'Étapes courtes et numérotables, une par élément. proteine_principale en minuscules (ex. poulet, porc, bœuf, œufs, fromage ; « aucune » pour un dessert) ; feculent en minuscules (ex. riz, pâtes, pommes de terre, semoule, aucun). ' +
    'saison : laisser vide si toute l\'année. occasion : « dimanche » pour un plat ou un dessert du dimanche, « vendredi soir » pour un repas simple du vendredi, sinon vide. note : une astuce courte, ou vide.';
}
async function demanderIA() {
  const t = $('#ia-texte').value.trim(); vue.iaTexte = t; vue.iaType = $('#ia-type').value;
  const b = $('[data-act=ia-proposer]'); b.disabled = true; b.textContent = 'L\'IA réfléchit…'; $('#ia-erreur').textContent = '';
  try { vue.iaResultat = await appelIA(consigneIA(t, vue.iaType), SCHEMA_RECETTE); rendre(); }
  catch (e) { b.disabled = false; b.textContent = 'Proposer une recette'; $('#ia-erreur').textContent = messageErreurIA(e); }
}
function depuisIA(x) {
  const r = { nom: String(x.nom || 'Nouvelle recette').trim(), categorie: ['plat', 'dessert', 'accompagnement'].includes(x.categorie) ? x.categorie : 'plat', parts: parseInt(x.parts, 10) || 8,
    proteine_principale: (x.proteine_principale || '').toLowerCase() || null, feculent: (x.feculent || '').toLowerCase() || null,
    ingredients: (x.ingredients || []).map(String).filter(Boolean).map(lireIngredient), etapes: (x.etapes || []).map(String).filter(Boolean), source: 'IA (Gemini)' };
  if (x.temps) r.temps = String(x.temps); const sa = String(x.saison || '').toLowerCase().trim(); if (['été', "fin d'été", 'automne', 'hiver', 'automne-hiver'].includes(sa)) r.saison = sa; const oc = String(x.occasion || '').toLowerCase().trim(); if (oc === 'dimanche' || oc === 'vendredi soir') r.occasion = oc; if (x.note) r.note = String(x.note);
  return r;
}
function ajouterIA(modifier) {
  const r = depuisIA(vue.iaResultat);
  if (vue.iaIdee) S.idees = (S.idees || []).filter(i => i !== vue.iaIdee);
  if (modifier) { sauver(); aller('edition', { recette: null, brouillon: r }); return; }
  let b = slug(r.nom), id = b, k = 2; while (rec(id)) id = b + '-' + k++; r.id = id;
  S.recettes.push(r); sauver(); toast('Recette ajoutée'); aller('fiche', { recette: id, parts: null, iaResultat: null });
}
function vIA() {
  const types = [['plat', 'Plat'], ['dessert', 'Dessert'], ['accompagnement', 'Accompagnement']];
  const sansCle = !getCleIA();
  let h = '<button class="btn lien" data-act="retour">← Retour</button><h1 class="titre" style="margin:0">Ajouter une recette avec l\'IA</h1>' +
    (sansCle ? '<div class="carte" style="border-color:var(--rouille)">Il faut d\'abord une clé Gemini gratuite. <a href="#reglages" data-vue-lien="reglages">Aller dans Réglages</a></div>' : '') +
    '<section class="carte" style="display:flex;flex-direction:column;gap:14px"><label class="champ">Ce que vous voulez (ou collez une recette trouvée ailleurs)<textarea id="ia-texte" style="min-height:110px" placeholder="ex. un dessert du dimanche avec des poires, pas trop sucré">' + esc(vue.iaTexte || '') + '</textarea></label>' +
    '<div class="ligne" style="gap:10px;align-items:flex-end"><label class="champ" style="flex:0 1 220px">Type<select id="ia-type">' + types.map(([k, l]) => '<option value="' + k + '"' + ((vue.iaType || (/dessert|tarte|mousse|pommes au four|crumble/i.test(vue.iaTexte || '') ? 'dessert' : 'plat')) === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<button class="btn principal" data-act="ia-proposer"' + (sansCle ? ' disabled' : '') + '>' + (vue.iaResultat ? 'Autre proposition' : 'Proposer une recette') + '</button></div><p id="ia-erreur" style="margin:0;color:var(--rouille2);font-size:14px"></p>' +
    ((S.idees || []).length ? '<div class="filtres">' + S.idees.map(i => '<button class="puce" data-act="ia" data-idee="' + esc(i) + '">' + esc(i) + '</button>').join('') + '</div>' : '') + '</section>';
  if (vue.iaResultat) {
    const r = depuisIA(vue.iaResultat); const m = motifsInterdits(r).filter(x => S.reglages.interdits[x]);
    h += '<section class="carte" style="display:flex;flex-direction:column;gap:14px"><div class="entete"><div><div class="surtitre ok">Proposition de l\'IA</div><h2 class="titre" style="font-size:28px;margin-top:4px">' + esc(r.nom) + '</h2></div><div class="actions"><button class="btn principal" data-act="ia-ajouter">Ajouter aux recettes</button><button class="btn" data-act="ia-modifier">Modifier avant d\'ajouter</button></div></div>' +
      '<div class="etiquettes"><span class="tag">' + esc(cap(r.categorie)) + '</span><span class="tag">' + esc(r.parts) + ' parts</span>' + (r.proteine_principale ? '<span class="tag p">' + esc(cap(r.proteine_principale)) + '</span>' : '') + (r.feculent && r.feculent !== 'aucun' ? '<span class="tag f">' + esc(cap(r.feculent)) + '</span>' : '') + (r.saison ? '<span class="tag">' + esc(cap(r.saison)) + '</span>' : '') + (r.occasion ? '<span class="tag">' + esc(cap(r.occasion)) + '</span>' : '') + (r.temps ? '<span class="tag">' + esc(r.temps) + '</span>' : '') + (m.length ? '<span class="tag x">contient un interdit : ' + m.map(nomInterdit).join(', ') + '</span>' : '') + '</div>' +
      '<div class="recette"><div class="ing"><h3 style="font-size:16px;margin-bottom:8px">Ingrédients</h3><ul>' + r.ingredients.map(i => '<li><span>' + esc(cap(i.nom)) + '</span><b>' + esc(libQ(i, 1)) + '</b></li>').join('') + '</ul></div><div class="prep"><h3 style="font-size:16px;margin-bottom:8px">Préparation</h3><ol>' + r.etapes.map(e => '<li>' + esc(e) + '</li>').join('') + '</ol>' + (r.note ? '<div class="note">' + esc(r.note) + '</div>' : '') + '</div></div>' +
      '<p class="discret" style="margin:0">Recette inventée par l\'IA : relisez les quantités et les cuissons avant de l\'ajouter.</p></section>';
  }
  return h;
}

/* ---------- interactions ---------- */
function aller(nom, extra) { Object.assign(vue, { nom }, extra || {}); const hash = nom === 'fiche' ? 'fiche/' + vue.recette : nom; if (location.hash.slice(1) !== hash) history.pushState(null, '', '#' + hash); rendre(); window.scrollTo(0, 0); }
function lier() {
  const m = $('#vue');
  m.querySelectorAll('[data-vue-lien]').forEach(a => a.onclick = e => { e.preventDefault(); aller(a.dataset.vueLien); });
  m.querySelectorAll('[data-ouvre]').forEach(a => a.onclick = e => { e.preventDefault(); aller('fiche', { recette: a.dataset.ouvre, parts: null }); });
  m.querySelectorAll('[data-act]').forEach(el => {
    const act = el.dataset.act;
    const ev = el.type === 'checkbox' ? 'onchange' : 'onclick';
    el[ev] = e => {
      const cle = vue.semaine; const s = semaine(cle);
      switch (act) {
        case 'sem-prec': vue.semaine = decaler(cle, -1); rendre(); break;
        case 'sem-suiv': vue.semaine = decaler(cle, 1); rendre(); break;
        case 'proposer': proposer(cle, true); rendre(); break;
        case 'reproposer': if (s.statut !== 'validee' || confirm('Les menus validés seront remplacés. Continuer ?')) { proposer(cle, false); rendre(); toast('Les jours choisis à la main sont gardés'); } break;
        case 'changer': changer(cle, el.dataset.jour); break;
        case 'choisir': ouvrirChoix(el.dataset.jour); break;
        case 'dessert': { const p = s.repas.dim; if (!p) break; if (p.dessert) delete p.dessert; else { const d = dessertDuDimanche(cle); if (d) p.dessert = d; else toast('Aucun dessert de saison qui n\'ait pas été mangé ces dernières semaines'); } sauver(); rendre(); break; }
        case 'vacances': s.vacances = el.checked; sauver(); rendre(); break;
        case 'valider': s.statut = 'validee'; sauver(); toast('Menus validés'); aller('courses'); break;
        case 'aller-courses': aller('courses'); break;
        case 'aller-semaine': aller('semaine'); break;
        case 'ouvrir-semaine': vue.semaine = el.dataset.s; aller('semaine'); break;
        case 'retour': history.length > 1 ? history.back() : aller('recettes'); break;
        case 'parts': vue.parts = Number(el.dataset.n); rendre(); break;
        case 'editer': aller('edition'); break;
        case 'nouvelle': aller('edition', { recette: null, brouillon: null }); break;
        case 'ia': aller('ia', { iaTexte: el.dataset.idee || '', iaIdee: el.dataset.idee || null, iaResultat: null }); break;
        case 'imprimer': window.print(); break;
        case 'filtre': vue.filtre = el.dataset.f; rendre(); break;
        case 'interdit': S.reglages.interdits[el.dataset.i] = el.checked; sauver(); rendre(); break;
        case 'coche': s.courses.coches[el.dataset.c] = el.checked; sauver(); el.closest('.it').classList.toggle('coche', el.checked); break;
        case 'coche-ajout': s.courses.ajouts[+el.dataset.k].coche = el.checked; sauver(); el.closest('.it').classList.toggle('coche', el.checked); break;
        case 'retirer-ajout': e.preventDefault(); s.courses.ajouts.splice(+el.dataset.k, 1); sauver(); rendre(); break;
        case 'ajout-rapide': s.courses.ajouts.push({ nom: el.dataset.nom, rayon: rayonDe(el.dataset.nom), coche: false }); sauver(); rendre(); break;
        case 'retirer-membre': if (confirm('Retirer ' + el.dataset.m + ' ?')) EN_LIGNE.retirerMembre(el.dataset.m).then(rendre); break;
        case 'partager': navigator.share({ title: 'Liste de courses', text: texteListe(cle) }).catch(() => {}); break;
        case 'notes': envoyerNotes(texteListe(cle)); break;
        case 'cle-ia': { const v = $('#cle-ia').value.trim(); setCleIA(v); localStorage.removeItem('atable-modele'); toast(v ? 'Clé enregistrée sur cet ordinateur' : 'Clé effacée'); rendre(); break; }
        case 'tester-ia': testerIA(); break;
        case 'raccourci': { const v = $('#nom-raccourci').value.trim() || 'Courses vers Notes'; S.reglages.raccourci = v; sauver(); toast('Enregistré'); break; }
        case 'ia-proposer': demanderIA(); break;
        case 'ia-ajouter': ajouterIA(false); break;
        case 'ia-modifier': ajouterIA(true); break;
        case 'copier': { const t = texteListe(cle); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Liste copiée'), () => { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); toast('Liste copiée'); }); break; }
        case 'fichier': choisirFichier(); break;
        case 'exporter': { const b = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'a-table-' + iso(new Date()) + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); break; }
        case 'importer': $('#fichier-import').click(); break;
        case 'supprimer': if (confirm('Supprimer définitivement « ' + rec(vue.recette).nom + ' » ?')) { S.recettes = S.recettes.filter(r => r.id !== vue.recette); sauver(); aller('recettes', { recette: null }); } break;
        case 'reinit': if (confirm('Tout effacer et repartir des recettes de départ ? Cette action est définitive (sauf si vous avez une sauvegarde).')) { S = etatNeuf(); sauver(); aller('semaine'); } break;
      }
    };
  });
  const r = $('#recherche'); if (r) { r.oninput = () => { vue.recherche = r.value; const pos = r.selectionStart; rendre(); const n = $('#recherche'); n.focus(); n.setSelectionRange(pos, pos); }; }
  const fm = $('#form-membre'); if (fm) fm.onsubmit = e => { e.preventDefault(); const v = $('#nouveau-membre').value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[a-z]+$/.test(v)) { toast('Adresse e-mail invalide'); return; } EN_LIGNE.ajouterMembre(v).then(() => { toast('Membre ajouté'); rendre(); }); };
  const d = $('#delai'); if (d) d.onchange = () => { S.reglages.delaiSemaines = Math.max(0, Math.min(12, parseInt(d.value, 10) || 0)); sauver(); toast('Enregistré'); };
  const fi = $('#fichier-import'); if (fi) fi.onchange = () => {
    const f = fi.files[0]; if (!f) return; const lec = new FileReader();
    lec.onload = () => { try { const x = JSON.parse(lec.result); if (!x.recettes || !x.reglages) throw 0; if (confirm('Remplacer toutes les données actuelles par cette sauvegarde ?')) { S = x; sauver(); toast('Sauvegarde importée'); aller('semaine'); } } catch (e) { toast('Ce fichier n\'est pas une sauvegarde À table !'); } };
    lec.readAsText(f);
  };
  const fa = $('#form-ajout'); if (fa) fa.onsubmit = e => { e.preventDefault(); const nom = $('#ajout-nom').value.trim(); if (!nom) return; const s = semaine(vue.semaine); s.courses.ajouts.push({ nom, rayon: $('#ajout-rayon').value || rayonDe(nom), coche: false }); sauver(); rendre(); $('#ajout-nom').focus(); };
  const fr = $('#form-recette'); if (fr) fr.onsubmit = e => {
    e.preventDefault(); const f = new FormData(fr); const nom = String(f.get('nom')).trim(); if (!nom) return;
    const existante = vue.recette ? rec(vue.recette) : null;
    const partsTxt = String(f.get('parts')).trim(); const partsN = /^\d+$/.test(partsTxt) ? parseInt(partsTxt, 10) : partsTxt;
    const r = existante || { id: (() => { let b = slug(nom), id = b, k = 2; while (rec(id)) id = b + '-' + k++; return id; })(), source: 'appli' };
    Object.assign(r, { nom, categorie: f.get('categorie'), parts: partsN, proteine_principale: String(f.get('proteine')).trim() || null, feculent: String(f.get('feculent')).trim() || null,
      saison: f.get('saison') || undefined, occasion: f.get('occasion') || undefined, temps: String(f.get('temps')).trim() || undefined, note: String(f.get('note')).trim() || undefined,
      ingredients: String(f.get('ingredients')).split('\n').map(x => x.trim()).filter(Boolean).map(lireIngredient),
      etapes: String(f.get('etapes')).split('\n').map(x => x.trim()).filter(Boolean) });
    ['saison', 'occasion', 'temps', 'note'].forEach(k => { if (r[k] === undefined) delete r[k]; });
    if (!existante) S.recettes.push(r);
    vue.brouillon = null;
    sauver(); toast('Recette enregistrée'); history.replaceState(null, '', '#fiche/' + r.id); vue.nom = 'fiche'; vue.recette = r.id; vue.parts = null; rendre();
  };
}
function lireHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('fiche/')) { vue.nom = 'fiche'; vue.recette = h.slice(6); vue.parts = null; }
  else if (['semaine', 'recettes', 'courses', 'historique', 'reglages'].includes(h)) vue.nom = h;
  else if (h === 'edition' && vue.nom !== 'edition') vue.nom = 'recettes';
  rendre();
}
window.addEventListener('popstate', lireHash);
document.querySelectorAll('.nav a').forEach(a => a.onclick = e => { e.preventDefault(); aller(a.dataset.vue); });

// démarrage
if (EN_LIGNE) {
  window.__atableEtatNeuf = etatNeuf;
  window.__atableDemarrer = s0 => { S = s0; lireHash(); };
  window.__atableMaj = s1 => { S = s1; const a = document.activeElement; if ($('#modale').hidden && !(a && /INPUT|TEXTAREA|SELECT/.test(a.tagName))) rendre(); else afficherEtat(); };
} else (async () => { const p = await idbGet('poignee'); if (p) { poignee = p; } lireHash(); })();
window.__atable = { get S() { return S; }, consigneIA, proposer, liste, controles, texteListe, lireIngredient, rayonDe, candidats };
})();
