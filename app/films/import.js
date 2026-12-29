// Lecture des historiques (Netflix CSV, fichier JSON ou CSV générique).
// Sans dépendance au navigateur : testable avec Node.

// CSV avec guillemets, virgules ou points-virgules
export function lireCSV(texte) {
  texte = String(texte || "").replace(/^\uFEFF/, "");
  const premiere = texte.split(/\r?\n/, 1)[0] || "";
  const sep = (premiere.split(";").length > premiere.split(",").length) ? ";" : ",";
  const lignes = []; let ligne = []; let champ = ""; let dq = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (dq) {
      if (c === '"') { if (texte[i + 1] === '"') { champ += '"'; i++; } else dq = false; }
      else champ += c;
    } else if (c === '"') dq = true;
    else if (c === sep) { ligne.push(champ); champ = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texte[i + 1] === "\n") i++;
      ligne.push(champ); champ = "";
      if (ligne.some((x) => x.trim() !== "")) lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  ligne.push(champ); if (ligne.some((x) => x.trim() !== "")) lignes.push(ligne);
  if (!lignes.length) return [];
  const tete = lignes[0].map((h) => h.trim());
  return lignes.slice(1).map((l) => Object.fromEntries(tete.map((h, i) => [h, (l[i] ?? "").trim()])));
}

// Date d'un historique : ISO, jj/mm/aaaa, m/j/aa…
export function lireDate(s) {
  s = String(s || "").trim(); if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) {
    let a = +m[1], b = +m[2], an = +m[3]; if (an < 100) an += 2000;
    let j = a, mo = b; // jour d'abord par défaut (format français)
    if (b > 12 && a <= 12) { j = b; mo = a; }
    if (mo < 1 || mo > 12 || j < 1 || j > 31) return null;
    return `${an}-${String(mo).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
  }
  return null;
}

const MOT_SAISON = /\b(saison|season|staffel|temporada|partie|part|volume|vol\.?|livre|book|chapitre|chapter|[ée]pisode|episode|collection)\s*\d+/i;
const MOT_SERIE = /(s[ée]rie limit[ée]e|limited series|mini-?s[ée]rie|miniseries)/i;

// « Lupin : Partie 2 : Chapitre 6 » -> { serie: "Lupin", saison: 2 }
export function lireTitreNetflix(titre) {
  titre = String(titre || "").trim();
  const parts = titre.split(/\s*:\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const reste = parts.slice(1);
    const estSerie = reste.some((p) => MOT_SAISON.test(p) || MOT_SERIE.test(p)) || parts.length >= 3;
    if (estSerie) {
      let saison = null;
      for (const p of reste) { const m = p.match(/\b(saison|season|staffel|temporada|partie|part|volume|livre|book)\s*(\d+)/i); if (m) { saison = +m[2]; break; } }
      if (saison == null && reste.some((p) => MOT_SERIE.test(p))) saison = 1;
      return { type: "tv", titre: parts[0], saison };
    }
  }
  return { type: "movie", titre, saison: null };
}

// Regroupe les lignes d'un historique Netflix.
// Formats : NetflixViewingHistory.csv (Title, Date) ou ViewingActivity.csv (Profile Name, Start Time, Duration, Title…)
export function analyserNetflix(lignes, profilParDefaut = "Netflix") {
  const groupes = new Map();
  const cle = (o, ...noms) => { for (const n of noms) { const k = Object.keys(o).find((x) => x.toLowerCase() === n.toLowerCase()); if (k) return o[k]; } return ""; };
  for (const l of lignes) {
    const titre = cle(l, "Title", "Titre");
    if (!titre) continue;
    const supp = cle(l, "Supplemental Video Type");
    if (supp) continue; // bandes-annonces, bonus
    const duree = cle(l, "Duration");
    if (duree) { const m = duree.match(/^(\d+):(\d+)/); if (m && +m[1] === 0 && +m[2] < 3) continue; }
    const profil = cle(l, "Profile Name", "Profil") || profilParDefaut;
    const date = lireDate(cle(l, "Start Time", "Date"));
    const t = lireTitreNetflix(titre);
    const k = `${t.type}|${t.titre.toLowerCase()}`;
    let g = groupes.get(k);
    if (!g) { g = { type: t.type, titre: t.titre, saison: null, date: null, profils: new Set(), vues: 0 }; groupes.set(k, g); }
    g.vues++;
    g.profils.add(profil);
    if (t.saison != null && (g.saison == null || t.saison > g.saison)) g.saison = t.saison;
    if (date && (!g.date || date > g.date)) g.date = date;
  }
  return [...groupes.values()].map((g) => ({ ...g, profils: [...g.profils] })).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

// Fichier générique (JSON ou CSV) : titre, type (film/série), annee, date, saison, personnes/profil
export function analyserGenerique(contenu, nomFichier = "") {
  let lignes;
  if (/\.json$/i.test(nomFichier) || /^\s*[\[{]/.test(contenu)) {
    const j = JSON.parse(contenu);
    lignes = Array.isArray(j) ? j : (j.titres || j.items || []);
  } else lignes = lireCSV(contenu);
  const pick = (o, ...n) => { for (const x of n) { const k = Object.keys(o).find((y) => y.toLowerCase() === x); if (k && o[k] !== "" && o[k] != null) return o[k]; } return null; };
  return lignes.map((o) => {
    const ty = String(pick(o, "type") || "").toLowerCase();
    const type = /s[ée]rie|tv|show/.test(ty) ? "tv" : /film|movie/.test(ty) ? "movie" : null;
    const annee = parseInt(pick(o, "annee", "année", "year"), 10) || null;
    const saison = parseInt(pick(o, "saison", "season"), 10) || null;
    const profil = pick(o, "profil", "profile", "plateforme") || "Fichier";
    return { type, titre: String(pick(o, "titre", "title") || "").trim(), annee, saison, date: lireDate(pick(o, "date", "vu le", "vule")), profils: [String(profil)], vues: 1 };
  }).filter((x) => x.titre);
}

// Comparaison de titres (sans accents, ponctuation ni article)
export function normTitre(s) {
  return String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " et ").replace(/[^a-z0-9]+/g, " ").replace(/^(le|la|les|l|un|une|the|a|an) /, "").trim();
}
