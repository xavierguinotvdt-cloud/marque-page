// Biographie et bibliographie des auteurs, lues sur Wikipédia en français.
// Rien n'est écrit dans Firestore : le résultat est gardé 30 jours sur l'appareil.
const API = "https://fr.wikipedia.org/w/api.php?format=json&formatversion=2&origin=*&";
const LETTRES = { "œ": "oe", "æ": "ae", "ð": "d", "ø": "o", "ł": "l", "ß": "ss", "þ": "th", "đ": "d" };
const norm = (s) => String(s ?? "").toLowerCase().replace(/[œæðøłßþđ]/g, (c) => LETTRES[c]).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const METIER = /\b(ecri\w*|roman\w*|auteure?s?|autrice\w*|poete\w*|poetesse|dramaturge\w*|journaliste\w*|essayiste\w*|philosophe\w*|nouvelliste\w*|scenariste\w*|dessinat\w*|caricaturiste\w*|chroniqueu\w*|photographe\w*|historien\w*|sociologue\w*|linguiste\w*|psych\w*|pedagogue\w*|litterat\w*|litteraire\w*|humoriste\w*|parolier\w*|musicologue\w*|biographe\w*|comedien\w*|economiste\w*)\b/;

async function lire(params) {
  let err;
  for (let essai = 0; essai < 4; essai++) {
    const r = await fetch(API + new URLSearchParams(params));
    if (r.ok) return r.json();
    err = r.status; if (r.status !== 429 && r.status < 500) break;
    await new Promise((f) => setTimeout(f, 1500 * (essai + 1)));
  }
  throw new Error("Wikipédia ne répond pas (" + err + ")");
}

// ---------- trouver la bonne page ----------
const PROPS = { prop: "extracts|pageimages|pageprops|description|info", exintro: 1, explaintext: 1, piprop: "thumbnail", pithumbsize: 330, ppprop: "disambiguation", inprop: "url", redirects: 1 };
const memeNom = (titre, a) => { const t = " " + norm(String(titre).replace(/\(.*?\)/g, "")) + " ", n = norm(a.nom), p = norm(a.prenom).split(" ").filter((x) => x.length > 1); return n && t.includes(" " + n + " ") && (!p.length || p.every((x) => t.includes(" " + x + " "))); };
const plausible = (p) => p && !p.missing && !p.invalid && !(p.pageprops && "disambiguation" in p.pageprops);
const estAuteur = (p) => METIER.test(norm((p.description || "") + " " + String(p.extract || "").slice(0, 700)));
const estPersonne = (p) => !/\b(film|serie televisee|album|roman|chanson|groupe|commune|homonymie|page d aide)\b/.test(norm(p.description || "").split(" ").slice(0, 2).join(" ")) && /\b(nee?|mort|morte|pseudonyme|nom de plume|ecrivain\w*|romanci\w*|auteure?|journaliste|dessinateur|\d{4})\b/.test(norm(String(p.extract || "").slice(0, 700)));

async function candidats(a) {
  const nom = [a.prenom, a.nom].filter(Boolean).join(" ").replace(/([dDlL]')\s+/g, "$1").replace(/\b([A-Z])\.\s*([A-Z])\./g, "$1. $2.");
  const vus = new Map(), aj = (p) => { if (plausible(p) && estPersonne(p) && (estAuteur(p) || a.prenom) && !vus.has(p.title)) vus.set(p.title, p); };
  const d = ((await lire({ action: "query", titles: nom, ...PROPS })).query?.pages || [])[0];
  // redirection vers une page d'un autre nom : un pseudonyme (Fred Vargas, Mark Twain) est cité dans l'introduction
  if (d && (memeNom(d.title, a) || norm(String(d.extract || "").slice(0, 900)).includes(norm(nom)))) aj(d);
  // nom d'artiste d'un seul mot (Luz) : la page s'appelle souvent « Luz (dessinateur) »
  if (!vus.size && !a.prenom && !/\s/.test(a.nom.trim())) for (const m of ["dessinateur", "auteur"]) aj(((await lire({ action: "query", titles: `${a.nom} (${m})`, ...PROPS })).query?.pages || [])[0]);
  if (!vus.size || ![...vus.values()].some(estAuteur)) {
    const r = ((await lire({ action: "query", generator: "search", gsrsearch: `intitle:"${a.nom.replace(/"/g, "")}" ${a.prenom || ""} écrivain`, gsrlimit: 6, exlimit: "max", ...PROPS })).query?.pages || []).sort((x, y) => (x.index || 0) - (y.index || 0));
    r.filter((p) => memeNom(p.title, a)).forEach(aj);
  }
  return [...vus.values()].slice(0, 3);
}

// ---------- lire la bibliographie ----------
const RUBRIQUE = /^(oeuvres?|oeuvre |publications?|princip(ales?|aux) (oeuvres|publications|ouvrages|ecrits|romans|livres)|parutions?|ouvrages?|romans?|bibliographie|ecrits|livres?|production|liste (des |de ses |de |d )?(oeuvres|romans|publications|ouvrages|livres|ecrits|pieces)|textes|nouvelles|recueils?|essais?|poesie|theatre|serie |series|bandes? dessinees?|albums?|litterature|oeuvre$|travaux|autres (romans|ouvrages|publications|oeuvres))/;
const EXCLUS = /(adaptation|cinema|film|televis|telefilm|audio|discograph|distinction|\bprix\b|recompens|detail des edition|editions?\b|traduction|traducteur|voir aussi|reference|\bnotes?\b|liens?\b|a propos|\bsur (l|le|la|les|son|sa|lui|elle|cet|ses|s|[a-z]+ [a-z]+$)\b|\bsur l |etudes?\b|critique|hommage|posterite|analyse|presentation|personnage|\bstyle\b|\bthemes?\b|thematique|reception|radio|exposition|prefac|postfac|articles?\b|entretien|interview|documentaire|iconograph|scenari|filmograph|musique|musical|chanson|emission|influence|connexe|collaboration|correspondance|lettres|jeux? video|contribution|direction|biograph(ie|ies) d|ouvrages? collectif|participation|annexe|sources?\b|citation|manuscrit|partition|revues?\b|presse\b|mise en scene|inacheve|resume|synopsis|chronologie|contexte|genese|univers|sitograph|sommaire|ouvrages? consacre|pour approfondir|non traduit|inspire|annotes? par|comedien|acteur|actrice|realisat|metteur|oeuvres completes|bibliophil)/;
const ANNEE = { exec(t) { // année de parution, sans confondre avec un numéro de collection (« Série noire no 1968 »)
  const re = /(?:^|[^\d-])(1[5-9]\d\d|20\d\d)(?![\d-]*\d|\s*(?:p\b|pages))/g; let m;
  while ((m = re.exec(t))) { if (Number(m[1]) <= new Date().getFullYear() + 1 && !/(?:\bn\s*[o°º]?|\bnos?|num[ée]ro|#|\bp\.)\s*$/i.test(t.slice(0, m.index + m[0].length - 4))) return m; re.lastIndex = m.index + m[0].length; }
  return null;
} };
const GENERIQUE = /^(ses |principa\w+ )?(oeuvres?|publications?|bibliographie|ouvrages?|livres?|liste\b.*|ecrits|oeuvre litteraire|publications litteraires)( principales| litteraires?| publiees)?$/;
const EN_FRANCAIS = /(?:publi\p{L}*|paru\p{L}*|traduit\p{L}*|[ée]dit\p{L}*|réédit\p{L}*|titre)\s+(?:\S+\s+){0,3}?(?:en\s+)?français(?!\p{L})|titre français/iu;
const propre = (t) => String(t || "").replace(/\[[^\]]{0,12}\]/g, "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").replace(/\s*\((?:en|de|es|it|da|sv|no|is|nl|pt|ja|ru|af)\)/g, "").replace(/^[\s«"“.,:;–—-]+|[\s»"”,:;–—-]+$/g, "").trim();
const titre = (t) => norm(propre(t)).replace(/^(l|les|ses|son) (?=(oeuvre|ouvrage|livre|roman|piece|publication))/, "");
const niveau = (e) => /^H[2-6]$/.test(e.tagName) ? Number(e.tagName[1]) : 0;

function lireLigne(li, auteur) {
  const l = lireTexte(li, auteur); if (!l || l.fr) return l;
  // titre français donné dans une sous-ligne : « Publié en français sous le titre… »
  for (const x of li.querySelectorAll("li,dd")) { const f = EN_FRANCAIS.test(x.textContent) && lireTexte(x, auteur); if (f && f.fr) return { ...l, titre: f.titre, fr: true }; }
  return l;
}
function lireTexte(li, auteur) {
  const c = li.cloneNode(true); c.querySelectorAll("ul,ol,dl,table,.reference,sup").forEach((x) => x.remove());
  // position de chaque titre en italique dans le texte de la ligne
  let txt = ""; const it = [];
  (function va(n) { for (const x of n.childNodes) { if (x.nodeType === 3) txt += x.data; else if (x.nodeType === 1) { if (x.tagName === "BR") txt += " "; else if (x.tagName === "I" || x.tagName === "CITE") { const d = txt.length; txt += x.textContent; it.push({ d, f: txt.length, t: propre(x.textContent) }); } else va(x); } } })(c);
  const net = txt.replace(/\u00a0/g, " ").trim(); if (!net) return null;
  const tit = it.filter((x) => x.t.length > 1 && !/^(op\. cit|ibid|in|et al|dir|trad|coll)/i.test(x.t));
  let choix = tit[0];
  const fr = EN_FRANCAIS.exec(txt);
  if (fr) { const s = tit.find((x) => x.d >= fr.index); if (s) choix = s; }
  // « Titre original (2009) Titre français, traduit par… »
  const tr = !fr && tit.slice(1).find((x) => /^[\s,(]*(?:\p{L}+ )?(?:traduit|trad\.|traduction)/iu.test(txt.slice(x.f, x.f + 40))); if (tr) choix = tr;
  const an = (t) => { const m = ANNEE.exec(t); return m ? Number(m[1]) : null; };
  if (choix) {
    const avant = propre(txt.slice(0, tit[0].d));
    // « Prénom Nom, Titre » : un livre écrit par quelqu'un d'autre
    if (/[a-zà-ÿ]{3}/i.test(avant) && !fr && !new RegExp("\\b" + norm(auteur.nom) + "\\b").test(norm(avant)) && /[A-ZÉÈ][\wà-ÿ'’-]+\s+(?:[A-Z]\.\s*)?[A-ZÉÈ][\wà-ÿ'’-]+/.test(avant)) return null;
    let titre = choix.t.replace(/\s*\((roman|nouvelle|recueil|livre|bande dessinée|.*?[A-ZÀ-Ý][a-zà-ÿ]+)\)$/, "");
    const reste = txt.slice(0, choix.d) + " " + txt.slice(choix.f);
    return { titre, it: true, fr: !!tr || (!!fr && choix.d >= fr.index), an: an(tit[0] === choix ? txt.slice(choix.f) : txt.slice(tit[0].f)) || an(reste) };
  }
  if (/^(à partir de|depuis|entre|paris|londres|london|new york|bruxelles|lyon|genève|éditions?|éd\.|gallimard|albin michel|flammarion|grasset|le seuil|rééd|réimpr|traduit|traduction|isbn|prix|préf|postf|ill\.|illustr|ouvrage|clo |nouvelle édition|coll)/i.test(net)) return null;
  const m = /^(?:(\d{4})\s*[:–-]\s*)?[«"“]?\s*([^«»"“”(]{2,90}?)\s*[»"”]?\s*(?:[,(:–-].*?)?$/.exec(net); const a = an(net);
  if (m && a && propre(m[2]).length > 1 && !/^\d+$/.test(propre(m[2]))) return { titre: propre(m[2].split(/, /)[0]), an: a };
  return null;
}

// tableau « Année | Titre original | Titre français… »
function lireRang(tr, auteur) {
  const tete = [...tr.closest("table").querySelectorAll("tr")].find((x) => x.querySelectorAll("th").length > 1), cel = [...tr.children];
  if (!tete || tete === tr) return tete ? null : lireLigne(tr, auteur);
  const noms = [...tete.children].map((x) => norm(x.textContent)), col = (re) => { const i = noms.findIndex((n) => re.test(n)); return i < 0 || cel.length < noms.length - 1 ? null : cel[i - (noms.length - cel.length)] || null; };
  const vaut = (c) => { if (!c) return ""; const i = c.querySelector("i"); const t = propre((i || c).textContent); return /^(-|–|non traduit|inédit|aucun)?$/i.test(t) || /^(non traduit|inédit)/i.test(t) ? "" : t; };
  const titre = vaut(col(/titre.*franc|francais|traduction franc/)) || vaut(col(/^titre|^roman|^ouvrage|^livre/)); if (!titre) return cel.length < noms.length - 1 ? null : lireLigne(tr, auteur);
  const a = ANNEE.exec((col(/^(annee|date|parution|publication|1re publication|creation)/) || tr).textContent) || ANNEE.exec(tr.textContent);
  return { titre, it: true, an: a ? Number(a[1]) : null };
}

function extraire(html, auteur, toutePage) {
  const dom = new DOMParser().parseFromString(html, "text/html"), racine = [...dom.querySelectorAll(".mw-parser-output")].find((x) => x.querySelector("h2")) || dom.body;
  racine.querySelectorAll("style,script,.mw-editsection,.reference,.navbox,.bandeau-portail,.infobox,.infobox_v2,.infobox_v3,.toc,#toc,.thumb,figure,.references,.reference-text").forEach((x) => x.remove());
  const rub = [...racine.querySelectorAll("h2,h3")].map((h) => titre(h.textContent));
  const propresOeuvres = rub.some((t) => RUBRIQUE.test(t) && /^(oeuvres?|publications?|princip\w+|romans?|livres?|ecrits|liste|parutions?)\b/.test(t) && !EXCLUS.test(t));
  const groupes = [], vus = new Set(); let pile = [], suite = null, sous = ""; const series = [];
  const vraieListe = [...racine.querySelectorAll("h2")].map((h) => titre(h.textContent)).some((t) => /^(liste|publications?|oeuvres|ouvrages|romans|princip\w+)\b/.test(t) && !EXCLUS.test(t));
  const ouvert = () => {
    if (toutePage) return !pile.some((x) => EXCLUS.test(x.n));
    const d = pile.findIndex((x) => RUBRIQUE.test(x.n) && (x.v === 2 || /^(oeuvres?|publications?|bibliographie|romans?|ouvrages?|livres?)\b/.test(x.n))); if (d < 0) return false;
    if (pile.slice(0, d).some((x) => /voir aussi|note|annexe|hommage|adaptation|posterite|reference|critique|distinction|\bprix\b/.test(x.n))) return false;
    if (vraieListe && /^oeuvre( litteraire)?$/.test(pile[d].n)) return false;
    if (/^bibliographie/.test(pile[d].n) && propresOeuvres) return false;
    if (/\bsur\b|^(etudes?|articles?)|consacre|inspire|annotes? par|adaptation|critiques? de/.test(pile[d].n)) return false;
    return !pile.slice(d + 1).some((x) => EXCLUS.test(x.n));
  };
  const nomGroupe = () => { const p = pile.filter((x) => x.v > 2); const d = p[p.length - 1]; return sous || (d ? d.t : "") || (pile[0] && !GENERIQUE.test(pile[0].n) ? pile[0].t : "") || "Ses livres"; };
  const ajouter = (l) => {
    if (!l || !l.titre || l.titre.length > 160 || /^(tomes?|volumes?|vol\.?|t\.) ?[\divx]+$/i.test(l.titre) || !/\p{L}{2}|^\d{2,4}$|^\p{L}$/u.test(l.titre) || /[[\]]/.test(l.titre) || (!l.it && sous && vus.has(norm(sous)))) return;
    const k = norm(l.titre); if (!k || vus.has(k)) return; vus.add(k);
    const n = nomGroupe(); let g = groupes[groupes.length - 1]; const parent = pile.filter((x) => x.v > 2).slice(-2)[0];
    const cle = pile.map((x) => x.n).join("/") + "|" + sous;
    if (!g || g.cle !== cle) { g = { cle, nom: n, parent: parent && parent.t !== n ? parent.t : "", livres: [] }; groupes.push(g); }
    g.livres.push(l.an ? { t: l.titre, a: l.an } : { t: l.titre });
  };
  for (const e of racine.querySelectorAll("h2,h3,h4,h5,h6,li,tr,dt,p,.hatnote,.bandeau-section,.bandeau-article")) {
    const v = niveau(e);
    if (v) { const t = propre(e.textContent); pile = pile.filter((x) => x.v < v); pile.push({ v, t, n: titre(t) }); sous = ""; continue; }
    if (/hatnote|bandeau/.test(e.className)) {
      if (toutePage || !pile.some((x) => RUBRIQUE.test(x.n))) continue;
      const a = [...e.querySelectorAll("a[title]")].map((x) => x.getAttribute("title")).find((t) => /^(bibliographie|oeuvres?|liste des (oeuvres|publications|romans|livres|ecrits))\b/.test(norm(t)));
      if (a && !suite) suite = a;
      const d = pile[pile.length - 1], s = [...e.querySelectorAll("a[title]")].map((x) => x.getAttribute("title")).find((t) => d.v > 2 && norm(t).length > 4 && (d.n.includes(norm(t.replace(/\(.*?\)/g, ""))) || norm(t).includes(d.n)));
      if (s && !EXCLUS.test(d.n)) series.push({ page: s, nom: d.t }); continue;
    }
    if (!ouvert()) continue;
    if (e.tagName === "DT" || e.tagName === "P") { const t = propre(e.textContent); const gras = e.tagName === "DT" || (e.querySelector("b") && propre(e.querySelector("b").textContent).length >= t.length - 2); if (gras && t && t.length < 80) sous = t; else if (e.tagName === "P" && e.querySelector("i") && /^(vol|tome|t|n|no|\d+)[ .°]*\d*\b/i.test(t) && t.length < 600) ajouter(lireLigne(e, auteur)); continue; }
    if (sous && EXCLUS.test(norm(sous))) continue;
    if (e.tagName === "TR") { if (!e.querySelector("td") || (e.querySelector("li") && !e.closest("table").querySelector("th"))) continue; ajouter(lireRang(e, auteur)); continue; }
    if (e.closest("table") && [...e.closest("table").querySelectorAll("tr")].some((x) => x.querySelectorAll("th").length > 1)) continue;
    if (e.closest("[data-pris]")) continue;
    const l = lireLigne(e, auteur), enfants = [...e.querySelectorAll(":scope li")].map((x) => lireLigne(x, auteur)).filter(Boolean);
    if (enfants.filter((x) => x.it).length >= 2 && (!l || !l.an)) continue; // « Série X » suivie de ses titres
    if (l && !l.an) l.an = (enfants.find((x) => x.an) || {}).an || null; // titre suivi de ses éditions
    ajouter(l); if (l) e.querySelectorAll("li").forEach((x) => x.setAttribute("data-pris", ""));
  }
  // quelques titres cités avant la première rubrique ne sont que des exemples
  if (groupes.length > 1 && groupes[0].nom === "Ses livres" && groupes[0].livres.length < 5 && groupes.reduce((n, g) => n + g.livres.length, 0) > 15) groupes.shift();
  // deux rubriques de même nom (romans et bandes dessinées d'une même série) : on précise laquelle
  const parNom = new Map(); groupes.forEach((g) => parNom.set(norm(g.nom), (parNom.get(norm(g.nom)) || 0) + 1));
  groupes.forEach((g) => { if (parNom.get(norm(g.nom)) > 1 && g.parent) g.nom = `${g.nom} (${g.parent.charAt(0).toLowerCase() + g.parent.slice(1)})`; delete g.cle; delete g.parent; });
  groupes.forEach((g) => { if (g.nom.includes("«") && !g.nom.includes("»")) g.nom += " »"; });
  return { groupes, suite, series, texte: norm(racine.textContent) };
}
const page = async (titre) => (await lire({ action: "parse", page: titre, prop: "text", redirects: 1, disableeditsection: 1, disabletoc: 1 })).parse?.text || "";
const compte = (g) => g.reduce((n, x) => n + x.livres.length, 0);

// auteur : { nom, prenom } ; titres : ceux de ses livres que l'on possède, pour écarter les homonymes
export async function chercherAuteur(auteur, titres) {
  const cs = await candidats(auteur); if (!cs.length) return { absent: true };
  const cles = titres.flatMap((t) => [norm(t), norm(String(t).replace(/\(.*?\)/g, ""))]).filter((t) => t.length > 5);
  let choix = null;
  for (const p of cs) {
    const r = extraire(await page(p.title), auteur, false);
    if (r.suite) { try { const s = extraire(await page(r.suite), auteur, true); r.texte += " " + s.texte; if (compte(s.groupes) > compte(r.groupes)) r.groupes = s.groupes; } catch { /* on garde la liste courte */ } }
    // série qui a sa propre page (« Article détaillé ») et presque rien sur celle de l'auteur
    for (const x of r.series.filter((x) => (r.groupes.find((g) => g.nom.startsWith(x.nom)) || { livres: [] }).livres.length < 2 && !r.groupes.some((g) => g.livres.length > 1 && norm(g.nom).includes(norm(x.page)))).slice(0, 2)) {
      try {
        const s = extraire(await page(x.page), auteur, true), livres = s.groupes.flatMap((g) => g.livres).filter((l) => l.a).slice(0, 40); r.texte += " " + s.texte;
        if (livres.length > 1) r.groupes = [{ nom: x.nom, livres }, ...r.groupes.filter((g) => !g.nom.startsWith(x.nom))];
      } catch { /* on s'en passe */ }
    }
    const cite = cles.some((k) => r.texte.includes(k));
    if (!choix || (cite && !choix.cite)) choix = { p, r, cite };
    if (cite) break;
  }
  // un nom courant dont la page ne cite aucun de nos livres : c'est peut-être un homonyme
  const { p, r, cite } = choix;
  if (!cite && (!estAuteur(p) || !(auteur.prenom || /\s/.test(auteur.nom.trim()) || (norm(p.title) === norm(auteur.nom) && METIER.test(norm(p.description)))) || /\(/.test(p.title) || !/\b(ecri\w*|roman\w*|auteure?|autrice|poete|philosophe|dramaturge|essayiste|dessinateur\w*|dessinatrice\w*)\b/.test(norm(p.description || "") + " " + norm(String(p.extract).slice(0, 260))))) return { absent: true };
  let bio = String(p.extract || "").replace(/\s*\((?:prononc|API|en |\/)[^)]*\)/g, "").replace(/\s*\[[^\]]*[ˈəɪɛɔʃ][^\]]*\]/g, "").replace(/ \(France\)/g, "").replace(/\s+/g, " ").trim();
  if (bio.length > 650) { const c = bio.slice(0, 650), i = c.lastIndexOf(". "); bio = i > 250 ? c.slice(0, i + 1) : c.replace(/\s+\S*$/, "") + "…"; }
  const ne = /(?:^|[\s,(])née?\s.{0,60}?\b(\d{4})\b/.exec(p.extract || "");
  if (ne) r.groupes.forEach((g) => g.livres.forEach((l) => { if (l.a && l.a < Number(ne[1]) + 8) delete l.a; }));
  return { titre: p.title, url: p.fullurl || "https://fr.wikipedia.org/wiki/" + encodeURIComponent(p.title.replace(/ /g, "_")), desc: String(p.description || "").replace(/,? (sœur|frère|épouse|époux|fils|fille) de ?:.*$/, ""), bio, photo: p.thumbnail ? p.thumbnail.source : null, groupes: r.groupes };
}

const DUREE = 30 * 864e5, PREFIXE = "mp-aut2-";
export function auteurEnMemoire(cle) { try { const x = JSON.parse(localStorage.getItem(PREFIXE + cle)); return x && Date.now() - x.t < (x.v.absent ? DUREE / 4 : DUREE) ? x.v : null; } catch { return null; } }
export async function ficheAuteur(cle, auteur, titres) {
  const m = auteurEnMemoire(cle); if (m) return m;
  const v = await chercherAuteur(auteur, titres), poser = () => localStorage.setItem(PREFIXE + cle, JSON.stringify({ t: Date.now(), v }));
  try { poser(); } catch { try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIXE)).forEach((k) => localStorage.removeItem(k)); poser(); } catch { /* sans mémoire, on relira */ } }
  return v;
}

export const normer = norm;
// clé courte d'un titre ou d'un auteur dans suggestions.json
export function cleSuggestion(x) { let h = 0x811c9dc5; for (const c of norm(x)) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }
