// Le Marque-page — appli de la bibliothèque familiale.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, onSnapshot, query, where, writeBatch, collectionGroup, serverTimestamp, Timestamp, deleteField } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { FIREBASE_CONFIG, ADMIN_EMAIL, APP_URL, PLAN, AUTRES_LIEUX, RAPPEL_JOURS } from "./config.js";
import { ficheAuteur, auteurEnMemoire, normer, cleSuggestion } from "./auteurs.js";

const fb = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(fb);
const db = getFirestore(fb);

// ---------- état ----------
const S = {
  user: null, profil: null, livres: new Map(), membres: [], lectures: {}, envies: [],
  demandes: [], filtre: "Tous", q: "", porte: "B", etagere: 3, lieu: null, lieuxAjoutes: [], ongletMoi: "en_cours", vueMembre: null,
  scanMode: "verifier", scanRes: null, rangerQ: "", unsub: [], empruntes: [], tri: (() => { try { return localStorage.getItem("tri") || "auteur"; } catch { return "auteur"; } })()
};
const estFamille = () => S.profil && (S.profil.role === "admin" || S.profil.role === "famille");
const estAdmin = () => S.profil && S.profil.role === "admin";
const SIGNETS = [["#8e2a23", "Rouge"], ["#2f5d46", "Vert"], ["#2d4a7a", "Bleu"], ["#b07a1f", "Ocre"], ["#6b3b6e", "Prune"], ["#4a4f55", "Ardoise"]];
function couleurDe(m) { if (!m) return SIGNETS[0][0]; if (m.signet) return m.signet; let h = 0; for (const c of String(m.uid || m.nom || "")) h = (h * 31 + c.charCodeAt(0)) >>> 0; return SIGNETS[h % SIGNETS.length][0]; }
const maCouleur = () => couleurDe(S.membres.find((m) => m.uid === S.profil.uid) || S.profil);
const $app = document.getElementById("app");
const $nav = document.getElementById("nav");

// ---------- outils ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const nomCourt = (a) => { const s = String(a || ""); const i = s.indexOf(","); return i > 0 ? s.slice(0, i).trim() : s; };
const dateFr = (t) => { if (!t) return ""; const d = t.toDate ? t.toDate() : typeof t.seconds === "number" ? new Date(t.seconds * 1000) : new Date(t); if (isNaN(d)) return ""; return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }); };
const encre = (hex) => { if (!hex || hex.length < 7) return "#2b2420"; const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16); return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? "#2b2420" : "#f5efe2"; };
const fond = (l) => l.color || "#efe7d6";
// Un livre est rangé soit dans le meuble { porte, etagere }, soit ailleurs dans la maison { lieu }.
// Les proches voient seulement « Ailleurs dans la maison », sans le nom de la pièce.
const AILLEURS = "Ailleurs dans la maison";
const nomLieu = (p) => (estFamille() ? p.lieu : AILLEURS);
const placeCourte = (p) => p.lieu ? nomLieu(p) : `${p.porte}-${p.etagere}`;
const placeTitre = (p) => p.lieu ? nomLieu(p) : `Porte ${p.porte} · étagère ${p.etagere}`;
const memePlace = (a, b) => !!a && !!b && (a.lieu || b.lieu ? !!a.lieu && !!b.lieu && norm(a.lieu) === norm(b.lieu) : a.porte === b.porte && a.etagere === b.etagere);
// emplacement choisi à l'écran (plan, rangement, scan)
const cible = () => S.lieu ? { lieu: S.lieu } : { porte: S.porte, etagere: S.etagere };
const lienCible = (c = cible()) => c.lieu ? `l=${encodeURIComponent(c.lieu)}` : `p=${c.porte}&e=${c.etagere}`;
function choisirCible(p) {
  if (p.get("l") && estFamille()) S.lieu = nomPropre(p.get("l"));
  else if (p.get("p") && PLAN.portes[p.get("p")]) { S.lieu = null; S.porte = p.get("p"); S.etagere = Math.min(PLAN.portes[S.porte], Math.max(1, Number(p.get("e")) || 1)); }
}
// nom d'un lieu saisi : reprend l'écriture d'un lieu déjà connu, sinon met une majuscule
function nomPropre(v) { const t = String(v || "").trim().replace(/\s+/g, " ").slice(0, 40); if (!norm(t)) return ""; return lieuxMaison().find((x) => norm(x) === norm(t)) || t.charAt(0).toUpperCase() + t.slice(1); }
function lieuxMaison() {
  const m = new Map(); const aj = (x) => { if (x && norm(x) && !m.has(norm(x))) m.set(norm(x), x); };
  AUTRES_LIEUX.forEach(aj);
  [...new Set([...S.livres.values()].map((l) => l.place && l.place.lieu).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")).forEach(aj);
  S.lieuxAjoutes.forEach(aj);
  return [...m.values()];
}
// ranger un livre : s'il était noté « sorti » et qu'on lui donne une pièce comme place, il n'est plus sorti
const majPlace = (l, c) => ({ place: c, ...(c.lieu && l && l.sorti ? { sorti: deleteField() } : {}) });
const place = (l) => l.place ? placeCourte(l.place) : "À ranger";
// livre sorti de la bibliothèque sans être prêté (lu dans une chambre, posé au bureau…)
const LIEUX = ["Chambre", "Bureau", "Salon", "Cuisine", "Voiture", "Vacances"];
const sortiTexte = (l) => l.sorti ? `${l.sorti.lieu || "Sorti"}${l.sorti.nom ? " (" + l.sorti.nom + ")" : ""}` : "";
const placeLongue = (l) => l.place ? l.place.lieu ? nomLieu(l.place) : `${PLAN.piece} · Porte ${l.place.porte} · Étagère ${l.place.etagere}` : "Pas encore rangé";
function toast(msg) { const t = document.getElementById("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3200); }
function code(n = 20) { const a = "abcdefghjkmnpqrstuvwxyz23456789"; let s = ""; const r = crypto.getRandomValues(new Uint32Array(n)); for (const x of r) s += a[x % a.length]; return s; }
function emailValide(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
const ico = {
  cat: '<path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1 3 15.5-3.5 1z"/>',
  plan: '<rect x="3" y="3" width="18" height="18"/><path d="M9 3v18M15 3v18"/>',
  scan: '<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8 8v8M11 8v8M14 8v8M17 8v8"/>',
  pret: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  moi: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  retour: '<path d="M15 5l-7 7 7 7"/>',
  loupe: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'
};
const svg = (p, s = 22, c = "currentColor") => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

// ---------- navigation ----------
function route() { const h = location.hash.replace(/^#\/?/, ""); const [chemin, qs] = h.split("?"); const parts = chemin.split("/").filter(Boolean); return { v: parts[0] || "sommaire", id: parts[1], p: new URLSearchParams(qs || "") }; }
function aller(h) { if (location.hash === h) rendre(); else location.hash = h; }
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); S.tourne = true; rendre(); });

function nav(actif) {
  if (!S.profil) { $nav.hidden = true; return; }
  actif = { plan: "sommaire", scan: "sommaire", serie: "sommaire", cherche: "sommaire", auteurs: "catalogue", auteur: "catalogue" }[actif] || actif;
  const items = [["sommaire", "Sommaire"], ["catalogue", "Livres"], ["prets", estFamille() ? "Prêts" : "Emprunts"], ["moi", "Moi"]];
  $nav.style.gridTemplateColumns = `repeat(${items.length}, minmax(0,1fr))`;
  $nav.innerHTML = items.map(([v, l]) => `<a href="#/${v}" class="${v === actif ? "on" : ""}" ${v === actif ? 'aria-current="page"' : ""}>${l}</a>`).join("");
  $nav.hidden = false;
}

// ---------- authentification ----------
onAuthStateChanged(auth, async (u) => {
  S.unsub.forEach((f) => f()); S.unsub = []; S.user = u; S.profil = null; S.livres.clear();
  if (!u) { rendre(); return; }
  try {
    let snap = await getDoc(doc(db, "users", u.uid));
    if (!snap.exists() && u.email && u.email.toLowerCase() === ADMIN_EMAIL) {
      await setDoc(doc(db, "users", u.uid), { nom: "Xavier", email: u.email.toLowerCase(), role: "admin", creeLe: serverTimestamp() });
      snap = await getDoc(doc(db, "users", u.uid));
    }
    if (!snap.exists()) {
      const attente = sessionStorageGet("inscription");
      if (attente) { await finirInscription(u, attente); snap = await getDoc(doc(db, "users", u.uid)); }
    }
    if (!snap.exists()) { S.profil = null; $nav.hidden = true; $app.innerHTML = `<div class="contenu" style="padding-top:40px"><h1>Le Marque-page</h1><div class="erreur">Ce compte n'a pas été invité. Demandez une invitation à la famille.</div><button class="btn" id="dec">Se déconnecter</button></div>`; document.getElementById("dec").onclick = () => signOut(auth); return; }
    S.profil = { uid: u.uid, ...snap.data() };
    ecouter();
  } catch (e) { console.error(e); $app.innerHTML = `<div class="contenu" style="padding-top:40px"><div class="erreur">Connexion impossible à la base : ${esc(e.message)}</div></div>`; }
});
function sessionStorageGet(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch { return null; } }
function sessionStorageSet(k, v) { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* rien */ } }

function ecouter() {
  S.unsub.push(onSnapshot(collection(db, "books"), (qs) => { S.versionLivres = (S.versionLivres || 0) + 1; S.livres.clear(); qs.forEach((d) => S.livres.set(d.id, { id: d.id, ...d.data() })); rendre(); }, erreurLecture));
  S.unsub.push(onSnapshot(collection(db, "users"), (qs) => { S.membres = qs.docs.map((d) => ({ uid: d.id, ...d.data() })); rendre(); }, erreurLecture));
  const qd = estFamille() ? query(collection(db, "requests"), where("statut", "==", "en_attente")) : query(collection(db, "requests"), where("uid", "==", S.profil.uid));
  S.unsub.push(onSnapshot(qd, (qs) => { S.demandes = qs.docs.map((d) => ({ id: d.id, ...d.data() })); rendre(); }, erreurLecture));
  if (estFamille()) {
    chargerLectures(S.profil.uid);
    S.unsub.push(onSnapshot(collection(db, "borrowed"), (qs) => { S.empruntes = qs.docs.map((d) => ({ id: d.id, ...d.data() })); rendre(); }, erreurLecture));
  }
}
function erreurLecture(e) { console.error(e); toast("Lecture refusée : " + e.code); }
async function chargerLectures(uid) {
  const [l, e] = await Promise.all([getDocs(collection(db, "users", uid, "reading")), getDocs(collection(db, "users", uid, "wishes"))]);
  S.lectures[uid] = {}; l.forEach((d) => (S.lectures[uid][d.id] = d.data().statut));
  if (uid === S.profil.uid) S.envies = e.docs.map((d) => ({ id: d.id, ...d.data() }));
  else S["envies_" + uid] = e.docs.map((d) => ({ id: d.id, ...d.data() }));
  rendre();
}

// ---------- rendu ----------
function rendre() {
  const r = route();
  if (!S.user) { $nav.hidden = true; return r.v === "inscription" ? vueInscription(r.p.get("code")) : vueConnexion(); }
  if (!S.profil) return;
  if (r.v === "serie" && document.getElementById("serieRoot") && !S.tourne) return majSerie();
  if (r.v === "scan" && lecteur && !S.tourne) return;
  // Une mise à jour des données ne doit jamais effacer ce que l'on est en train d'écrire.
  if (!S.tourne && champActif()) { S.renduDiffere = true; return; }
  const garde = S.tourne ? null : capturerSaisies();
  const vues = { sommaire: vueSommaire, cherche: vueCherche, auteurs: vueAuteurs, auteur: vueAuteur, serie: vueSerie, catalogue: vueCatalogue, livre: vueLivre, plan: vuePlan, ranger: vueRanger, scan: vueScan, prets: vuePrets, moi: vueMoi, admin: vueAdmin, impression: vueImpression, stats: vueStats, lectures: vueLectures, inscription: vueCatalogue };
  const f = vues[r.v] || vueCatalogue;
  if (r.v !== "admin") S.dernierVue = r.v;
  if (!estFamille() && ["scan", "ranger", "serie", "admin", "impression", "stats", "lectures"].includes(r.v)) return vueCatalogue(r);
  f(r);
  if (S.tourne) { S.tourne = false; $app.classList.remove("tourne"); void $app.offsetWidth; $app.classList.add("tourne"); }
  if (garde && garde.size) { restaurerSaisies(garde); setTimeout(() => restaurerSaisies(garde), 600); }
}
const estChamp = (a) => a && (a.tagName === "TEXTAREA" || a.tagName === "SELECT" || (a.tagName === "INPUT" && !["checkbox", "radio", "file", "button", "submit"].includes(a.type)));
function champActif() { const a = document.activeElement; return !!(a && $app.contains(a) && estChamp(a)); }
const cleChamp = (el) => (el.closest("form") ? el.closest("form").id || "" : "") + "#" + (el.id || el.name || "");
function capturerSaisies() {
  const m = new Map();
  $app.querySelectorAll("input,textarea,select").forEach((el) => { if (estChamp(el) && (el.id || el.name) && el.value !== el.defaultValue && !(el.tagName === "SELECT")) m.set(cleChamp(el), el.value); });
  return m;
}
function restaurerSaisies(m) {
  $app.querySelectorAll("input,textarea").forEach((el) => { const k = cleChamp(el); if (m.has(k) && el.value === el.defaultValue && document.activeElement !== el) el.value = m.get(k); });
}
$app.addEventListener("focusout", () => setTimeout(() => { if (S.renduDiffere && !champActif()) { S.renduDiffere = false; rendre(); } }, 250));

// ---------- connexion ----------
function vueConnexion() {
  $app.innerHTML = `<div class="entete" style="padding-top:48px"><div class="surtitre">Bibliothèque familiale</div><h1>Le Marque-page</h1></div>
  <form class="contenu" id="f">
    <label class="champ">Adresse e-mail<input class="saisie" type="email" name="email" autocomplete="email" required></label>
    <label class="champ">Mot de passe<input class="saisie" type="password" name="mdp" autocomplete="current-password" required minlength="6"></label>
    <div id="err"></div>
    <button class="btn plein" type="submit">Se connecter</button>
    <button class="btn lien" type="button" id="oubli">Mot de passe oublié</button>
    <div class="carte"><div class="petit doux">Première utilisation par l'administrateur : saisissez votre e-mail et choisissez un mot de passe (6 caractères minimum, différent de celui de Gmail).</div><button class="btn" type="button" id="creer">Créer le compte administrateur</button></div>
  </form>`;
  const f = document.getElementById("f"), err = document.getElementById("err");
  const montrer = (m) => (err.innerHTML = `<div class="erreur">${esc(m)}</div>`);
  f.onsubmit = async (e) => { e.preventDefault(); try { await signInWithEmailAndPassword(auth, f.email.value.trim(), f.mdp.value); } catch (x) { montrer(msgAuth(x)); } };
  document.getElementById("oubli").onclick = async () => { if (!emailValide(f.email.value.trim())) return montrer("Saisissez d'abord votre adresse e-mail."); try { await sendPasswordResetEmail(auth, f.email.value.trim()); toast("E-mail de réinitialisation envoyé."); } catch (x) { montrer(msgAuth(x)); } };
  document.getElementById("creer").onclick = async () => {
    const em = f.email.value.trim().toLowerCase();
    if (em !== ADMIN_EMAIL) return montrer("Ce bouton est réservé à l'administrateur. Les autres membres passent par le lien d'invitation reçu par e-mail.");
    if (f.mdp.value.length < 6) return montrer("Choisissez un mot de passe d'au moins 6 caractères.");
    try { await createUserWithEmailAndPassword(auth, em, f.mdp.value); } catch (x) { montrer(msgAuth(x)); }
  };
}
function msgAuth(x) {
  const c = x && x.code || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return "E-mail ou mot de passe incorrect.";
  if (c.includes("email-already-in-use")) return "Un compte existe déjà avec cette adresse : connectez-vous.";
  if (c.includes("weak-password")) return "Mot de passe trop court (6 caractères minimum).";
  if (c.includes("too-many-requests")) return "Trop d'essais. Réessayez dans quelques minutes.";
  if (c.includes("unauthorized-domain")) return "Ce site n'est pas autorisé dans Firebase (Authentication > Paramètres > Domaines autorisés).";
  return "Erreur : " + (x && x.message || c);
}

// ---------- inscription sur invitation ----------
async function vueInscription(c) {
  $nav.hidden = true;
  if (!c) { $app.innerHTML = `<div class="contenu" style="padding-top:40px"><div class="erreur">Lien d'invitation incomplet.</div><a class="btn" href="#/">Se connecter</a></div>`; return; }
  $app.innerHTML = `<div class="chargement">Vérification de l'invitation…</div>`;
  let inv;
  try { const s = await getDoc(doc(db, "invites", c)); inv = s.exists() ? s.data() : null; } catch (e) { inv = null; }
  if (!inv || inv.utilisee) { $app.innerHTML = `<div class="contenu" style="padding-top:40px"><h1>Le Marque-page</h1><div class="erreur">Cette invitation n'est plus valable. Demandez-en une nouvelle.</div><a class="btn" href="#/">Se connecter</a></div>`; return; }
  $app.innerHTML = `<div class="entete" style="padding-top:48px"><div class="surtitre">Invitation</div><h1>Bienvenue ${esc(inv.nom)} !</h1><p class="doux" style="margin:0">Vous êtes invité${inv.role === "famille" ? " comme membre de la famille" : " à consulter notre bibliothèque et à emprunter des livres"}.</p></div>
  <form class="contenu" id="f">
    <label class="champ">Adresse e-mail<input class="saisie" type="email" value="${esc(inv.email)}" readonly></label>
    <label class="champ">Votre prénom<input class="saisie" name="nom" value="${esc(inv.nom)}" required></label>
    <label class="champ">Choisissez un mot de passe<input class="saisie" type="password" name="mdp" autocomplete="new-password" minlength="6" required></label>
    <div id="err"></div>
    <button class="btn plein" type="submit">Créer mon compte</button>
  </form>`;
  const f = document.getElementById("f");
  f.onsubmit = async (e) => {
    e.preventDefault();
    sessionStorageSet("inscription", { code: c, nom: f.nom.value.trim() || inv.nom, role: inv.role });
    try { await createUserWithEmailAndPassword(auth, inv.email, f.mdp.value); }
    catch (x) { sessionStorageSet("inscription", null); document.getElementById("err").innerHTML = `<div class="erreur">${esc(msgAuth(x))}</div>`; }
  };
}
async function finirInscription(u, a) {
  await setDoc(doc(db, "users", u.uid), { nom: a.nom, email: u.email.toLowerCase(), role: a.role, inviteCode: a.code, creeLe: serverTimestamp() });
  await updateDoc(doc(db, "invites", a.code), { utilisee: true, utiliseePar: u.uid });
  sessionStorageSet("inscription", null);
  history.replaceState(null, "", location.pathname + "#/catalogue");
}

// ---------- couvertures importées (stockées dans Firestore, chargées à la demande) ----------
const couvCache = new Map();
const couvAttente = new Map();
async function chargerCouv(id, v) {
  const k = id + ":" + v;
  if (couvCache.has(k)) return couvCache.get(k);
  if (!couvAttente.has(k)) couvAttente.set(k, getDoc(doc(db, "covers", id)).then((d) => { const u = d.exists() ? d.data().img : null; couvCache.set(k, u); return u; }).catch(() => null));
  return couvAttente.get(k);
}
function hydraterCouvs() {
  document.querySelectorAll("img[data-couv]:not([data-ok])").forEach((im) => {
    im.dataset.ok = "1";
    chargerCouv(im.dataset.couv, im.dataset.v).then((u) => { if (u) { im.src = u; im.style.opacity = 1; } else im.remove(); });
  });
}
new MutationObserver(hydraterCouvs).observe(document.getElementById("app"), { childList: true, subtree: true });
async function reduireImage(fichier) {
  const url = URL.createObjectURL(fichier);
  try {
    const im = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("Image illisible (formats acceptés : JPEG, PNG, WebP ; sur iPhone, une photo HEIC est convertie automatiquement par Safari).")); i.src = url; });
    const h = Math.min(480, im.naturalHeight), w = Math.round(im.naturalWidth * h / im.naturalHeight);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d").drawImage(im, 0, 0, w, h);
    let q = 0.82, data = c.toDataURL("image/jpeg", q);
    while (data.length > 300000 && q > 0.4) { q -= 0.1; data = c.toDataURL("image/jpeg", q); }
    return data;
  } finally { URL.revokeObjectURL(url); }
}
async function enregistrerCouvImportee(l, data) {
  await setDoc(doc(db, "covers", l.id), { img: data, par: S.profil.nom, le: serverTimestamp() });
  const v = Date.now(); couvCache.set(l.id + ":" + v, data);
  await updateDoc(doc(db, "books", l.id), { couverture: "fs", couvV: v, couvertureSource: "Importée", couvertureRetiree: false });
}

// ---------- auteurs : une personne par auteur, variantes regroupées ----------
const capit = (w) => w ? w[0].toUpperCase() + w.slice(1) : w;
let connusCache = { v: -1, set: new Set() };
function surnomsConnus() {
  if (connusCache.v === S.versionLivres) return connusCache.set;
  const set = new Set();
  for (const l of S.livres.values()) {
    const a = String(l.author || "").trim();
    if (!a || /[;&/]| et /i.test(a)) continue;
    const t = a.split(",").map((x) => x.trim()).filter(Boolean);
    if (t.length === 2 && !/\s/.test(t[0]) && t[0].length > 1) set.add(norm(t[0]));
    else if (t.length === 1 && !/\s/.test(t[0]) && !/-/.test(t[0])) set.add(norm(t[0]));
  }
  connusCache = { v: S.versionLivres, set }; return set;
}
function personneSimple(t, connus) {
  t = t.trim().replace(/[.…]+$/, "");
  const ini = t.match(/^([^\s,]+?)-([A-Za-zÀ-ÿ])\.?$/);
  if (ini && connus.has(norm(ini[1]))) return { nom: ini[1], prenom: ini[2].toUpperCase() + "." };
  const w = t.split(/\s+/);
  if (w.length > 1 && connus.has(norm(w[w.length - 1])) && !connus.has(norm(w[0]))) return { nom: w[w.length - 1], prenom: w.slice(0, -1).join(" ") };
  if (w.length > 1 && connus.has(norm(w[0]))) return { nom: w[0], prenom: w.slice(1).join(" ") };
  return { nom: t, prenom: "" };
}
// « Nabokov, Vladimir » reste une seule personne même si « Vladimir » est aussi le nom d'un autre auteur :
// Nabokov n'est connu dans la bibliothèque que sous cette forme.
function nomComplet(nom, forme) {
  if (formesCache.v !== S.versionLivres) { formesCache = { v: S.versionLivres, m: new Map() }; for (const l of S.livres.values()) { const f = norm(l.author), k = norm(String(l.author || "").split(",")[0]); if (!formesCache.m.has(k)) formesCache.m.set(k, new Set()); formesCache.m.get(k).add(f); } }
  const x = formesCache.m.get(norm(nom)); return !!x && x.size === 1 && x.has(norm(forme));
}
let formesCache = { v: -1, m: new Map() };
function personnes(a) {
  let s = String(a || "").trim().replace(/^[,\s]+|[,\s]+$/g, "");
  if (!s) return [];
  const connus = surnomsConnus();
  if (/^(collectif|anonyme)\b/i.test(s)) return [{ nom: capit(s.split(/[\s(]/)[0].toLowerCase()), prenom: "" }];
  if (/\(collectif/i.test(s)) return s.replace(/\(.*?\)/g, "").split(",").map((x) => x.trim().replace(/[.…]+$/, "")).filter(Boolean).map((x) => ({ nom: x, prenom: "" }));
  s = s.replace(/\((?:dir|ill|éd|ed|trad)\.?[^)]*\)/gi, "").replace(/\bet al\.?/gi, "").replace(/\s+/g, " ");
  const out = [];
  for (const part of s.split(/\s*(?:;|&|\/|\bet\b)\s*/i)) {
    const t = part.split(",").map((x) => x.trim()).filter(Boolean);
    if (!t.length) continue;
    const connu = (x) => { const w = x.split(/\s+/); return connus.has(norm(w[0])) || connus.has(norm(w[w.length - 1])); };
    if (t.length === 1) out.push(personneSimple(t[0], connus));
    else if (t.length === 2 && !(connu(t[1]) && /\s/.test(t[1])) && !(connus.has(norm(t[0])) && connus.has(norm(t[1])) && !nomComplet(t[0], a) && !connus.has(norm(t[0] + " " + t[1])))) out.push({ nom: t[0], prenom: t[1] });
    else for (let i = 0; i < t.length; i++) {
      const x = t[i], y = t[i + 1];
      if (/\s/.test(x) || (connus.has(norm(x)) && (!y || connu(y)))) out.push(personneSimple(x, connus));
      else if (y && !/\s/.test(y) && !connus.has(norm(y))) { out.push({ nom: x, prenom: y }); i++; }
      else out.push({ nom: x, prenom: "" });
    }
  }
  return out.filter((p) => p.nom);
}
const prenomCompatible = (a, b) => { const x = norm(a).replace(/\s/g, ""), y = norm(b).replace(/\s/g, ""); return !x || !y || x.startsWith(y) || y.startsWith(x); };
const affPersonne = (p) => (p.prenom ? p.prenom + " " : "") + p.nom;
const fmtPersonne = (p) => p.prenom ? `${p.nom}, ${p.prenom}` : p.nom;
function canonique(p) { const k = norm(p.nom); const c = indexAuteurs().find((x) => x.id.split("|")[0] === k && prenomCompatible(x.prenom, p.prenom)); return c ? { nom: c.nom, prenom: c.prenom } : p; }
function nomAuteur(a) { return personnes(a).map((p) => affPersonne(canonique(p))).join(" et "); }
function nomsCourts(a) { return personnes(a).map((p) => canonique(p).nom).join(" · "); }
let indexCache = { v: -1, liste: [] };
function indexAuteurs() {
  if (indexCache.v === S.versionLivres) return indexCache.liste;
  const groupes = new Map();
  for (const l of S.livres.values()) {
    if (l.toIdentify) continue;
    const vus = new Set();
    for (const p of personnes(l.author)) {
      const k = norm(p.nom); if (!k) continue;
      const g = groupes.get(k) || []; groupes.set(k, g);
      let c = g.find((x) => prenomCompatible(x.prenom, p.prenom));
      if (!c) { c = { id: k + "|" + g.length, nom: p.nom, prenom: p.prenom, livres: new Set(), formes: new Map() }; g.push(c); }
      if (norm(p.prenom).length > norm(c.prenom).length) c.prenom = p.prenom;
      if (/[A-Z]/.test(p.nom[0] || "") && !/[A-Z]/.test(c.nom[0] || "")) c.nom = p.nom;
      if (!vus.has(c.id)) { c.livres.add(l.id); vus.add(c.id); }
      const f = String(l.author).trim(); c.formes.set(f, (c.formes.get(f) || 0) + 1);
    }
  }
  const liste = [...groupes.values()].flat().sort((a, b) => norm(a.nom).localeCompare(norm(b.nom), "fr") || norm(a.prenom).localeCompare(norm(b.prenom), "fr"));
  indexCache = { v: S.versionLivres, liste }; return liste;
}
function auteurDeLivre(l, c) { return personnes(l.author).some((p) => norm(p.nom) === c.id.split("|")[0] && prenomCompatible(p.prenom, c.prenom)); }

// ---------- page d'un auteur : biographie et bibliographie (Wikipédia) ----------
const lienAuteur = (c) => "#/auteur?id=" + encodeURIComponent(c.id);
const sansAuteur = (p) => /^(collectif|anonyme)$/.test(norm(p.nom));
function auteursDuLivre(l) {
  if (l.toIdentify) return [];
  return personnes(l.author).filter((p) => !sansAuteur(p)).map((p) => indexAuteurs().find((c) => c.id.split("|")[0] === norm(p.nom) && prenomCompatible(c.prenom, p.prenom))).filter((c, i, t) => c && t.indexOf(c) === i);
}
const cleAut = (c) => normer(c.nom + " " + c.prenom);
const titresDe = (c) => [...c.livres].map((id) => S.livres.get(id)).filter(Boolean).map((l) => l.title);
const fichesEnCours = new Map();
function chargerFiche(c) {
  const k = cleAut(c); if (fichesEnCours.has(k)) return fichesEnCours.get(k);
  const p = ficheAuteur(k, { nom: c.nom, prenom: c.prenom }, titresDe(c)).finally(() => fichesEnCours.delete(k)); fichesEnCours.set(k, p); return p;
}
// comparer un titre de bibliographie à l'un de nos livres (articles, sous-titres et mentions entre parenthèses mis à part)
const cleTitre = (t) => normer(String(t).replace(/\(.*?\)/g, " ")).replace(/^(le|la|les|l|un|une|des|the) /, "");
function memeTitre(oeuvre, livre) {
  const o = cleTitre(oeuvre), l = cleTitre(livre); if (!o || !l) return false;
  if (o === l || l.startsWith(o + " ") || l.includes(" suivi de " + normer(oeuvre))) return true;
  const court = String(oeuvre).split(/\s*:\s|\s+et\s+/); return court.length > 1 && cleTitre(court[0]).length > 5 && court.some((x) => cleTitre(x) === l);
}
const livreParTitre = (titre, livres) => livres.find((l) => cleTitre(l.title) === cleTitre(titre)) || livres.find((l) => memeTitre(titre, l.title));
// nos livres de cet auteur, puis ceux enregistrés sans nom d'auteur (titre identique exigé)
const chezNous = (titre, livres) => livreParTitre(titre, livres) || [...S.livres.values()].find((l) => !normer(l.author) && cleTitre(l.title) === cleTitre(titre));
function possede(titre, auteur) {
  const n = normer(auteur).split(" ").filter((x) => x.length > 2);
  return !!chezNous(titre, [...S.livres.values()].filter((l) => n.some((x) => (" " + normer(l.author) + " ").includes(" " + x + " "))));
}
const boutonEnvie = (titre, auteur, texte = "+ Envie") => dansMesEnvies({ titre }) ? `<span class="envie doux">Dans mes envies</span>` : `<button class="envie" type="button" data-envie="${esc(titre)}" data-aut="${esc(auteur)}" aria-label="Ajouter ${esc(titre)} à mes envies">${texte}</button>`;
function brancherEnvies(z) {
  z.querySelectorAll("[data-envie]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await addDoc(collection(db, "users", S.profil.uid, "wishes"), { titre: b.dataset.envie, auteur: b.dataset.aut, isbn: null, creeLe: serverTimestamp() }); }
    catch { b.disabled = false; return toast("Impossible d'enregistrer. Réessayez."); }
    b.outerHTML = `<span class="envie doux">Dans mes envies</span>`; toast("Ajouté à vos envies."); chargerLectures(S.profil.uid);
  }));
}
function vueAuteur(r) {
  nav("auteur");
  const c = indexAuteurs().find((x) => x.id === r.p.get("id"));
  if (!c) { $app.innerHTML = `<div class="contenu" style="padding-top:8px"><div class="courant"><a href="#/auteurs">${svg(ico.retour, 14)}Index</a><span>Auteur</span></div><div class="doux">${S.livres.size ? "Cet auteur n'est pas dans notre bibliothèque." : "Chargement…"}</div></div>`; return; }
  const fam = estFamille(), nom = affPersonne(c), nous = [...c.livres].map((id) => S.livres.get(id)).filter(Boolean), nb = nous.length;
  const ouverts = new Set([...$app.querySelectorAll("#auteurPage details[open]")].map((d) => d.dataset.g));
  const cadre = (f, corps) => `<div class="contenu" style="padding-top:8px" id="auteurPage">
    <div class="courant"><a href="#/auteurs">${svg(ico.retour, 14)}Index</a><span>Auteur</span></div>
    <div class="ligne" style="gap:18px">${f && f.photo ? `<img class="portrait" src="${esc(f.photo)}" alt="Portrait de ${esc(nom)}" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}<div style="display:flex;flex-direction:column;gap:6px;min-width:0"><h1>${esc(nom)}</h1>${f && f.desc ? `<div class="doux" style="line-height:1.25">${esc(f.desc.charAt(0).toUpperCase() + f.desc.slice(1))}</div>` : ""}</div></div>${corps}</div>`;
  const ligne = (t, an, l) => `<div class="oeuvre"><span class="an">${an || ""}</span>${l ? `<a class="t ici" href="#/livre/${l.id}">${esc(t)}</a><span class="ici">✓ On l'a</span>` : `<span class="t">${esc(t)}</span>${fam ? boutonEnvie(t, fmtPersonne(c)) : ""}`}</div>`;
  const tete = `<div class="ligne ecart" style="border-bottom:1.5px solid #2b2420;padding-bottom:6px;align-items:baseline"><h2 style="font-size:26px">Ses livres</h2><a href="#/catalogue?auteur=${encodeURIComponent(c.id)}">${nb} chez nous</a></div>`;
  const listeNous = (ls) => ls.slice().sort((a, b) => (anneeDe(a) || 9999) - (anneeDe(b) || 9999)).map((l) => ligne(l.title, anneeDe(l), l)).join("");
  const afficher = (f) => {
    if (f.absent) { $app.innerHTML = cadre(null, `<div class="doux" style="font-style:italic">Pas de page trouvée sur Wikipédia pour cet auteur : ni biographie ni bibliographie complète.</div>${tete}<div>${listeNous(nous)}</div>`); return; }
    const pris = new Set();
    const groupes = f.groupes.map((g) => ({ nom: g.nom, livres: g.livres.map((x) => { const l = chezNous(x.t, nous); if (l) pris.add(l.id); return { ...x, l }; }) }));
    const reste = nous.filter((l) => !pris.has(l.id));
    // les romans et séries d'abord dépliés ; les autres rubriques (essais, théâtre, nouvelles isolées…) repliées
    const corps = groupes.map((g, i) => { const li = g.livres.map((x) => ligne(x.t, x.a, x.l)).join(""), ici = g.livres.filter((x) => x.l).length;
      const deplie = i === 0 || ici || /roman|serie|cycle|trilogie|saga|ses livres/.test(norm(g.nom));
      return `<details class="groupe" data-g="${esc(g.nom)}" ${deplie || ouverts.has(g.nom) ? "open" : ""}><summary><span>${esc(g.nom)}</span><span>${g.livres.length}</span></summary>${li}</details>`; }).join("");
    $app.innerHTML = cadre(f, `<div style="display:flex;flex-direction:column;gap:4px"><p style="margin:0;font-size:19px;line-height:1.45">${esc(f.bio)}</p><a class="btn lien" style="align-self:flex-start;padding:0" href="${esc(f.url)}" target="_blank" rel="noopener">Lire la suite sur Wikipédia</a></div>
      ${tete}${corps || `<div class="doux" style="font-style:italic">Wikipédia ne donne pas la liste de ses livres.</div>`}
      ${reste.length ? `<details class="groupe" open><summary><span>${corps ? "Aussi chez nous" : "Chez nous"}</span><span>${reste.length}</span></summary>${listeNous(reste)}</details>` : ""}
      <div class="mini doux" style="font-style:italic">Source : <a href="${esc(f.url)}" target="_blank" rel="noopener">Wikipédia</a>, licence CC BY-SA. La liste est aussi complète que cette page.</div>`);
    brancherEnvies($app);
  };
  const m = auteurEnMemoire(cleAut(c)); if (m) return afficher(m);
  $app.innerHTML = cadre(null, `<div class="doux" style="font-style:italic">Recherche de sa biographie et de ses livres…</div>${tete}<div>${listeNous(nous)}</div>`);
  const encore = () => { const x = route(); return x.v === "auteur" && x.p.get("id") === c.id; };
  chargerFiche(c).then((f) => { if (encore()) afficher(f); }).catch(() => {
    if (!encore()) return;
    $app.innerHTML = cadre(null, `<div class="doux">Wikipédia ne répond pas pour le moment.</div><button class="btn" id="reessayer">Réessayer</button>${tete}<div>${listeNous(nous)}</div>`);
    document.getElementById("reessayer").onclick = () => vueAuteur(r);
  });
}

// ---------- « Puisque vous avez ce livre… » ----------
let suggs = null;
const chargerSuggestions = () => (suggs = suggs || fetch("suggestions.json").then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).catch(() => { suggs = null; return { liste: [], livres: {}, auteurs: {} }; }));
const ETRANGER = /\b(the|of|and|you|my|your|with|they|for|from|della|nella|delle|dei|gli|og|und|das|der|het|van)\b/i;
// la suite d'une série, ou un autre livre du même auteur que l'on n'a pas
function suiteDuMemeAuteur(l, c, f) {
  if (!f || f.absent) return null;
  const nous = [...c.livres].map((id) => S.livres.get(id)).filter(Boolean), libre = (x) => x.a && !x.o && !ETRANGER.test(x.t) && !chezNous(x.t, nous);
  for (const g of f.groupes) {
    const i = g.livres.findIndex((x) => memeTitre(x.t, l.title)); if (i < 0) continue;
    if (/^(serie|cycle|trilogie|tetralogie|saga|les aventures|les enquetes|les rougon)/.test(norm(g.nom))) {
      const nom = g.nom.replace(/^série\s+/i, "").replace(/\s*\(.*?\)$/, ""), s = g.livres.slice(i + 1).find(libre), av = g.livres.slice(0, i).find(libre);
      if (s) return { t: s.t, a: s.a, r: `La suite de la série « ${nom} ».` };
      if (av) return { t: av.t, a: av.a, r: `Un titre plus ancien de la série « ${nom} ».` };
    }
    const an = g.livres[i].a || anneeDe(l) || 0, p = g.livres.filter(libre).sort((x, y) => Math.abs(x.a - an) - Math.abs(y.a - an))[0];
    if (p) return { t: p.t, a: p.a, r: "Du même auteur, et vous ne l'avez pas encore." };
  }
  return null;
}
async function auteurEtSuggestions(l) {
  const cs = auteursDuLivre(l), fam = estFamille(), ici = () => { const x = route(); return x.v === "livre" && x.id === l.id; };
  let meme = null;
  const montrerSugg = async () => {
    if (!fam) return;
    const j = await chargerSuggestions(); const z = document.getElementById("suggestions"); if (!z || !ici()) return;
    const cles = j.livres[cleSuggestion(l.title)] || [...new Set(cs.flatMap((c) => j.auteurs[cleSuggestion(c.nom + " " + c.prenom)] || []))];
    const choix = cles.map((i) => j.liste[i]).filter(Boolean).map(([t, au, an, ra]) => ({ t, au, a: an, r: ra })).filter((x) => !possede(x.t, x.au)).slice(0, 3);
    if (meme && !choix.some((x) => cleTitre(x.t) === cleTitre(meme.t))) choix.unshift({ ...meme, au: affPersonne(cs[0]) });
    z.hidden = !choix.length; if (!choix.length) return;
    z.innerHTML = `<h2 style="font-size:26px;line-height:1.15;margin-bottom:10px">Puisque vous avez ce livre, vous pourriez aimer…</h2>${choix.map((x) => `<div class="sugg"><div class="t">${esc(x.t)}</div><div class="petit doux">${esc(x.au)}${x.a ? " · " + esc(x.a) : ""}</div><div>${esc(x.r)}</div>${boutonEnvie(x.t, x.au, "+ Ajouter à mes envies")}</div>`).join("")}`;
    brancherEnvies(z);
  };
  montrerSugg();
  if (!cs.length) return;
  const fiches = await Promise.all(cs.slice(0, 2).map((c) => chargerFiche(c).catch(() => null)));
  const z = document.getElementById("auteurLivre"); if (!z || !ici()) return;
  const vus = fiches.map((f, i) => [cs[i], f]).filter(([, f]) => f && !f.absent);
  if (vus.length) {
    z.hidden = false;
    z.innerHTML = `<h2>${vus.length > 1 ? "Les auteurs" : "L'auteur"}</h2>${vus.map(([c, f]) => { const p = /^.{40,260}?[a-zà-ÿ0-9»)]{3}\.(?=\s|$)/.exec(f.bio); return `<div style="display:flex;flex-direction:column;gap:2px"><p style="margin:0;line-height:1.4">${esc(p ? p[0] : f.bio.length > 260 ? coupeResume(f.bio, 260) : f.bio)}</p><a class="btn lien" style="align-self:flex-start;padding:0;justify-content:flex-start;text-align:left" href="${lienAuteur(c)}">${vus.length > 1 ? esc(affPersonne(c)) + " : biographie et livres" : "Sa biographie et tous ses livres"}</a></div>`; }).join("")}`;
  }
  meme = suiteDuMemeAuteur(l, cs[0], fiches[0]); if (meme) montrerSugg();
}

// ---------- sommaire (accueil) ----------
const romain = ["I.", "II.", "III.", "IV.", "V.", "VI.", "VII."];
const echeanceMs = (p) => p && p.echeance ? (p.echeance.toMillis ? p.echeance.toMillis() : p.echeance.seconds * 1000) : 0;
function vueSommaire() {
  nav("sommaire");
  const fam = estFamille(), L = [...S.livres.values()], moi = S.profil.uid;
  const auteurs = indexAuteurs().length;
  const pretes = L.filter((l) => l.pret);
  const chap = fam
    ? [["#/catalogue", "Tous nos livres", L.length], ["#/auteurs", "Index des auteurs", auteurs], ["#/plan", "Plan et rangement", "›"], ["#/prets", "Les prêts en cours", pretes.length || "›"], ["#/moi", "Mes lectures", "›"], ["#/stats", "Statistiques", "›"]]
    : [["#/catalogue", "Tous nos livres", L.length], ["#/auteurs", "Index des auteurs", auteurs], ["#/plan", "Le plan", "›"], ["#/prets", "Mes emprunts", "›"], ["#/moi", "Moi", "›"]];
  const rappels = [];
  const lect = S.lectures[moi] || {};
  Object.entries(lect).filter(([, st]) => st === "en_cours").map(([id]) => S.livres.get(id)).filter(Boolean).slice(0, 2)
    .forEach((l) => rappels.push(`<a href="#/livre/${l.id}"><span class="signet" style="background:${esc(maCouleur())}" aria-hidden="true"></span><span>Reprendre <i>${esc(l.title)}</i></span></a>`));
  if (fam) {
    pretes.filter((l) => echeanceMs(l.pret) && echeanceMs(l.pret) < Date.now()).forEach((l) => rappels.push(`<a href="#/prets"><span class="marque" aria-hidden="true">!</span><span><i>${esc(l.title)}</i> à récupérer chez ${esc(l.pret.nom)}</span></a>`));
    const att = S.demandes.filter((d) => d.statut === "en_attente").length;
    if (att) rappels.push(`<a href="#/prets"><span class="marque" aria-hidden="true">?</span><span>${att} demande${att > 1 ? "s" : ""} d'emprunt à valider</span></a>`);
  } else {
    pretes.filter((l) => l.pret.uid === moi).forEach((l) => rappels.push(`<a href="#/prets"><span class="marque" aria-hidden="true">!</span><span><i>${esc(l.title)}</i> à rendre${echeanceMs(l.pret) ? " vers le " + esc(dateFr(l.pret.echeance)) : ""}</span></a>`));
  }
  $app.innerHTML = `<header class="entete" style="position:relative">
    <span class="signet" style="position:absolute;top:0;right:28px;width:24px;height:92px;background:#8e2a23" aria-hidden="true"></span>
    <div class="surtitre">${esc(PLAN.piece)} · ${esc(PLAN.meuble)}</div>
    <h1 style="font-size:42px;padding-right:44px">Le Marque-page</h1>
    <div class="ornement" aria-hidden="true"><span>···</span></div>
    <form class="ligne" id="fq"><label class="recherche" style="flex:1">${svg(ico.loupe, 18, "#6e6257")}<input id="q2" type="search" placeholder="Chercher dans l'index…" aria-label="On l'a déjà ? Chercher un titre ou un auteur" autocomplete="off"></label>${fam ? `<a class="rond" href="#/scan" id="scanv" aria-label="Scanner un code-barres">${svg(ico.scan, 22)}</a>` : ""}</form>
  </header>
  <div class="contenu" style="padding-top:4px" id="somRes" hidden></div>
  <div class="contenu" style="padding-top:4px" id="somCorps">
    <div class="surtitre" style="text-align:center">Sommaire</div>
    <nav class="toc" aria-label="Sommaire">${chap.map(([h, t, d], i) => `<a href="${h}"><span class="n">${romain[i]}</span><span>${esc(t)}</span><span class="pts"></span><span class="d">${esc(d)}</span></a>`).join("")}</nav>
    <section class="carte aujourdhui"><div class="surtitre">Aujourd'hui</div>${rappels.length ? rappels.join("") : `<div class="doux" style="font-style:italic">Rien à signaler. Bonne lecture !</div>`}</section>
    <div class="folio">— i —</div>
  </div>`;
  const q2 = document.getElementById("q2");
  const zr = document.getElementById("somRes"), zc = document.getElementById("somCorps");
  const montrer = () => { const vide = !norm(S.q2 || ""); zr.hidden = vide; zc.hidden = !vide; if (!vide) majCherche(zr); };
  if (S.tourne) S.q2Som = false;
  q2.value = S.q2Som ? S.q2 || "" : ""; if (!S.q2Som) S.q2 = ""; montrer();
  q2.oninput = () => { S.q2 = q2.value; S.q2Som = true; montrer(); };
  document.getElementById("fq").onsubmit = (e) => { e.preventDefault(); q2.blur(); };
  const sv = document.getElementById("scanv"); if (sv) sv.onclick = () => { S.scanMode = "verifier"; S.scanRes = null; };
}

// ---------- livres qu'on nous prête ----------
const msDe = (t) => (!t ? 0 : t.toMillis ? t.toMillis() : typeof t.seconds === "number" ? t.seconds * 1000 : new Date(t).getTime() || 0);
const versDate = (v) => (v ? Timestamp.fromDate(new Date(v + "T12:00:00")) : null);
const versChamp = (t) => { const m = msDe(t); if (!m) return ""; const d = new Date(m); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function empruntsCherche(q) {
  const mots = norm(q).split(" ").filter(Boolean); if (!mots.length) return [];
  return S.empruntes.filter((e) => { const h = norm((e.titre || "") + " " + (e.auteur || "")); return mots.every((m) => h.includes(m)); }).sort((a, b) => msDe(b.depuis) - msDe(a.depuis));
}
function empruntParInfo(info) {
  const isbn = String(info.isbn || "").replace(/[^0-9X]/gi, "");
  return S.empruntes.find((e) => (isbn && String(e.isbn || "") === isbn) || (info.title && norm(e.titre) === norm(info.title)));
}
function periodeEmprunt(e) {
  const debut = e.depuis ? `du ${dateFr(e.depuis)}` : "";
  if (e.renduLe) return `${debut} au ${dateFr(e.renduLe)} (rendu)`.trim();
  return `${debut}${e.retour ? ` · à rendre le ${dateFr(e.retour)}` : ""} · encore chez nous`.replace(/^ · /, "");
}
const qui_emprunt = (e) => `prêté par ${e.preteur || "?"}${e.nom ? ` à ${e.nom}` : ""}`;
function blocEmprunts(liste) {
  if (!liste.length) return "";
  return `<section class="carte" style="background:#eef0e4;border-color:#cfd5b8"><div><b>On nous l'a prêté${liste.length > 1 ? " (" + liste.length + " fois)" : ""}</b></div>${liste.map((e) => `<div class="petit"><i>${esc(e.titre)}</i>${e.auteur ? " · " + esc(nomAuteur(e.auteur)) : ""}<br><span class="doux">${esc(qui_emprunt(e))}, ${esc(periodeEmprunt(e))}${e.lu ? " · lu" : ""}${e.note ? " · " + "★".repeat(e.note) : ""}</span></div>`).join("")}<a class="btn" href="#/prets">Voir les livres qu'on nous prête</a></section>`;
}
// couverture et résumé cherchés en arrière-plan, avec les mêmes sources que pour nos livres
async function completerEmprunt(id, d) {
  const l = { title: d.titre, author: d.auteur, isbn: d.isbn };
  const maj = {};
  try { if (!d.couverture) { const c = await chercherCouverture(l); if (c) { maj.couverture = c.couverture; if (c.isbn && !d.isbn) maj.isbn = c.isbn; } } } catch { /* catalogues injoignables */ }
  try { if (!d.resume) { const r = await chercherResume({ ...l, isbn: maj.isbn || d.isbn }); if (r.resume) { maj.resume = r.resume; maj.resumeSource = r.resumeSource; } } } catch { /* rien */ }
  if (Object.keys(maj).length) await updateDoc(doc(db, "borrowed", id), maj);
}
const dansMesEnvies = (e) => S.envies.some((w) => (e.isbn && w.isbn === e.isbn) || norm(w.titre) === norm(e.titre));
function formulaireEmprunt(z, e = {}, apres) {
  const fam = S.membres.filter((m) => m.role !== "proche").sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const aujourd = versChamp(new Date());
  z.innerHTML = `<form class="carte" id="fEmp" style="gap:10px">
    <div class="ligne" style="gap:8px;align-items:flex-end"><label class="champ" style="flex:1">ISBN (code-barres)<input class="saisie" name="isbn" inputmode="numeric" value="${esc(e.isbn || "")}" placeholder="978…"></label><button class="btn" type="button" id="isbnEmp" style="flex:none">Compléter</button></div>
    ${e.id ? "" : `<a class="btn pointille" href="#/scan" id="scanEmp">Scanner le code-barres</a>`}
    <div id="etatEmp" class="mini doux"></div>
    <label class="champ">Titre<input class="saisie" name="titre" required value="${esc(e.titre || "")}"></label>
    <label class="champ">Auteur (Nom, Prénom)<input class="saisie" name="auteur" value="${esc(e.auteur || "")}"></label>
    <label class="champ">Prêté par<input class="saisie" name="preteur" required placeholder="Nom de la personne" value="${esc(e.preteur || "")}"></label>
    <label class="champ">À qui<select class="saisie" name="qui">${fam.map((m) => `<option value="${esc(m.uid)}" ${(e.uid ? e.uid === m.uid : m.uid === S.profil.uid) ? "selected" : ""}>${esc(m.nom)}</option>`).join("")}<option value="" ${e.id && !e.uid ? "selected" : ""}>Toute la famille</option></select></label>
    <div class="grille2"><label class="champ">Depuis le<input class="saisie" type="date" name="depuis" required value="${esc(versChamp(e.depuis) || aujourd)}"></label><label class="champ">À rendre le<input class="saisie" type="date" name="retour" value="${esc(versChamp(e.retour))}"></label></div>
    ${e.id ? `<label class="champ">Rendu le<input class="saisie" type="date" name="rendu" value="${esc(versChamp(e.renduLe))}"></label>` : ""}
    <label class="ligne petit"><input type="checkbox" name="lu" ${e.lu ? "checked" : ""} style="width:20px;height:20px"> Lu</label>
    <div class="champ">Note<div class="ligne" style="gap:0" id="notesEmp">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-n="${n}" aria-label="${n} étoile${n > 1 ? "s" : ""}" style="background:none;border:0;padding:0;width:34px;min-height:44px;font-size:24px;color:#8e2a23;cursor:pointer">${(e.note || 0) >= n ? "★" : "☆"}</button>`).join("")}</div></div>
    <label class="champ">Notre avis<textarea class="saisie" name="avis">${esc(e.avis || "")}</textarea></label>
    <label class="champ">Résumé<textarea class="saisie" name="resume" style="min-height:110px" placeholder="Laissé vide, il sera cherché automatiquement">${esc(e.resume || "")}</textarea></label>
    <label class="champ">Couverture (adresse d'une image)<input class="saisie" name="couverture" type="url" value="${esc(e.couverture || "")}" placeholder="Laissée vide, elle sera cherchée automatiquement"></label>
    <div class="grille2"><button class="btn plein" type="submit">Enregistrer</button><button class="btn" type="button" id="annEmp">Annuler</button></div>
    ${e.id ? `<button class="btn danger" type="button" id="supEmp">Supprimer</button>` : ""}</form>`;
  let note = e.note || 0;
  const f = z.querySelector("#fEmp");
  const sc = z.querySelector("#scanEmp"); if (sc) sc.onclick = () => { S.scanMode = "verifier"; S.scanRes = null; };
  z.querySelector("#isbnEmp").onclick = async () => {
    const isbn = f.isbn.value.replace(/[^0-9Xx]/g, ""); const et = z.querySelector("#etatEmp");
    if (isbn.length !== 10 && isbn.length !== 13) { et.textContent = "Un ISBN compte 10 ou 13 chiffres."; return; }
    et.textContent = "Recherche dans les catalogues…";
    const info = await infoIsbn(isbn);
    if (!info.title) { et.textContent = "Livre non trouvé : saisissez le titre et l'auteur à la main."; return; }
    f.titre.value = info.title; if (info.author) f.auteur.value = info.author;
    if (!f.couverture.value && info.couverture && await imageValable(info.couverture)) f.couverture.value = info.couverture;
    et.textContent = "Titre et auteur complétés.";
  };
  f.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { const n = Number(b.dataset.n); note = note === n ? 0 : n; f.querySelectorAll("[data-n]").forEach((x) => (x.textContent = Number(x.dataset.n) <= note ? "★" : "☆")); }));
  z.querySelector("#annEmp").onclick = () => { z.innerHTML = ""; };
  const sp = z.querySelector("#supEmp"); if (sp) sp.onclick = async () => { if (confirm(`Supprimer « ${e.titre} » de la liste des livres qu'on nous a prêtés ?`)) { await deleteDoc(doc(db, "borrowed", e.id)); toast("Supprimé."); } };
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const m = fam.find((x) => x.uid === f.qui.value);
    const d = { titre: f.titre.value.trim(), auteur: f.auteur.value.trim(), isbn: f.isbn.value.replace(/[^0-9Xx]/g, "").toUpperCase() || null, resume: f.resume.value.trim() || null, couverture: f.couverture.value.trim() || null, preteur: f.preteur.value.trim(), uid: m ? m.uid : null, nom: m ? m.nom : null, depuis: versDate(f.depuis.value), retour: versDate(f.retour.value), lu: f.lu.checked, note: note || null, avis: f.avis.value.trim() || null, majLe: serverTimestamp() };
    let id = e.id;
    if (id) { d.renduLe = versDate(f.rendu.value); await updateDoc(doc(db, "borrowed", id), d); }
    else id = (await addDoc(collection(db, "borrowed"), { ...d, renduLe: null, ajoutePar: S.profil.nom, creeLe: serverTimestamp() })).id;
    toast("C'est noté."); z.innerHTML = ""; if (apres) apres();
    completerEmprunt(id, d);
  };
}

// ---------- « On l'a ? » : réponse immédiate ----------
function chercherLivres(q) {
  const mots = norm(q).split(" ").filter(Boolean); if (!mots.length) return [];
  return [...S.livres.values()].filter((l) => { const h = norm(l.title + " " + l.author); return mots.every((m) => h.includes(m)); }).sort(triLivres);
}
function corpsCherche(q) {
  const fam = estFamille(), res = chercherLivres(q);
  const ligne = (l) => `<a class="rang" href="#/livre/${l.id}" style="flex-direction:column;align-items:stretch;gap:2px;padding:10px 0"><b style="font-style:italic;font-weight:500;font-size:20px">${esc(l.title)}</b><span class="ligne ecart petit"><span class="doux">${esc(nomAuteur(l.author))}${l.year ? " · " + esc(l.year) : ""}</span><span style="color:#8e2a23;white-space:nowrap">${l.pret ? "Prêté" : l.sorti && fam ? "Sorti : " + esc(sortiTexte(l)) : l.place ? l.place.lieu ? esc(nomLieu(l.place)) : `Porte ${esc(l.place.porte)} · ${esc(l.place.etagere)}` : "À ranger"}</span></span></a>`;
  if (!norm(q)) return `<div class="doux" style="font-style:italic;text-align:center;padding:20px 0">Tapez un titre ou un auteur : la réponse s'affiche aussitôt.</div>`;
  const emp = fam ? blocEmprunts(empruntsCherche(q)) : "";
  if (res.length) return `<div class="reponse"><h1>Oui, on l'a.</h1><div class="doux">${res.length} livre${res.length > 1 ? "s répondent" : " répond"} à « ${esc(q.trim())} »</div></div>
    <div style="display:flex;flex-direction:column">${res.slice(0, 60).map(ligne).join("")}<div style="border-top:1px solid #cdbf9f"></div></div>${emp}${res.length > 60 ? `<div class="mini doux">… et ${res.length - 60} autres : précisez la recherche.</div>` : ""}
    ${fam ? `<div class="carte"><div style="font-style:italic">Ce n'est pas celui que vous cherchez ?</div><button class="btn" data-env="1">Ajouter « ${esc(q.trim())} » à mes envies</button></div>` : ""}`;
  return `<div class="reponse"><h1>Pas chez nous.</h1><div class="doux">Aucun livre ne répond à « ${esc(q.trim())} »</div></div>${emp}${fam ? `<button class="btn plein" data-env="1">Ajouter « ${esc(q.trim())} » à mes envies</button>` : ""}`;
}
function majCherche(z) {
  if (!z) return; const q = S.q2 || ""; z.innerHTML = corpsCherche(q);
  const env = z.querySelector("[data-env]");
  if (env) env.onclick = async () => { env.disabled = true; await addDoc(collection(db, "users", S.profil.uid, "wishes"), { titre: q.trim(), auteur: "", isbn: null, creeLe: serverTimestamp() }); await chargerLectures(S.profil.uid); toast("Ajouté à vos envies."); };
}
function vueCherche() {
  nav("cherche");
  const fam = estFamille(), q = S.q2 || "";
  $app.innerHTML = `<div class="contenu" style="padding-top:8px">
    <div class="courant"><a href="#/sommaire">${svg(ico.retour, 14)}Sommaire</a><span>On l'a ?</span></div>
    <div class="ligne"><label class="recherche" style="flex:1">${svg(ico.loupe, 18, "#6e6257")}<input id="q2" type="search" placeholder="Titre ou auteur" aria-label="Chercher un titre ou un auteur" autocomplete="off" value="${esc(q)}"></label>${fam ? `<a class="rond" href="#/scan" id="scanv" aria-label="Scanner un code-barres">${svg(ico.scan, 22)}</a>` : ""}</div>
    <div id="resCh" style="display:flex;flex-direction:column;gap:16px"></div></div>`;
  const z = document.getElementById("resCh"); majCherche(z);
  const q2 = document.getElementById("q2");
  q2.oninput = () => { S.q2 = q2.value; majCherche(z); };
  const sv = document.getElementById("scanv"); if (sv) sv.onclick = () => { S.scanMode = "verifier"; S.scanRes = null; };
}

// ---------- index des auteurs ----------
function vueAuteurs() {
  nav("auteurs");
  const fam = estFamille(), liste = indexAuteurs(), groupes = new Map();
  liste.forEach((c) => { const x = norm(c.nom)[0] || "#"; const L = /[a-z]/.test(x) ? x.toUpperCase() : "#"; if (!groupes.has(L)) groupes.set(L, []); groupes.get(L).push(c); });
  const lettres = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  $app.innerHTML = `<div class="contenu" style="padding-top:8px;padding-right:60px">
    <div class="courant"><a href="#/sommaire">${svg(ico.retour, 14)}Sommaire</a><span>Chapitre II</span></div>
    <h1>Index des auteurs</h1>
    ${fam ? `<div class="mini doux" style="font-style:italic">Un nom mal écrit ? Touchez « corriger » à côté de l'auteur.</div>` : ""}
    <div class="index">${[...groupes.entries()].map(([L, items]) => `<div id="L-${L}"><div class="index-lettre">${L}</div>${items.map((c) => `<div class="ligne" style="gap:6px;align-items:baseline"><a href="${lienAuteur(c)}" style="flex:1;min-width:0"><span><span class="nom">${esc(c.nom)}</span>${c.prenom ? ", " + esc(c.prenom) : ""}</span><span style="flex:1;border-bottom:1.5px dotted #a8956e;transform:translateY(-6px);min-width:16px"></span><span class="doux" style="font-size:17px">${c.livres.size}</span></a>${fam ? `<button class="btn lien" style="min-height:40px;padding:0 0 0 4px;font-size:14px" data-corr="${esc(c.id)}" aria-label="Corriger ${esc(affPersonne(c))}">corriger</button>` : ""}</div><div id="corr-${esc(c.id.replace(/[^a-z0-9]/g, "_"))}"></div>`).join("")}</div>`).join("") || `<div class="doux">Aucun auteur pour l'instant.</div>`}</div>
  </div>
  <nav class="rail" aria-label="Aller à une lettre">${lettres.map((x) => `<button type="button" data-l="${x}" class="${groupes.has(x) ? "" : "vide"}" ${groupes.has(x) ? "" : 'disabled aria-hidden="true"'}>${x}</button>`).join("")}</nav>`;
  const doux = matchMedia("(prefers-reduced-motion: reduce)").matches;
  $app.querySelectorAll("[data-l]").forEach((b) => (b.onclick = () => { const z = document.getElementById("L-" + b.dataset.l); if (z) z.scrollIntoView({ behavior: doux ? "auto" : "smooth", block: "start" }); }));
  $app.querySelectorAll("[data-corr]").forEach((b) => (b.onclick = () => corrigerAuteur(liste.find((c) => c.id === b.dataset.corr))));
}
function corrigerAuteur(c) {
  if (!c) return;
  const z = document.getElementById("corr-" + c.id.replace(/[^a-z0-9]/g, "_")); if (!z) return;
  const formes = [...c.formes.entries()];
  z.innerHTML = `<form class="carte" style="margin:6px 0 10px" id="fcorr"><div class="petit">Écrit ainsi dans ${c.livres.size} livre${c.livres.size > 1 ? "s" : ""} : ${formes.map(([f, n]) => `<i>${esc(f)}</i>${n > 1 ? ` (${n})` : ""}`).join(" · ")}</div>
    <label class="champ">Nom correct (Nom, Prénom)<input class="saisie" name="n" value="${esc(fmtPersonne(c))}" autocomplete="off"></label>
    <div class="mini doux">S'il s'agit en fait de deux auteurs, écrivez-les séparés par « et » : <i>Eliacheff, Caroline et Heinich, Nathalie</i>.</div>
    <div class="grille2"><button class="btn plein" type="submit">Corriger</button><button class="btn" type="button" id="annCorr">Annuler</button></div></form>`;
  const f = document.getElementById("fcorr");
  document.getElementById("annCorr").onclick = () => (z.innerHTML = "");
  f.n.focus();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const neuf = f.n.value.trim().replace(/\s+/g, " "); if (!neuf) return;
    f.querySelector("button").disabled = true;
    const plusieurs = /\s(et|&)\s|;/i.test(neuf); let n = 0;
    for (const id of c.livres) {
      const l = S.livres.get(id); if (!l) continue;
      const ps = personnes(l.author);
      const auteur = plusieurs || ps.length === 1 ? neuf : ps.map((p) => (norm(p.nom) === c.id.split("|")[0] && prenomCompatible(p.prenom, c.prenom) ? neuf : fmtPersonne(p))).join(" et ");
      if (auteur !== l.author) { await updateDoc(doc(db, "books", id), { author: auteur }); n++; }
    }
    toast(n ? `${n} livre${n > 1 ? "s" : ""} corrigé${n > 1 ? "s" : ""}.` : "Rien à changer.");
  };
}

// ---------- rangement en série (scan) ----------
function etagereSuivante(p, e) { const portes = Object.keys(PLAN.portes); if (e < PLAN.portes[p]) return [p, e + 1]; const i = portes.indexOf(p); return i < portes.length - 1 ? [portes[i + 1], 1] : null; }
function vueSerie(r) {
  nav("serie");
  choisirCible(r.p);
  const cle = placeCourte(cible()); S.serieLog = S.serieLog || {}; S.serieLog[cle] = S.serieLog[cle] || [];
  const suiv = S.lieu ? null : etagereSuivante(S.porte, S.etagere);
  $app.innerHTML = `<div class="contenu" style="padding-top:8px" id="serieRoot">
    <div class="courant"><a href="#/plan">${svg(ico.retour, 14)}Plan</a><span>Rangement en série</span></div>
    <div><h1>${S.lieu ? esc(S.lieu) : `Porte ${esc(S.porte)}, étagère ${S.etagere}`}</h1><details id="chgEt"><summary class="btn lien" style="display:inline-flex;cursor:pointer;padding:0">Changer d'emplacement</summary><div style="margin-top:8px;display:flex;flex-direction:column;gap:12px">${meuble()}${ailleurs()}</div></details></div>
    <div class="viseur" id="viseurSerie"><div><p>Scannez les livres ${S.lieu ? "de ce lieu" : "de cette étagère"} un par un : chacun est rangé aussitôt.</p><button class="btn plein" style="background:#f4eee1;color:#2b2420" id="camS">Activer la caméra</button></div></div>
    <form class="ligne" id="fiS"><input class="saisie" name="isbn" inputmode="numeric" placeholder="Ou tapez l'ISBN" aria-label="ISBN"><button class="btn" type="submit">OK</button></form>
    <div class="ligne ecart" style="border-bottom:1px solid #cdbf9f;padding-bottom:6px"><span class="surtitre">Rangés à l'instant</span><span id="serieN" style="font-size:24px;color:#8e2a23">0</span></div>
    <div id="serieLog" style="display:flex;flex-direction:column;gap:10px"></div>
    <div class="mini doux" id="serieIci"></div>
    <div class="grille2">${suiv ? `<a class="btn plein" href="#/serie?p=${suiv[0]}&e=${suiv[1]}" id="suivS">Étagère suivante</a>` : `<span></span>`}<a class="btn" href="#/plan">Terminer</a></div>
  </div>`;
  majSerie();
  brancherEmplacements(() => aller(`#/serie?${lienCible()}`));
  document.getElementById("camS").onclick = demarrerCamSerie;
  document.getElementById("fiS").onsubmit = (e) => { e.preventDefault(); const v = e.target.isbn.value; e.target.isbn.value = ""; traiterCodeSerie(v); };
  if (S.serieCam) demarrerCamSerie();
}
function majSerie() {
  const cle = placeCourte(cible()), log = (S.serieLog || {})[cle] || [];
  const z = document.getElementById("serieLog"); if (!z) return;
  document.getElementById("serieN").textContent = log.filter((x) => x.etat === "ok").length;
  z.innerHTML = log.slice().reverse().map((x, j) => { const i = log.length - 1 - j; const m = { ok: ['<span style="color:#2f6b48" aria-hidden="true">✓</span>', ""], att: ['<span class="doux" aria-hidden="true">…</span>', ""], inc: ['<span style="color:#8e2a23" aria-hidden="true">?</span>', ""] }[x.etat];
    return `<div class="ligne" style="align-items:baseline;gap:10px;font-size:18px">${m[0]}<span style="flex:1">${x.html}${x.etat === "inc" && x.info ? ` <button class="btn lien" style="min-height:32px;padding:0;font-size:16px" data-ajs="${i}">L'ajouter ici</button>` : ""}</span></div>`; }).join("") || `<div class="doux" style="font-style:italic">Aucun livre scanné pour l'instant.</div>`;
  const ici = comptePlace(cible()); const zi = document.getElementById("serieIci"); if (zi) zi.textContent = `${ici} livre${ici > 1 ? "s" : ""} ${S.lieu ? "dans ce lieu" : "sur cette étagère"} en tout.`;
  z.querySelectorAll("[data-ajs]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; const x = log[Number(b.dataset.ajs)], info = x.info, c = cible();
    await addDoc(collection(db, "books"), { title: info.title, author: info.author || "", year: info.year || null, isbn: info.isbn || null, couverture: info.isbn ? info.couverture : null, copies: 1, color: null, colorName: null, place: c, confirmTitle: false, confirmYear: false, toIdentify: false, ajoutePar: S.profil.nom, creeLe: serverTimestamp() });
    x.etat = "ok"; x.html = `<i>${esc(info.title)}</i> <span class="doux">· ajouté</span>`; x.info = null; majSerie();
  }));
}
async function demarrerCamSerie() {
  if (!window.Html5Qrcode) return toast("Le lecteur de code-barres n'est pas encore chargé. Réessayez.");
  const v = document.getElementById("viseurSerie"); if (!v) return;
  await arreterScan();
  v.innerHTML = '<div id="lecteurSerie" style="width:100%"></div>';
  lecteur = new window.Html5Qrcode("lecteurSerie", { formatsToSupport: [window.Html5QrcodeSupportedFormats.EAN_13], verbose: false });
  try { await lecteur.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 260, height: 110 } }, (txt) => traiterCodeSerie(txt)); S.serieCam = true; }
  catch (e) { S.serieCam = false; lecteur = null; v.innerHTML = `<div class="erreur">Caméra indisponible : autorisez-la dans le navigateur, ou tapez l'ISBN.</div>`; }
}
async function traiterCodeSerie(brut) {
  const isbn = String(brut).replace(/[^0-9Xx]/g, "");
  if (isbn.length !== 10 && isbn.length !== 13) return toast("Un ISBN compte 10 ou 13 chiffres.");
  if (S.serieDernier === isbn && Date.now() - (S.serieT || 0) < 5000) return;
  S.serieDernier = isbn; S.serieT = Date.now();
  const c = cible(), cle = placeCourte(c), log = S.serieLog[cle];
  const x = { etat: "att", html: `<span class="doux">Code ${esc(isbn)}…</span>` }; log.push(x); majSerie();
  if (navigator.vibrate) try { navigator.vibrate(60); } catch { /* rien */ }
  let l = [...S.livres.values()].find((b) => b.isbn === isbn), info = null;
  if (!l) { info = await infoIsbn(isbn); if (info.title) l = trouverExistant(info); }
  if (l) {
    const deja = memePlace(l.place, c);
    if (!deja || (c.lieu && l.sorti)) await updateDoc(doc(db, "books", l.id), { ...majPlace(l, c), ...(l.isbn ? {} : { isbn }) });
    x.etat = "ok"; x.html = `<i>${esc(l.title)}</i> <span class="doux">· ${esc(nomsCourts(l.author))}${deja ? " · déjà ici" : l.place ? ` · avant : ${esc(placeCourte(l.place))}` : ""}</span>`;
  } else if (info && info.title) { x.etat = "inc"; x.info = info; x.html = `<i>${esc(info.title)}</i> <span class="doux">n'est pas dans notre bibliothèque.</span>`; }
  else { x.etat = "inc"; x.html = `<span style="font-style:italic">Code ${esc(isbn)} inconnu : <a href="#/ranger?${lienCible(c)}">le choisir dans la liste</a></span>`; }
  majSerie();
}

// ---------- catalogue ----------
const triLivres = (a, b) => (!!a.toIdentify - !!b.toIdentify) || nomCourt(a.author).localeCompare(nomCourt(b.author), "fr") || a.title.localeCompare(b.title, "fr");
const GENRES = ["Roman", "Policier, thriller", "Science-fiction", "Fantastique, épouvante", "Nouvelles", "Humour", "Bande dessinée", "Essai", "Philosophie", "Histoire", "Biographie, témoignage", "Théâtre", "Poésie", "Musique", "Jeunesse", "Documentaire", "Cuisine", "Pratique"];
const titreTri = (t) => norm(t).replace(/^(le|la|les|l|un|une|the) /, "");
const anneeDe = (l) => { const m = String(l.year || "").match(/\d{4}/); return m ? Number(m[0]) : null; };
const TRIS = [["titre", "Titre"], ["auteur", "Auteur"], ["annee", "Année"], ["genre", "Genre"]];
function trierPar(liste, tri) {
  const parTitre = (a, b) => titreTri(a.title).localeCompare(titreTri(b.title), "fr");
  const parAuteur = (a, b) => cleAuteur(a).localeCompare(cleAuteur(b), "fr") || parTitre(a, b);
  const f = tri === "titre" ? parTitre
    : tri === "annee" ? (a, b) => ((anneeDe(a) ?? 1e9) - (anneeDe(b) ?? 1e9)) || parTitre(a, b)
    : tri === "genre" ? (a, b) => (!a.genre - !b.genre) || norm(a.genre).localeCompare(norm(b.genre), "fr") || parAuteur(a, b)
    : parAuteur;
  return liste.sort((a, b) => (!!a.toIdentify - !!b.toIdentify) || f(a, b));
}
// clé de tri d'un livre par auteur : le premier auteur, sous sa forme de l'index (Nom, Prénom), quelle que soit la façon dont il a été saisi
function cleAuteur(l) { const p = personnes(l.author)[0]; if (!p) return "\uffff"; const c = canonique(p); return norm(c.nom) + " " + norm(c.prenom); }
function lettreDe(k) { const c = norm(k)[0] || ""; return /[a-z]/.test(c) ? c.toUpperCase() : "#"; }
function groupeDe(l, tri) {
  if (l.toIdentify && (tri === "auteur" || tri === "titre")) return "À identifier";
  if (tri === "auteur") { const p = personnes(l.author)[0]; return p ? lettreDe(canonique(p).nom) : "Auteur inconnu"; }
  if (tri === "titre") return lettreDe(titreTri(l.title));
  if (tri === "genre") return l.genre || "Sans genre";
  if (tri === "annee") { const y = anneeDe(l); return y ? (y < 1900 ? "Avant 1900" : `Années ${Math.floor(y / 10) * 10}`) : "Sans date"; }
  return null;
}
function couverture(l, taille = "") {
  const img = l.couverture === "fs" ? `<img data-couv="${esc(l.id)}" data-v="${esc(l.couvV || 0)}" alt="" ${couvCache.has(l.id + ":" + (l.couvV || 0)) ? `src="${couvCache.get(l.id + ":" + (l.couvV || 0))}"` : 'style="opacity:0"'}>`
    : l.couverture ? `<img src="${esc(l.couverture)}" alt="" loading="lazy" onerror="this.remove()">` : "";
  const lit = S.profil && (S.lectures[S.profil.uid] || {})[l.id] === "en_cours";
  return `<div class="couv" style="background:${esc(fond(l))};color:${encre(fond(l))};${taille}">${lit ? `<span class="ruban" style="background:${esc(maCouleur())}" title="Vous le lisez"></span>` : ""}${img}<div class="t">${esc(l.title)}</div><div class="a">${esc(nomsCourts(l.author))}</div>${l.pret ? '<div class="etiq">PRÊTÉ</div>' : l.sorti && estFamille() ? '<div class="etiq">SORTI</div>' : ""}</div>`;
}
function vueCatalogue(r) {
  nav("catalogue");
  if (r && r.p && TRIS.some(([k]) => k === r.p.get("tri"))) { S.tri = r.p.get("tri"); try { localStorage.setItem("tri", S.tri); } catch { /* rien */ } S.auteurSel = null; S.q = ""; S.filtre = "Tous"; history.replaceState(null, "", location.pathname + "#/catalogue"); }
  if (r && r.p && r.p.get("auteur") !== null) { S.auteurSel = r.p.get("auteur"); S.q = ""; S.filtre = "Tous"; history.replaceState(null, "", location.pathname + "#/catalogue"); }
  const cSel = S.auteurSel ? indexAuteurs().find((c) => c.id === S.auteurSel) : null; if (!cSel) S.auteurSel = null;
  const filtres = estFamille() ? ["Tous", "Disponibles", "Prêtés", "Sortis", "À ranger", "À confirmer", "Sans couverture"] : ["Tous", "Disponibles"];
  if (!filtres.includes(S.filtre)) S.filtre = "Tous";
  const tous = [...S.livres.values()];
  const corps = () => {
    const q = norm(S.q), cSel = S.auteurSel ? indexAuteurs().find((c) => c.id === S.auteurSel) : null;
    const liste = tous.filter((l) => {
      if (cSel && !auteurDeLivre(l, cSel)) return false;
      if (q && !norm(l.title + " " + l.author + " " + (l.colorName || "")).includes(q)) return false;
      if (S.filtre === "Disponibles") return !l.pret;
      if (S.filtre === "Prêtés") return !!l.pret;
      if (S.filtre === "Sortis") return !!l.sorti && !l.pret;
      if (S.filtre === "À ranger") return !l.place;
      if (S.filtre === "À confirmer") return l.confirmTitle || l.confirmYear || l.toIdentify;
      if (S.filtre === "Sans couverture") return !l.couverture;
      return true;
    });
    trierPar(liste, S.tri);
    const vol = tous.reduce((s, l) => s + (Number(l.copies) || 1), 0);
    return `${cSel ? `<div class="ligne ecart carte" style="flex-direction:row;padding:8px 14px"><span>Livres de <i>${esc(affPersonne(cSel))}</i></span><button class="btn lien" style="min-height:36px;padding:0" id="sansAut">Tous les auteurs</button></div>` : ""}
    <div class="ligne ecart petit"><div class="doux"><span style="color:#2b2420">${liste.length}</span> titre${liste.length > 1 ? "s" : ""}${S.filtre === "Tous" && !q && !cSel ? ` · ${vol} volumes` : ""}</div><span class="ligne" style="gap:14px"><a href="#/auteurs">Index des auteurs</a><a href="#/plan">Plan</a></span></div>
    <label class="ligne petit doux" style="gap:8px">Trier par<select class="saisie" id="tri" style="width:auto;min-height:40px;padding:0 10px">${TRIS.map(([k, t]) => `<option value="${k}" ${k === S.tri ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    ${liste.length ? (() => { const tuile = (l) => `<a class="livre" href="#/livre/${l.id}">${couverture(l)}<div class="titre">${esc(l.title)}</div><div class="place">${esc(place(l))}</div></a>`;
      if (!groupeDe(liste[0], S.tri)) return `<div class="livres">${liste.map(tuile).join("")}</div>`;
      const g = new Map(); liste.forEach((l) => { const k = groupeDe(l, S.tri); if (!g.has(k)) g.set(k, []); g.get(k).push(l); });
      return [...g.entries()].map(([k, ls]) => `<h2 class="index-lettre" style="margin-top:8px">${esc(k)} <span class="doux" style="font-size:16px">${ls.length}</span></h2><div class="livres">${ls.map(tuile).join("")}</div>`).join(""); })()
      : `<div class="carte doux">${tous.length ? "Aucun livre ne correspond." : estAdmin() ? 'Notre bibliothèque est vide. Importez votre liste depuis <a href="#/admin">l\'administration</a>.' : "Notre bibliothèque est vide pour l'instant."}</div>`}
`;
  };
  $app.innerHTML = `<header class="entete">
    <div class="courant"><a href="#/sommaire">${svg(ico.retour, 14)}Sommaire</a><span>Chapitre I</span></div>
    <h1>Tous nos livres</h1>
    <div class="ligne"><label class="recherche" style="flex:1">${svg(ico.loupe, 18, "#6e6257")}<input id="q" type="search" placeholder="Titre, auteur, couleur…" aria-label="Rechercher un livre" value="${esc(S.q)}" autocomplete="off"></label>${estFamille() ? `<a class="rond" href="#/scan" aria-label="Scanner un code-barres">${svg(ico.scan, 22)}</a>` : ""}</div>
    <div class="puces">${filtres.map((f) => `<button class="puce ${f === S.filtre ? "on" : ""}" data-f="${esc(f)}">${esc(f)}</button>`).join("")}</div>
  </header>
  <div class="contenu" style="padding-top:0" id="resCat"></div>`;
  const maj = () => { const z = document.getElementById("resCat"); if (!z) return; z.innerHTML = corps(); const sa = document.getElementById("sansAut"); if (sa) sa.onclick = () => { S.auteurSel = null; maj(); }; const t = document.getElementById("tri"); if (t) t.onchange = () => { S.tri = t.value; try { localStorage.setItem("tri", S.tri); } catch { /* rien */ } maj(); }; };
  maj();
  document.getElementById("q").oninput = (e) => { S.q = e.target.value; maj(); };
  $app.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { S.filtre = b.dataset.f; $app.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b)); maj(); }));
}

// ---------- fiche livre ----------
// ---------- adaptations au cinéma (Nos séances) ----------
// Lit la clé TMDB de Nos séances : seuls les membres de Nos séances y ont accès, les autres ne voient rien.
const NS_URL = "https://xavierguinotvdt-cloud.github.io/nos-seances/";
const adaptCache = new Map();
async function adaptationsEcran(l) {
  const z = document.getElementById("ecran"); if (!z || !S.profil) return;
  try {
    let res = adaptCache.get(l.id);
    if (!res) {
      const cfg = (await getDoc(doc(db, "films_config", "reglages"))).data() || {};
      const cle = (cfg.tmdb || "").trim(); if (!cle) return;
      const bearer = cle.length > 60;
      const t = async (chemin, p) => { const u = new URL("https://api.themoviedb.org/3" + chemin); for (const [k, v] of Object.entries({ language: "fr-FR", ...p, ...(bearer ? {} : { api_key: cle }) })) u.searchParams.set(k, v); const r = await fetch(u, { headers: bearer ? { Authorization: "Bearer " + cle } : {} }); if (!r.ok) throw new Error(r.status); return r.json(); };
      const n = (x) => norm(x || "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      const titreLivre = n(l.title.replace(/\(.*?\)/g, ""));
      if (titreLivre.length < 3) return;
      const r = await t("/search/multi", { query: l.title.replace(/\(.*?\)/g, "").trim(), include_adult: "false" });
      const an = +l.year || 0;
      const cand = (r.results || []).filter((x) => (x.media_type === "movie" || x.media_type === "tv")
        && [x.title, x.name, x.original_title, x.original_name].some((v) => n(v) === titreLivre)
        && (!an || +((x.release_date || x.first_air_date || "").slice(0, 4)) >= an)).slice(0, 4);
      // on ne garde que les titres dont les mots-clés TMDB disent qu'ils viennent d'un livre (« based on novel or book », « based on comic »…)
      const ok = [];
      for (const x of cand) { try { const k = await t(`/${x.media_type}/${x.id}/keywords`); const mots = (k.keywords || k.results || []).map((m) => (m.name || "").toLowerCase()); if (mots.some((m) => /^based on .*(novel|book|short story|comic|manga|memoir)/.test(m))) ok.push(x); } catch { } }
      res = ok.map((x) => ({ key: (x.media_type === "movie" ? "movie" : "tv") + "-" + x.id, titre: x.title || x.name, annee: (x.release_date || x.first_air_date || "").slice(0, 4), type: x.media_type === "movie" ? "Film" : "Série", affiche: x.poster_path }));
      adaptCache.set(l.id, res);
    }
    if (!res.length || !z.isConnected) return;
    const membres = (await getDocs(collection(db, "films_membres"))).docs.map((d) => ({ uid: d.id, nom: d.data().nom }));
    const qui = {};
    for (const a of res) { qui[a.key] = []; for (const m of membres) { try { const v = await getDoc(doc(db, "films_users", m.uid, "vus", a.key)); if (v.exists() && v.data().statut === "vu") qui[a.key].push(m.nom + (v.data().note ? " (" + v.data().note + "/10)" : "")); } catch { } } }
    if (!z.isConnected) return;
    z.hidden = false;
    z.innerHTML = `<div class="carte"><div class="surtitre">Adapté à l'écran</div>${res.map((a) => `<a class="ligne" href="${NS_URL}#/t/${a.key}" target="_blank" rel="noopener" style="gap:10px;align-items:center;margin-top:8px">${a.affiche ? `<img src="https://image.tmdb.org/t/p/w92${esc(a.affiche)}" alt="" width="40" height="60" style="border-radius:3px;object-fit:cover">` : ""}<span style="flex:1"><i>${esc(a.titre)}</i> <span class="doux">· ${esc(a.type)}${a.annee ? " · " + esc(a.annee) : ""}</span><br><span class="mini doux">${qui[a.key].length ? "Vu par " + esc(qui[a.key].join(", ")) : "Pas encore vu"} · ouvrir dans Nos séances</span></span></a>`).join("")}<div class="mini doux" style="margin-top:8px">Données TMDB.</div></div>`;
  } catch { /* pas membre de Nos séances, ou TMDB injoignable : on n'affiche rien */ }
}

async function vueLivre(r) {
  nav("catalogue");
  const l = S.livres.get(r.id);
  if (!l) { $app.innerHTML = `<div class="contenu" style="padding-top:20px"><a class="btn" href="#/catalogue">← Notre bibliothèque</a><div class="carte doux">Livre introuvable.</div></div>`; return; }
  const fam = estFamille();
  const maDemande = S.demandes.find((d) => d.livreId === l.id && d.uid === S.profil.uid && d.statut === "en_attente");
  const statut = (S.lectures[S.profil.uid] || {})[l.id];
  const alerte = [l.confirmTitle && "titre à confirmer", l.confirmYear && "date à confirmer", l.toIdentify && "livre à identifier"].filter(Boolean);
  $app.innerHTML = `<div class="contenu" style="padding-top:8px">
    <div class="courant"><a href="#/catalogue">${svg(ico.retour, 14)}Livres</a><span>${l.place ? esc(placeTitre(l.place)) : "À ranger"}</span></div>
    <div class="titrepage">${l.couverture ? `<div style="width:112px">${couverture(l)}</div>` : ""}<div class="auteur">${auteursDuLivre(l).map((c) => `<a href="${lienAuteur(c)}">${esc(affPersonne(c))}</a>`).join(" et ") || esc(nomAuteur(l.author))}</div><h1>${esc(l.title)}</h1>
      <div class="doux">${[l.genre, l.year].filter(Boolean).map(esc).join(" · ")}${l.copies > 1 ? ` · ${esc(l.copies)} exemplaires` : ""}</div><div class="ornement" style="width:150px" aria-hidden="true"><span>···</span></div>
      ${alerte.length ? `<span class="badge confirmer">${esc(alerte.join(" · "))}</span>` : ""}</div>
    <section id="resume">${l.resume ? blocResume(l) : fam && (l.resumeRecherche || 0) < 2 && !l.toIdentify ? '<div class="mini doux">Recherche du résumé…</div>' : ""}</section>
    <div class="fil">
      <div><span class="k">Statut</span><span>${l.pret ? `Prêté${fam ? " à " + esc(l.pret.nom) : ""}` : l.sorti && fam ? `Sorti de sa place : ${esc(sortiTexte(l))}` : "Disponible"}</span></div>
      <div><span class="k">Emplacement</span><span style="flex:1">${esc(placeLongue(l))}</span>${fam ? `<a href="#/ranger?livre=${l.id}">${l.place ? "Déplacer" : "Ranger"}</a>` : `<a href="#/plan">Plan</a>`}</div>
      ${fam ? `<div><span class="k">Signets</span><span id="signets" style="display:flex;flex-direction:column;gap:6px;flex:1"></span></div>` : ""}
      ${l.isbn ? `<div><span class="k">ISBN</span><span>${esc(l.isbn)}</span></div>` : ""}
    </div>
    ${l.notes ? `<div class="petit doux" style="font-style:italic">${esc(l.notes)}</div>` : ""}
    <div id="actions" style="display:flex;flex-direction:column;gap:10px"></div>
    ${fam ? `<div class="grille3" role="group" aria-label="Ma lecture">${[["lu", "Lu"], ["en_cours", "En cours"], ["a_lire", "À lire"]].map(([k, t]) => `<button class="btn ${statut === k ? "plein" : ""}" data-lect="${k}">${t}</button>`).join("")}</div>` : ""}
    ${fam ? `<section style="display:flex;flex-direction:column;gap:10px"><div class="surtitre">Notes en marge</div><div id="marges" class="doux petit">Chargement…</div>
      <form id="fmarge" style="display:flex;flex-direction:column;gap:8px"><textarea class="saisie" name="t" style="min-height:70px" placeholder="Une citation, une remarque…" aria-label="Ajouter une note en marge" maxlength="1000"></textarea><button class="btn" type="submit">Ajouter une note</button></form></section>` : ""}
    <section style="display:flex;flex-direction:column;gap:10px"><h2>Avis de la famille</h2><div id="avis" class="doux petit">Chargement…</div><div id="monAvis"></div></section>
    <section id="ecran" hidden></section>
    <section id="auteurLivre" class="carte" hidden></section>
    ${fam ? `<section id="suggestions" hidden></section>` : ""}
    ${fam ? `<details class="carte" ${S.couvOuvert === l.id ? "open" : ""} id="detCouv"><summary style="font-weight:700;cursor:pointer;min-height:30px">Couverture</summary>
      <div style="display:flex;flex-direction:column;gap:10px">
        <label class="btn plein" style="cursor:pointer">Importer une image (ordinateur ou téléphone)<input type="file" accept="image/*" id="ficCouv" class="cache"></label>
        <form class="ligne" id="urlCouv"><input class="saisie" name="u" type="url" placeholder="Ou collez l'adresse d'une image" aria-label="Adresse de l'image"><button class="btn" type="submit">OK</button></form>
        <div class="mini doux">Pour copier l'adresse d'une image trouvée sur internet : clic droit (ou appui long sur téléphone) sur l'image, puis « Copier l'adresse de l'image ».</div>
        <div class="grille2"><button class="btn" type="button" id="cherchCouv">Voir les couvertures possibles</button>${l.couverture ? `<button class="btn" type="button" id="retCouv">Retirer la couverture</button>` : ""}</div>
        <div id="etatCouv" class="mini doux"></div><div id="choixCouv" style="display:flex;flex-direction:column;gap:10px"></div>
      </div></details>` : ""}
    ${fam ? `<details class="carte"><summary style="font-weight:700;cursor:pointer;min-height:30px">Modifier la fiche</summary>
      <form id="edit" style="display:flex;flex-direction:column;gap:10px">
        <label class="champ">Titre<input class="saisie" name="title" value="${esc(l.title)}" required></label>
        <label class="champ">Auteur (Nom, Prénom)<input class="saisie" name="author" value="${esc(l.author)}"></label>
        <div class="grille2"><label class="champ">Année<input class="saisie" name="year" value="${esc(l.year ?? "")}"></label><label class="champ">Exemplaires<input class="saisie" name="copies" type="number" min="1" value="${esc(l.copies || 1)}"></label></div>
        <label class="champ">Genre<input class="saisie" name="genre" list="listeGenres" value="${esc(l.genre ?? "")}" placeholder="Choisir ou saisir un genre"></label>
        <datalist id="listeGenres">${[...new Set([...GENRES, ...[...S.livres.values()].map((x) => x.genre).filter(Boolean)])].sort((a, b) => a.localeCompare(b, "fr")).map((g) => `<option value="${esc(g)}">`).join("")}</datalist>
        <label class="champ">ISBN<input class="saisie" name="isbn" value="${esc(l.isbn ?? "")}"></label>
        <label class="champ">Résumé<textarea class="saisie" name="resume" style="min-height:140px">${esc(l.resume ?? "")}</textarea></label>
        <label class="champ">Observations<textarea class="saisie" name="notes">${esc(l.notes ?? "")}</textarea></label>
        <label class="ligne petit"><input type="checkbox" name="confirm" ${alerte.length ? "" : "checked"} style="width:20px;height:20px"> Informations vérifiées</label>
        <button class="btn plein" type="submit">Enregistrer</button>
        ${estAdmin() ? `<button class="btn danger" type="button" id="suppr">Supprimer ce livre</button>` : ""}
      </form></details>` : ""}
  </div>`;
  // actions de prêt
  adaptationsEcran(l);
  auteurEtSuggestions(l);
  const act = document.getElementById("actions");
  if (fam) {
    if (l.pret) {
      act.innerHTML = `<div class="carte"><div><b>Prêté à ${esc(l.pret.nom)}</b></div><div class="mini doux">Depuis le ${esc(dateFr(l.pret.depuis))} · rappel prévu le ${esc(dateFr(l.pret.echeance))}${l.pret.rappele ? " (envoyé)" : ""}</div><button class="btn" id="rendu">Marquer comme rendu</button></div>`;
      document.getElementById("rendu").onclick = () => rendre_livre(l);
    } else {
      act.innerHTML = `${l.sorti ? `<div class="carte"><div><b>Sorti de sa place : ${esc(sortiTexte(l))}</b></div><div class="mini doux">${l.sorti.depuis ? "Depuis le " + esc(dateFr(l.sorti.depuis)) + " · " : ""}${l.place ? "sa place : " + esc(placeLongue(l)) : "pas encore de place attribuée"}</div><button class="btn" id="remis">Remis en place</button></div>` : ""}
        <button class="btn plein" id="preter">Prêter ce livre</button><div id="formPret"></div>
        ${l.sorti ? "" : `<button class="btn" id="sortir">Sorti de sa place</button><div id="formSorti"></div>`}`;
      document.getElementById("preter").onclick = () => formulairePret(l);
      const rm = document.getElementById("remis"); if (rm) rm.onclick = async () => { rm.disabled = true; await updateDoc(doc(db, "books", l.id), { sorti: deleteField() }); toast("Remis en place."); };
      const so = document.getElementById("sortir"); if (so) so.onclick = () => formulaireSorti(l);
    }
  } else if (!l.pret) {
    act.innerHTML = maDemande ? `<div class="carte doux">Votre demande est en attente de réponse.</div>` : `<button class="btn plein" id="demander">Demander à emprunter</button>`;
    const b = document.getElementById("demander"); if (b) b.onclick = () => demanderEmprunt(l);
  } else act.innerHTML = `<div class="carte doux">Ce livre est actuellement prêté.</div>`;
  $app.querySelectorAll("[data-lect]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.lect, ref = doc(db, "users", S.profil.uid, "reading", l.id);
    if (statut === k) await deleteDoc(ref); else await setDoc(ref, { statut: k, titre: l.title, majLe: serverTimestamp() });
    await chargerLectures(S.profil.uid);
  }));
  const ed = document.getElementById("edit");
  if (ed) ed.onsubmit = async (e) => {
    e.preventDefault();
    const ok = ed.confirm.checked;
    await updateDoc(doc(db, "books", l.id), { title: ed.title.value.trim(), author: ed.author.value.trim(), year: ed.year.value.trim() || null, copies: Number(ed.copies.value) || 1, genre: ed.genre.value.trim().replace(/\s+/g, " ") || null, isbn: ed.isbn.value.replace(/[^0-9Xx]/g, "") || null, notes: ed.notes.value.trim() || null, ...(ed.resume.value.trim() !== (l.resume || "") ? { resume: ed.resume.value.trim() || null, resumeSource: ed.resume.value.trim() ? "Saisi par " + S.profil.nom : null, resumeRecherche: 2 } : {}), ...(ok ? { confirmTitle: false, confirmYear: false, toIdentify: false } : {}) });
    toast("Fiche enregistrée.");
  };
  const cc = document.getElementById("cherchCouv");
  if (cc) cc.onclick = () => choisirCouverture(l, document.getElementById("choixCouv"));
  const det = document.getElementById("detCouv"); if (det) det.ontoggle = () => { S.couvOuvert = det.open ? l.id : null; };
  const fc = document.getElementById("ficCouv");
  if (fc) fc.onchange = async () => {
    const f = fc.files[0]; if (!f) return; const z = document.getElementById("etatCouv"); z.textContent = "Préparation de l'image…";
    try { const data = await reduireImage(f); await enregistrerCouvImportee(l, data); toast("Couverture importée."); }
    catch (e) { z.innerHTML = `<span class="erreur" style="display:block">${esc(e.message)}</span>`; }
  };
  const uc = document.getElementById("urlCouv");
  if (uc) uc.onsubmit = async (e) => {
    e.preventDefault(); const u = uc.u.value.trim(); const z = document.getElementById("etatCouv");
    if (!/^https:\/\//i.test(u)) { z.innerHTML = `<span class="erreur" style="display:block">L'adresse doit commencer par https://</span>`; return; }
    z.textContent = "Vérification de l'image…";
    const ok = await new Promise((res) => { const i = new Image(); i.onload = () => res(i.naturalWidth > 20); i.onerror = () => res(false); i.src = u; setTimeout(() => res(false), 10000); });
    if (!ok) { z.innerHTML = `<span class="erreur" style="display:block">Cette adresse ne donne pas une image. Copiez bien « l'adresse de l'image », pas celle de la page.</span>`; return; }
    await updateDoc(doc(db, "books", l.id), { couverture: u, couvertureSource: "Adresse collée", couvertureRetiree: false });
    toast("Couverture enregistrée.");
  };
  const rc = document.getElementById("retCouv");
  if (rc) rc.onclick = async () => { await updateDoc(doc(db, "books", l.id), { couverture: null, couvertureRetiree: true }); toast("Couverture retirée."); };
  const sp = document.getElementById("suppr");
  if (sp) sp.onclick = async () => { if (confirm(`Supprimer définitivement « ${l.title} » de notre bibliothèque ?`)) { await deleteDoc(doc(db, "books", l.id)); aller("#/catalogue"); } };
  chargerAvis(l);
  if (fam) { dessinerSignets(l); chargerMarges(l); }
  if (fam && !l.resume && (l.resumeRecherche || 0) < 2 && !l.toIdentify) {
    chercherResume(l).then(async (r) => { await updateDoc(doc(db, "books", l.id), r); if (!r.resume) { const z = document.getElementById("resume"); if (z) z.innerHTML = ""; } }).catch(() => { const z = document.getElementById("resume"); if (z) z.innerHTML = ""; });
  }
}
async function chargerAvis(l) {
  const fam = estFamille();
  const qs = await getDocs(fam ? collection(db, "books", l.id, "reviews") : query(collection(db, "books", l.id, "reviews"), where("prive", "==", false)));
  const avis = qs.docs.map((d) => ({ uid: d.id, ...d.data() }));
  const zone = document.getElementById("avis"); if (!zone) return;
  zone.innerHTML = avis.length ? avis.map((a) => `<div class="carte" style="color:#2b2420"><div class="ligne ecart"><strong>${esc(a.nom)}</strong><span class="etoiles" aria-label="${a.etoiles} étoiles sur 5">${"★".repeat(a.etoiles || 0)}${"☆".repeat(5 - (a.etoiles || 0))}</span></div>${a.texte ? `<div style="font-size:15px">${esc(a.texte)}</div>` : ""}${a.prive ? '<div class="mini doux">Avis privé · famille</div>' : ""}</div>`).join("") : "Pas encore d'avis.";
  if (!fam) return;
  const mien = avis.find((a) => a.uid === S.profil.uid) || { etoiles: 0, texte: "", prive: false };
  let et = mien.etoiles || 0;
  const z = document.getElementById("monAvis");
  const dessin = () => {
    z.innerHTML = `<form class="carte" id="fa"><b>${avis.find((a) => a.uid === S.profil.uid) ? "Modifier mon avis" : "Donner mon avis"}</b>
      <div class="etoiles" role="group" aria-label="Note">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-et="${n}" aria-label="${n} étoile${n > 1 ? "s" : ""}">${n <= et ? "★" : "☆"}</button>`).join("")}</div>
      <textarea class="saisie" name="texte" placeholder="Votre avis en quelques mots" aria-label="Votre avis">${esc(mien.texte)}</textarea>
      <label class="ligne petit"><input type="checkbox" name="prive" ${mien.prive ? "checked" : ""} style="width:20px;height:20px"> Mon avis reste privé (famille seulement)</label>
      <button class="btn plein" type="submit">Enregistrer mon avis</button></form>`;
    z.querySelectorAll("[data-et]").forEach((b) => (b.onclick = () => { et = Number(b.dataset.et); mien.texte = z.querySelector("textarea").value; mien.prive = z.querySelector("[name=prive]").checked; dessin(); }));
    z.querySelector("#fa").onsubmit = async (e) => { e.preventDefault(); const f = e.target; await setDoc(doc(db, "books", l.id, "reviews", S.profil.uid), { nom: S.profil.nom, etoiles: et, texte: f.texte.value.trim(), prive: f.prive.checked, majLe: serverTimestamp() }); toast("Avis enregistré."); if (S.mesNotes) S.mesNotes[l.id] = et; chargerAvis(l); };
  };
  dessin();
}
// ---------- signets et notes en marge ----------
const lectEnCours = new Set();
function dessinerSignets(l) {
  const z = document.getElementById("signets"); if (!z) return;
  const famille = S.membres.filter((m) => m.role !== "proche");
  const manquants = famille.filter((m) => !S.lectures[m.uid] && !lectEnCours.has(m.uid));
  manquants.forEach((m) => { lectEnCours.add(m.uid); chargerLectures(m.uid).finally(() => lectEnCours.delete(m.uid)); });
  const lecteurs = famille.filter((m) => (S.lectures[m.uid] || {})[l.id] === "en_cours");
  z.innerHTML = lecteurs.length ? lecteurs.map((m) => `<span class="ligne"><span class="signet" style="background:${esc(couleurDe(m))}" aria-hidden="true"></span>${m.uid === S.profil.uid ? "Vous le lisez" : esc(m.nom) + " le lit"} en ce moment</span>`).join("")
    : `<span class="doux">${manquants.length ? "…" : "Personne ne le lit en ce moment"}</span>`;
}
async function chargerMarges(l) {
  const z = document.getElementById("marges"), f = document.getElementById("fmarge"); if (!z) return;
  let notes = [];
  try { const qs = await getDocs(collection(db, "books", l.id, "notes")); notes = qs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.le?.seconds || 0) - (b.le?.seconds || 0)); }
  catch (e) { z.textContent = "Notes indisponibles (" + e.code + ")."; return; }
  const zz = document.getElementById("marges"); if (!zz) return;
  zz.innerHTML = notes.length ? notes.map((n) => { const m = S.membres.find((x) => x.uid === n.uid); return `<div class="marge" style="border-left-color:${esc(couleurDe(m || { uid: n.uid }))}"><span>${esc(n.texte)}</span><span class="qui">— ${esc(n.nom)}${n.le ? ", " + esc(dateFr(n.le)) : ""}${n.uid === S.profil.uid || estAdmin() ? ` · <button class="btn lien" style="min-height:32px;font-size:14px;padding:0" data-supmarge="${n.id}">effacer</button>` : ""}</span></div>`; }).join("") : `<span style="font-style:italic">Aucune note pour l'instant.</span>`;
  zz.className = "petit"; zz.style.cssText = "display:flex;flex-direction:column;gap:12px";
  zz.querySelectorAll("[data-supmarge]").forEach((b) => (b.onclick = async () => { b.disabled = true; await deleteDoc(doc(db, "books", l.id, "notes", b.dataset.supmarge)); chargerMarges(l); }));
  if (f) f.onsubmit = async (e) => { e.preventDefault(); const t = f.t.value.trim(); if (!t) return; f.querySelector("button").disabled = true; try { await addDoc(collection(db, "books", l.id, "notes"), { uid: S.profil.uid, nom: S.profil.nom, texte: t, le: serverTimestamp() }); f.t.value = ""; toast("Note ajoutée."); } catch (x) { toast("Non enregistré : " + x.message); } f.querySelector("button").disabled = false; chargerMarges(l); };
}
function formulaireSorti(l) {
  const z = document.getElementById("formSorti"); if (!z) return;
  const fam = S.membres.filter((m) => m.role !== "proche").sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  z.innerHTML = `<form class="carte" id="fSorti" style="gap:10px">
    <label class="champ">Où est-il ?<input class="saisie" name="lieu" list="listeLieux" required placeholder="Chambre, bureau…" value="Chambre"></label>
    <datalist id="listeLieux">${LIEUX.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <label class="champ">Qui l'a pris ?<select class="saisie" name="qui">${fam.map((m) => `<option value="${esc(m.uid)}" ${m.uid === S.profil.uid ? "selected" : ""}>${esc(m.nom)}</option>`).join("")}<option value="">Personne en particulier</option></select></label>
    <div class="grille2"><button class="btn plein" type="submit">Enregistrer</button><button class="btn" type="button" id="annSorti">Annuler</button></div></form>`;
  document.getElementById("annSorti").onclick = () => { z.innerHTML = ""; };
  const f = document.getElementById("fSorti");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const m = fam.find((x) => x.uid === f.qui.value);
    const lieu = f.lieu.value.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!lieu) return;
    await updateDoc(doc(db, "books", l.id), { sorti: { lieu: lieu.charAt(0).toUpperCase() + lieu.slice(1), uid: m ? m.uid : null, nom: m ? m.nom : null, depuis: serverTimestamp() } });
    toast("C'est noté.");
  };
}
function formulairePret(l) {
  const autres = S.membres.filter((m) => m.uid !== S.profil.uid).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const z = document.getElementById("formPret");
  z.innerHTML = `<form class="carte" id="fp"><b>À qui prêtez-vous ce livre ?</b>
    <label class="champ">Membre ou proche inscrit<select class="saisie" name="m"><option value="">— Quelqu'un d'autre —</option>${autres.map((m) => `<option value="${m.uid}">${esc(m.nom)} (${m.role === "proche" ? "proche" : "famille"})</option>`).join("")}</select></label>
    <div class="grille2"><label class="champ">Prénom<input class="saisie" name="nom"></label><label class="champ">E-mail (pour le rappel)<input class="saisie" name="email" type="email"></label></div>
    <div class="mini doux">Rappel automatique par e-mail au bout de ${RAPPEL_JOURS} jours.</div>
    <button class="btn plein" type="submit">Valider le prêt</button></form>`;
  z.querySelector("#fp").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const m = autres.find((x) => x.uid === f.m.value);
    const nom = m ? m.nom : f.nom.value.trim(); const email = m ? m.email : f.email.value.trim().toLowerCase();
    if (!nom) return toast("Indiquez à qui vous prêtez le livre.");
    if (email && !emailValide(email)) return toast("Adresse e-mail incorrecte.");
    await enregistrerPret(l, { uid: m ? m.uid : null, nom, email: email || null });
    toast("Prêt enregistré.");
  };
}
async function enregistrerPret(l, qui, demandeId) {
  const echeance = Timestamp.fromDate(new Date(Date.now() + RAPPEL_JOURS * 864e5));
  await updateDoc(doc(db, "books", l.id), { pret: { ...qui, depuis: serverTimestamp(), echeance, rappele: false, par: S.profil.nom, demandeId: demandeId || null }, sorti: deleteField() });
}
async function rendre_livre(l) {
  const p = l.pret || {};
  await addDoc(collection(db, "loans"), { livreId: l.id, titre: l.title, auteur: l.author || "", uid: p.uid || null, nom: p.nom || "", depuis: p.depuis || null, rendu: serverTimestamp(), rappele: !!p.rappele });
  await updateDoc(doc(db, "books", l.id), { pret: deleteField() }); toast("Retour enregistré. Merci !");
}
async function demanderEmprunt(l) {
  await addDoc(collection(db, "requests"), { livreId: l.id, titre: l.title, uid: S.profil.uid, nom: S.profil.nom, email: S.profil.email, statut: "en_attente", creeLe: serverTimestamp() });
  await addDoc(collection(db, "outbox"), { versRole: "famille", sujet: `Demande d'emprunt : ${l.title}`, texte: `${S.profil.nom} aimerait emprunter « ${l.title} » (${nomAuteur(l.author)}).\n\nPour répondre : ${APP_URL}#/prets`, envoye: false, creeLe: serverTimestamp() });
  toast("Demande envoyée à la famille.");
}

// ---------- couvertures ----------
const httpsImg = (u) => u ? u.replace(/^http:/, "https:").replace("&edge=curl", "") : null;
function titreProche(a, b) { const x = norm(a), y = norm(b); if (!x || !y) return false; return x === y || x.startsWith(y) || y.startsWith(x) || (y.length > 6 && x.includes(y)); }
function auteurProche(auteur, liste) { const nom = norm(nomCourt(auteur)); if (!nom || nom.startsWith("collectif")) return true; return norm((liste || []).join(" ")).includes(nom.split(" ").slice(-1)[0]); }
async function lireJson(url) {
  for (let essai = 0; essai < 3; essai++) {
    const r = await fetch(url);
    if (r.status === 429 || r.status >= 500) { await new Promise((res) => setTimeout(res, 1500 * (essai + 1))); continue; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }
  throw new Error("service saturé");
}
// ISBN-13 (978…) → ISBN-10, pour les images d'Amazon
function isbn10(i13) {
  const d = String(i13 || "").replace(/[^0-9X]/gi, "");
  if (d.length === 10) return d.toUpperCase();
  if (d.length !== 13 || !d.startsWith("978")) return null;
  const c = d.slice(3, 12); let s = 0; for (let k = 0; k < 9; k++) s += (10 - k) * Number(c[k]);
  const r = (11 - (s % 11)) % 11; return c + (r === 10 ? "X" : String(r));
}
// Vérifie qu'une adresse donne bien une image de couverture (et pas un pixel vide)
function imageValable(u, delai = 7000) {
  return new Promise((res) => { const i = new Image(); let fini = false; const fin = (v) => { if (!fini) { fini = true; res(v); } };
    i.onload = () => fin(i.naturalWidth > 40 && i.naturalHeight > 60); i.onerror = () => fin(false); setTimeout(() => fin(false), delai); i.referrerPolicy = "no-referrer"; i.src = u; });
}
// Rassemble les couvertures possibles d'un livre, dans plusieurs sources.
// strict : titre ET auteur doivent correspondre (recherche en série) ; sinon, le titre suffit (choix à la main).
async function candidatsCouverture(l, strict = true) {
  const titre = String(l.title).replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim(), nom = nomCourt(l.author);
  const avecAuteur = nom && !norm(nom).startsWith("collectif") && !norm(nom).startsWith("anonyme");
  const okAuteur = (liste) => !avecAuteur || auteurProche(l.author, liste) || !strict;
  const c = [], isbns = new Set(l.isbn ? [l.isbn] : []); let reponses = 0, panne = null;
  const ajoute = (url, source, extra = {}) => { if (url && !c.some((x) => x.url === url)) c.push({ url, source, ...extra }); };
  // 1. Google Livres
  for (const q of [`intitle:${titre}` + (avecAuteur ? ` inauthor:${nom}` : ""), `${titre} ${avecAuteur ? nom : ""}`.trim()]) {
    try {
      const j = await lireJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=20&printType=books`); reponses++;
      const vols = (j.items || []).map((i) => i.volumeInfo).filter((v) => v && titreProche(v.title, titre) && okAuteur(v.authors));
      vols.sort((a, b) => (b.language === "fr") - (a.language === "fr"));
      for (const v of vols) {
        const ids = v.industryIdentifiers || []; const i13 = (ids.find((x) => x.type === "ISBN_13") || ids.find((x) => x.type === "ISBN_10") || {}).identifier;
        if (i13) isbns.add(i13);
        if (v.imageLinks) ajoute(httpsImg(v.imageLinks.thumbnail || v.imageLinks.smallThumbnail), "Google Livres" + (v.publisher ? " · " + v.publisher : "") + (v.publishedDate ? " · " + v.publishedDate.slice(0, 4) : ""), { isbn: i13 });
      }
    } catch (e) { panne = e; }
  }
  // 2. Open Library (toutes éditions)
  try {
    const j = await lireJson(`https://openlibrary.org/search.json?title=${encodeURIComponent(titre)}${avecAuteur && strict ? "&author=" + encodeURIComponent(nom) : ""}&limit=10&fields=title,author_name,cover_i,isbn,language`); reponses++;
    const docs = (j.docs || []).filter((d) => titreProche(d.title, titre) && okAuteur(d.author_name));
    docs.sort((a, b) => ((b.language || []).includes("fre")) - ((a.language || []).includes("fre")));
    for (const d of docs) { if (d.cover_i) ajoute(`https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`, "Open Library"); (d.isbn || []).slice(0, 6).forEach((x) => isbns.add(x)); }
  } catch (e) { panne = e; }
  // 3. Couvertures par ISBN : Open Library et Amazon (éditions françaises souvent présentes)
  for (const x of [...isbns].slice(0, 8)) {
    const d10 = isbn10(x);
    if (d10) ajoute(`https://images-na.ssl-images-amazon.com/images/P/${d10}.08.LZZZZZZZ.jpg`, "Amazon · ISBN " + x, { isbn: x });
    ajoute(`https://covers.openlibrary.org/b/isbn/${x}-M.jpg?default=false`, "Open Library · ISBN " + x, { isbn: x });
  }
  // 4. Wikipédia (classiques, œuvres connues)
  try {
    const j = await lireJson(`https://fr.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=pageimages&piprop=thumbnail&pithumbsize=400&redirects=1&titles=${encodeURIComponent(titre)}`); reponses++;
    for (const pg of Object.values((j.query && j.query.pages) || {})) if (pg.thumbnail) ajoute(pg.thumbnail.source, "Wikipédia");
  } catch (e) { panne = e; }
  if (!reponses) throw panne || new Error("aucune réponse");
  return c;
}
async function chercherCouverture(l, autre = false) {
  const c = await candidatsCouverture(l, true);
  for (const x of c) {
    if (autre && x.url === l.couverture) continue;
    if (await imageValable(x.url)) return { couverture: x.url, couvertureSource: x.source, ...(x.isbn && !l.isbn ? { isbn: x.isbn } : {}), couvRecherche: 3 };
  }
  return null;
}
async function choisirCouverture(l, zone) {
  zone.innerHTML = '<div class="doux petit">Recherche dans Google Livres, Open Library, Amazon et Wikipédia…</div>';
  let c;
  try { c = await candidatsCouverture(l, false); } catch (e) { zone.innerHTML = `<div class="erreur">Les catalogues en ligne ne répondent pas (${esc(e.message)}).</div>`; return; }
  const ok = []; await Promise.all(c.slice(0, 30).map(async (x) => { if (await imageValable(x.url)) ok.push(x); }));
  ok.sort((a, b) => c.indexOf(a) - c.indexOf(b));
  const google = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${l.title} ${nomAuteur(l.author)} couverture livre`)}`;
  zone.innerHTML = (ok.length ? `<div class="petit doux">Touchez la bonne couverture (${ok.length} trouvée${ok.length > 1 ? "s" : ""}) :</div><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:10px">${ok.map((x, k) => `<button type="button" data-choix="${k}" style="border:1px solid #d8ccb4;border-radius:6px;background:#fff;padding:4px;cursor:pointer;display:flex;flex-direction:column;gap:4px;align-items:center"><img src="${esc(x.url)}" alt="" referrerpolicy="no-referrer" style="width:100%;aspect-ratio:2/3;object-fit:cover;border-radius:3px"><span style="font-size:10px;color:#5e5348;line-height:1.2">${esc(x.source)}</span></button>`).join("")}</div>`
    : `<div class="petit doux">Aucune couverture trouvée dans les catalogues en ligne.</div>`)
    + `<a class="btn" href="${esc(google)}" target="_blank" rel="noopener">Chercher sur Google Images ↗</a><div class="mini doux">Sur Google Images : ouvrez l'image, clic droit (ou appui long) → « Copier l'adresse de l'image », puis collez-la dans le champ ci-dessus. Ou enregistrez l'image et importez-la.</div>`;
  zone.querySelectorAll("[data-choix]").forEach((b) => (b.onclick = async () => { const x = ok[Number(b.dataset.choix)]; await updateDoc(doc(db, "books", l.id), { couverture: x.url, couvertureSource: x.source, couvertureRetiree: false, ...(x.isbn && !l.isbn ? { isbn: x.isbn } : {}) }); toast("Couverture enregistrée."); }));
}
// ---------- résumés ----------
function blocResume(l) {
  const long = l.resume.length > 420;
  return `<div style="display:flex;flex-direction:column;gap:6px"><p class="resume lettrine">${esc(long ? coupeResume(l.resume, 420) : l.resume)}</p>${long ? `<details><summary class="btn lien" style="display:inline-flex;cursor:pointer;min-height:36px">Lire la suite</summary><p class="resume" style="margin-top:6px">${esc(l.resume.slice(coupeResume(l.resume, 420).replace(/…$/, "").length).trim())}</p></details>` : ""}${l.resumeSource ? `<div class="mini doux" style="font-style:italic">Source : ${esc(l.resumeSource)}</div>` : ""}</div>`;
}
function texteBrut(h) { const d = document.createElement("div"); d.innerHTML = String(h || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n"); return d.textContent.replace(/\n{3,}/g, "\n\n").trim(); }
function coupeResume(t, n = 1500) { if (t.length <= n) return t; const c = t.slice(0, n); const i = Math.max(c.lastIndexOf(". "), c.lastIndexOf(".\n")); return (i > n * 0.6 ? c.slice(0, i + 1) : c.replace(/\s+\S*$/, "") + "…"); }
async function chercherResume(l) {
  const titre = String(l.title).replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim(), nom = nomCourt(l.author);
  const avecAuteur = nom && !norm(nom).startsWith("collectif") && !norm(nom).startsWith("anonyme");
  let reponses = 0;
  const requetes = [...(l.isbn ? [`isbn:${l.isbn}`] : []), `intitle:${titre}` + (avecAuteur ? ` inauthor:${nom}` : ""), `${titre} ${avecAuteur ? nom : ""}`.trim()];
  for (const q of requetes) {
    try {
      const j = await lireJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=20&printType=books`); reponses++;
      const vols = (j.items || []).map((i) => i.volumeInfo).filter((v) => v && v.description && texteBrut(v.description).length > 80 && (q.startsWith("isbn:") || (titreProche(v.title, titre) && (!avecAuteur || auteurProche(l.author, v.authors)))));
      vols.sort((a, b) => (b.language === "fr") - (a.language === "fr"));
      if (vols.length) return { resume: coupeResume(texteBrut(vols[0].description)), resumeSource: "Google Livres", resumeRecherche: 2 };
    } catch { /* source suivante */ }
  }
  // Wikipédia en français : l'article consacré au livre, s'il existe (romans connus, classiques)
  try {
    const j = await lireJson(`https://fr.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(`${titre} ${avecAuteur ? nom : ""}`.trim())}&gsrlimit=5&prop=extracts&exintro=1&explaintext=1&redirects=1`); reponses++;
    const nomN = norm(nom).split(" ").slice(-1)[0];
    const pages = Object.values((j.query && j.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
    for (const pg of pages) {
      const t = String(pg.extract || "").trim(), tp = String(pg.title || "").replace(/\s*\(.*?\)\s*$/, "");
      if (t.length > 120 && titreProche(tp, titre) && (!avecAuteur || norm(t).includes(nomN))) return { resume: coupeResume(t), resumeSource: "Wikipédia", resumeRecherche: 2 };
    }
  } catch { /* source suivante */ }
  try {
    const j = await lireJson(`https://openlibrary.org/search.json?title=${encodeURIComponent(titre)}${avecAuteur ? "&author=" + encodeURIComponent(nom) : ""}&limit=5&fields=key,title,author_name`); reponses++;
    for (const d of (j.docs || []).filter((d) => titreProche(d.title, titre)).slice(0, 3)) {
      const w = await lireJson(`https://openlibrary.org${d.key}.json`);
      const t = texteBrut(typeof w.description === "string" ? w.description : w.description && w.description.value);
      if (t && t.length > 80) return { resume: coupeResume(t), resumeSource: "Open Library", resumeRecherche: 2 };
    }
  } catch { /* rien */ }
  if (!reponses) throw new Error("aucune réponse des catalogues");
  return { resumeRecherche: 2 };
}
let resEnCours = false;
const sansResume = () => [...S.livres.values()].filter((l) => !l.resume && !l.toIdentify && (l.resumeRecherche || 0) < 2);
async function tousResumes() {
  if (resEnCours) { resEnCours = false; return; }
  const liste = sansResume(); resEnCours = true; let ok = 0, rien = 0, pannes = 0, i = 0;
  const b = document.getElementById("resumes"); if (b) b.textContent = "Arrêter la recherche";
  for (const l of liste) {
    if (!resEnCours) break; i++;
    try { const r = await chercherResume(l); await updateDoc(doc(db, "books", l.id), r); r.resume ? ok++ : rien++; }
    catch (e) { pannes++; if (pannes >= 8 && !ok && !rien) { S.resMsg = "Les catalogues en ligne ne répondent pas. Réessayez plus tard."; break; } }
    S.resMsg = `${i} / ${liste.length} traités · ${ok} résumés trouvés · ${rien} sans résultat${pannes ? ` · ${pannes} sans réponse` : ""}`;
    const z = document.getElementById("resEtat"); if (z) z.textContent = S.resMsg;
    await new Promise((res) => setTimeout(res, 400));
  }
  resEnCours = false;
  if (ok || rien) S.resMsg = `Terminé : ${ok} résumés trouvés, ${rien} livres sans résumé en ligne (vous pouvez l'écrire dans « Modifier la fiche »).`;
  const z = document.getElementById("resEtat"); if (z) z.textContent = S.resMsg;
  const bb = document.getElementById("resumes"); if (bb) bb.textContent = `Ajouter les résumés (${sansResume().length} livres)`;
}

let couvEnCours = false;
const sansCouverture = () => [...S.livres.values()].filter((l) => !l.couverture && !l.toIdentify && !l.couvertureRetiree && l.couvRecherche !== 3);
async function toutesCouvertures() {
  if (couvEnCours) { couvEnCours = false; return; }
  const liste = sansCouverture();
  const b = document.getElementById("couvs"); couvEnCours = true;
  let ok = 0, rien = 0, pannes = 0, i = 0, derniere = "";
  const etat = () => { S.couvMsg = `${i} / ${liste.length} traités · ${ok} couvertures trouvées · ${rien} sans résultat${pannes ? ` · ${pannes} sans réponse des catalogues (${derniere})` : ""}`; const z = document.getElementById("couvEtat"); if (z) z.textContent = S.couvMsg; };
  if (b) b.textContent = "Arrêter la recherche";
  for (const l of liste) {
    if (!couvEnCours) break;
    i++;
    try {
      const r = await chercherCouverture(l);
      if (r) { await updateDoc(doc(db, "books", l.id), r); ok++; } else { await updateDoc(doc(db, "books", l.id), { couvRecherche: 3 }); rien++; }
    } catch (e) { pannes++; derniere = e.message; if (pannes >= 8 && !ok && !rien) { S.couvMsg = `Les catalogues en ligne ne répondent pas (${derniere}). Réessayez plus tard.`; break; } }
    etat();
    await new Promise((res) => setTimeout(res, 400));
  }
  couvEnCours = false;
  if (ok || rien) S.couvMsg = `Terminé : ${ok} couvertures trouvées, ${rien} livres sans résultat${pannes ? `, ${pannes} à réessayer (pas de réponse)` : ""}. Les livres sans couverture gardent la couleur de leur tranche ; « Chercher la couverture » reste possible sur leur fiche.`;
  const z = document.getElementById("couvEtat"); if (z) z.textContent = S.couvMsg;
  const bb = document.getElementById("couvs"); if (bb) bb.textContent = `Chercher les couvertures (${sansCouverture().length} livres)`;
}

// ---------- plan ----------
function comptePlace(c) { let n = 0; for (const l of S.livres.values()) if (memePlace(l.place, c)) n++; return n; }
const compteEtagere = (p, e) => comptePlace({ porte: p, etagere: e });
function meuble() {
  const selPorte = S.lieu ? null : S.porte, selEt = S.etagere;
  return `<div class="meuble">${Object.entries(PLAN.portes).map(([p, n]) => `<div class="porte ${p === selPorte ? "sel" : ""}"><div class="nom">${p}</div><div class="bois">${Array.from({ length: n }, (_, i) => i + 1).map((e) => `<button class="etagere ${p === selPorte && e === selEt ? "on" : ""}" data-p="${p}" data-e="${e}" aria-label="Porte ${p}, étagère ${e}, ${compteEtagere(p, e)} livres"><span class="n">${e}</span><span class="c">${compteEtagere(p, e)}</span></button>`).join("")}</div></div>`).join("")}</div>`;
}
// Les autres lieux de la maison, sous le meuble. Les proches n'ont qu'une seule case, sans le détail des pièces.
const livresAilleurs = () => [...S.livres.values()].filter((l) => l.place && l.place.lieu);
function ailleurs() {
  const fam = estFamille(), nb = (n) => `${n} livre${n > 1 ? "s" : ""}`;
  const cases = fam ? lieuxMaison().map((x) => [x, x, comptePlace({ lieu: x })]) : livresAilleurs().length ? [["*", AILLEURS, livresAilleurs().length]] : [];
  if (!cases.length) return "";
  return `<div style="display:flex;flex-direction:column;gap:10px">${fam ? `<h2>${AILLEURS}</h2>` : ""}
    <div class="lieux">${cases.map(([v, t, n]) => `<button class="lieu ${S.lieu && norm(v) === norm(S.lieu) && (v === "*") === (S.lieu === "*") ? "on" : ""}" type="button" data-lieu="${esc(v)}"><span class="n">${esc(t)}</span><span class="c">${nb(n)}</span></button>`).join("")}</div>
    ${fam ? `<button class="btn pointille" type="button" id="plusLieu">+ Ajouter un lieu</button><form class="ligne" id="fLieu" hidden><input class="saisie" name="lieu" maxlength="40" placeholder="Grenier, bureau…" aria-label="Nom du nouveau lieu" autocomplete="off"><button class="btn" type="submit">OK</button></form>` : ""}</div>`;
}
function brancherEmplacements(suite) {
  $app.querySelectorAll(".etagere").forEach((b) => (b.onclick = () => { S.lieu = null; S.porte = b.dataset.p; S.etagere = Number(b.dataset.e); suite(); }));
  $app.querySelectorAll("[data-lieu]").forEach((b) => (b.onclick = () => { S.lieu = b.dataset.lieu; suite(); }));
  const pl = document.getElementById("plusLieu"), f = document.getElementById("fLieu"); if (!pl || !f) return;
  pl.onclick = () => { pl.hidden = true; f.hidden = false; f.lieu.focus(); };
  f.onsubmit = (e) => { e.preventDefault(); const n = nomPropre(f.lieu.value); if (!n) return; f.lieu.value = ""; f.lieu.blur(); S.lieuxAjoutes.push(n); S.lieu = n; suite(); };
}
function vuePlan() {
  nav("plan");
  const ici = (S.lieu === "*" ? livresAilleurs() : [...S.livres.values()].filter((l) => memePlace(l.place, cible()))).sort((a, b) => a.title.localeCompare(b.title, "fr"));
  const aRanger = [...S.livres.values()].filter((l) => !l.place).length;
  $app.innerHTML = `<header class="entete"><div class="surtitre">Plan de la maison</div><h1>La ${esc(PLAN.meuble.toLowerCase())}</h1></header>
  <div class="contenu" style="padding-top:0"><p class="doux" style="margin:0">Touchez une étagère${estFamille() ? " ou un lieu" : ""} pour voir ses livres. Le chiffre indique le nombre de livres.</p>
  ${meuble()}
  ${ailleurs()}
  ${estFamille() && aRanger ? `<a class="btn pointille" href="#/ranger?${lienCible()}">${aRanger} livre${aRanger > 1 ? "s" : ""} à ranger · ${S.lieu ? "Ranger ici" : "Ranger cette étagère"}</a>` : ""}
  ${estFamille() ? `<a class="btn plein" href="#/serie?${lienCible()}">Ranger en série en scannant</a>` : ""}
  <section class="carte"><div class="ligne ecart"><h2>${S.lieu === "*" ? AILLEURS : esc(placeTitre(cible()))}</h2><span class="petit doux">${ici.length} livre${ici.length > 1 ? "s" : ""}</span></div>
  ${ici.length ? ici.map((l) => `<a class="rang" href="#/livre/${l.id}"><div class="vignette" style="background:${esc(fond(l))}"></div><div class="info"><b>${esc(l.title)}</b><span class="mini doux">${esc(nomAuteur(l.author))}</span></div><span class="mini doux">${l.pret ? "Prêté" : ""}</span></a>`).join("") : `<div class="doux petit">Aucun livre rangé ici pour l'instant.</div>`}
  </section></div>`;
  brancherEmplacements(vuePlan);
}

// ---------- ranger une étagère ----------
function vueRanger(r) {
  nav("plan");
  const livreSeul = r.p.get("livre");
  choisirCible(r.p);
  const q = norm(S.rangerQ);
  const ici = [...S.livres.values()].filter((l) => memePlace(l.place, cible())).sort((a, b) => a.title.localeCompare(b.title, "fr"));
  let candidats;
  if (livreSeul && S.livres.get(livreSeul)) candidats = [S.livres.get(livreSeul)];
  else candidats = [...S.livres.values()].filter((l) => !l.place && (!q || norm(l.title + " " + l.author + " " + (l.colorName || "")).includes(q))).sort(triLivres);
  const total = [...S.livres.values()].filter((l) => !l.place).length;
  $app.innerHTML = `<header class="entete"><div class="surtitre">${livreSeul ? "Ranger un livre" : S.lieu ? "Ranger un lieu" : "Ranger une étagère"}</div><h1>${esc(placeTitre(cible()))}</h1></header>
  <div class="contenu" style="padding-top:0">
  <p class="doux" style="margin:0">${livreSeul ? "Choisissez une étagère du meuble, ou un autre lieu de la maison." : "1. Choisissez l'étagère ou le lieu. 2. Touchez chaque livre qui s'y trouve."}</p>
  ${livreSeul ? "" : `<a class="btn plein" href="#/serie?${lienCible()}">Plus rapide : scanner les livres ${S.lieu ? "de ce lieu" : "de cette étagère"}</a>`}
  ${meuble()}
  ${ailleurs()}
  ${livreSeul ? `<div class="carte"><b>Où ranger « ${esc(candidats[0] ? candidats[0].title : "")} » ?</b><div class="petit doux">Choisissez l'emplacement ci-dessus, puis validez.</div><button class="btn plein" id="ok1">Ranger ici (${esc(placeCourte(cible()))})</button><a class="btn lien" href="#/livre/${esc(livreSeul)}">Annuler</a></div>`
    : `<section class="carte"><div class="ligne ecart"><h2>${S.lieu ? "Déjà dans ce lieu" : "Déjà sur cette étagère"}</h2><span class="petit doux">${ici.length}</span></div>
      ${ici.length ? ici.map((l) => `<div class="rang"><div class="vignette" style="background:${esc(fond(l))}"></div><div class="info"><b>${esc(l.title)}</b><span class="mini doux">${esc(nomAuteur(l.author))}</span></div><button class="btn" style="min-height:40px" data-retirer="${l.id}">Retirer</button></div>`).join("") : `<div class="doux petit">Rien pour l'instant.</div>`}</section>
    <section class="carte"><div class="ligne ecart"><h2>À ranger</h2><span class="petit doux">${total} restant${total > 1 ? "s" : ""}</span></div>
      <label class="recherche">${svg(ico.loupe, 20, "#5e5348")}<input id="rq" type="search" placeholder="Titre, auteur, couleur de tranche…" aria-label="Filtrer les livres à ranger" value="${esc(S.rangerQ)}"></label>
      <div id="candR" style="display:flex;flex-direction:column;gap:8px">${candidats.slice(0, 80).map((l) => `<button class="rang" data-placer="${l.id}"><div class="vignette" style="background:${esc(fond(l))}"></div><div class="info"><b>${esc(l.title)}</b><span class="mini doux">${esc(nomAuteur(l.author))}${l.colorName ? " · tranche " + esc(l.colorName.toLowerCase()) : ""}${l.photo ? " · photo " + esc(l.photo) : ""}</span></div><span style="font-weight:700;color:#8e2a23">+ ${esc(placeCourte(cible()))}</span></button>`).join("")}
      ${candidats.length > 80 ? `<div class="mini doux">${candidats.length - 80} autres : affinez la recherche.</div>` : ""}
      ${!candidats.length ? `<div class="doux petit">${total ? "Aucun livre ne correspond." : "Tous les livres sont rangés. Bravo !"}</div>` : ""}</div></section>`}
  </div>`;
  // l'adresse suit l'emplacement choisi : une mise à jour des données ne ramène pas à l'étagère de départ
  brancherEmplacements(() => { const q3 = (livreSeul ? `livre=${encodeURIComponent(livreSeul)}&` : "") + lienCible(); history.replaceState(null, "", `${location.pathname}#/ranger?${q3}`); vueRanger({ p: new URLSearchParams(q3) }); });
  const ok1 = document.getElementById("ok1");
  if (ok1) ok1.onclick = async () => { const c = cible(); await updateDoc(doc(db, "books", livreSeul), majPlace(S.livres.get(livreSeul), c)); toast(c.lieu ? `Rangé : ${c.lieu}.` : `Rangé en ${placeCourte(c)}.`); aller("#/livre/" + livreSeul); };
  $app.querySelectorAll("[data-placer]").forEach((b) => (b.onclick = async () => { b.disabled = true; await updateDoc(doc(db, "books", b.dataset.placer), majPlace(S.livres.get(b.dataset.placer), cible())); }));
  $app.querySelectorAll("[data-retirer]").forEach((b) => (b.onclick = async () => { b.disabled = true; await updateDoc(doc(db, "books", b.dataset.retirer), { place: null }); }));
  const rq = document.getElementById("rq");
  if (rq) rq.oninput = () => {
    S.rangerQ = rq.value; const q2 = norm(S.rangerQ);
    const c = [...S.livres.values()].filter((l) => !l.place && (!q2 || norm(l.title + " " + l.author + " " + (l.colorName || "")).includes(q2))).sort(triLivres);
    const z = document.getElementById("candR"); if (!z) return;
    z.innerHTML = c.slice(0, 80).map((l) => `<button class="rang" data-placer="${l.id}"><div class="vignette" style="background:${esc(fond(l))}"></div><div class="info"><b>${esc(l.title)}</b><span class="mini doux">${esc(nomAuteur(l.author))}${l.colorName ? " · tranche " + esc(l.colorName.toLowerCase()) : ""}${l.photo ? " · photo " + esc(l.photo) : ""}</span></div><span style="color:#8e2a23">+ ${esc(placeCourte(cible()))}</span></button>`).join("") + (c.length > 80 ? `<div class="mini doux">${c.length - 80} autres : affinez la recherche.</div>` : "") + (!c.length ? `<div class="doux petit">Aucun livre ne correspond.</div>` : "");
    z.querySelectorAll("[data-placer]").forEach((b) => (b.onclick = async () => { b.disabled = true; await updateDoc(doc(db, "books", b.dataset.placer), majPlace(S.livres.get(b.dataset.placer), cible())); }));
  };
}

// ---------- scanner ----------
let lecteur = null;
async function arreterScan() { if (lecteur) { try { await lecteur.stop(); } catch { /* déjà arrêté */ } try { lecteur.clear(); } catch { /* rien */ } lecteur = null; } }
window.addEventListener("hashchange", () => { arreterScan(); });
function vueScan() {
  nav("scan");
  $app.innerHTML = `<header class="entete"><div class="surtitre">Code-barres</div><h1>Scanner un livre</h1>
    <div class="onglets" role="group" aria-label="Mode">${[["verifier", "On l'a déjà ?"], ["ajouter", "Ajouter un livre"]].map(([k, t]) => `<button data-mode="${k}" class="${S.scanMode === k ? "on" : ""}">${t}</button>`).join("")}</div></header>
  <div class="contenu" style="padding-top:0">
    <div class="viseur" id="viseur"><div><p>La caméra sert à lire le code-barres (ISBN) au dos du livre.</p><button class="btn plein" id="cam">Activer la caméra</button></div></div>
    <form class="ligne" id="fi"><input class="saisie" name="isbn" inputmode="numeric" placeholder="Ou tapez l'ISBN (13 chiffres)" aria-label="ISBN"><button class="btn" type="submit">OK</button></form>
    <div id="res"></div>
    <details class="carte"><summary style="font-weight:700;cursor:pointer">Pas de code-barres ? Saisir à la main</summary><form id="fm" style="display:flex;flex-direction:column;gap:10px;margin-top:10px">
      <label class="champ">Titre<input class="saisie" name="title" required></label><label class="champ">Auteur (Nom, Prénom)<input class="saisie" name="author"></label>
      <label class="champ">Année<input class="saisie" name="year"></label><button class="btn plein" type="submit">${S.scanMode === "ajouter" ? "Ajouter à notre bibliothèque" : "Vérifier"}</button></form></details>
  </div>`;
  $app.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { S.scanMode = b.dataset.mode; arreterScan(); vueScan(); if (S.scanRes) afficherRes(S.scanRes); }));
  document.getElementById("cam").onclick = demarrerCam;
  document.getElementById("fi").onsubmit = (e) => { e.preventDefault(); chercherIsbn(e.target.isbn.value); };
  document.getElementById("fm").onsubmit = (e) => { e.preventDefault(); const f = e.target; afficherRes({ title: f.title.value.trim(), author: f.author.value.trim(), year: f.year.value.trim() || null, isbn: null, couverture: null }); };
  if (S.scanRes) afficherRes(S.scanRes);
}
async function demarrerCam() {
  if (!window.Html5Qrcode) return toast("Le lecteur de code-barres n'est pas encore chargé. Réessayez.");
  const v = document.getElementById("viseur"); v.innerHTML = '<div id="lecteur" style="width:100%"></div>';
  lecteur = new window.Html5Qrcode("lecteur", { formatsToSupport: [window.Html5QrcodeSupportedFormats.EAN_13], verbose: false });
  try {
    await lecteur.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 260, height: 120 } }, async (txt) => { await arreterScan(); document.getElementById("viseur").innerHTML = `<div><p>Code lu : ${esc(txt)}</p><button class="btn plein" id="cam">Scanner un autre livre</button></div>`; document.getElementById("cam").onclick = demarrerCam; chercherIsbn(txt); });
  } catch (e) { v.innerHTML = `<div class="erreur">Caméra indisponible : autorisez-la dans le navigateur, ou tapez l'ISBN.</div>`; }
}
async function chercherIsbn(brut) {
  const isbn = String(brut).replace(/[^0-9Xx]/g, "");
  if (isbn.length !== 10 && isbn.length !== 13) return toast("Un ISBN compte 10 ou 13 chiffres.");
  document.getElementById("res").innerHTML = `<div class="carte doux">Recherche du livre…</div>`;
  const info = await infoIsbn(isbn);
  if (!document.getElementById("res")) return;
  if (!info.title) { document.getElementById("res").innerHTML = `<div class="carte"><b>Livre non trouvé dans les catalogues en ligne.</b><div class="petit doux">Utilisez la saisie à la main ci-dessous.</div></div>`; return; }
  afficherRes(info);
}
async function infoIsbn(isbn) {
  let info = { isbn, title: "", author: "", year: null, couverture: null };
  try {
    const r = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`); const j = await r.json();
    const v = j.items && j.items[0] && j.items[0].volumeInfo;
    if (v) { info.title = v.title + (v.subtitle ? " : " + v.subtitle : ""); const a = (v.authors || [])[0] || ""; const p = a.split(" "); info.author = p.length > 1 ? p.slice(-1)[0] + ", " + p.slice(0, -1).join(" ") : a; info.year = (v.publishedDate || "").slice(0, 4) || null; }
  } catch { /* on tente Open Library */ }
  if (!info.title) {
    try { const r = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`); const j = await r.json(); const v = j["ISBN:" + isbn]; if (v) { info.title = v.title; const a = (v.authors || [])[0]; if (a) { const p = a.name.split(" "); info.author = p.length > 1 ? p.slice(-1)[0] + ", " + p.slice(0, -1).join(" ") : a.name; } info.year = (v.publish_date || "").match(/\d{4}/)?.[0] || null; } } catch { /* rien */ }
  }
  info.couverture = `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`;
  return info;
}
function trouverExistant(info) {
  const t = norm(info.title), a = norm(nomCourt(info.author));
  for (const l of S.livres.values()) {
    if (info.isbn && l.isbn === info.isbn) return l;
    const lt = norm(l.title);
    if (t && (lt === t || (t.length > 5 && (lt.startsWith(t) || t.startsWith(lt)))) && (!a || norm(nomCourt(l.author)) === a || !l.author)) return l;
  }
  return null;
}
function afficherRes(info) {
  S.scanRes = info;
  const deja = trouverExistant(info);
  const z = document.getElementById("res"); if (!z) return;
  const tete = `<div class="ligne" style="gap:12px"><div style="width:46px;height:68px;border-radius:3px;background:#1f2a33;flex:none;overflow:hidden">${info.couverture ? `<img src="${esc(info.couverture)}" alt="" style="width:100%;height:100%;object-fit:cover" onerror="this.remove()">` : ""}</div><div><b style="font-size:17px">${esc(info.title)}</b><div class="petit doux">${esc(nomAuteur(info.author))}${info.year ? " · " + esc(info.year) : ""}</div></div></div>`;
  if (deja) {
    z.innerHTML = `<section class="carte">${tete}<div style="background:#f3e3c8;border-radius:10px;padding:10px 12px"><b>On l'a déjà !</b> ${esc(placeLongue(deja))}</div><div class="grille2"><a class="btn plein" href="#/livre/${deja.id}">Voir la fiche</a>${S.scanMode === "ajouter" ? `<button class="btn" id="double">Ajouter un exemplaire</button>` : `<a class="btn" href="#/moi">Mes envies</a>`}</div></section>`;
    const d = document.getElementById("double"); if (d) d.onclick = async () => { await updateDoc(doc(db, "books", deja.id), { copies: (Number(deja.copies) || 1) + 1, ...(info.isbn && !deja.isbn ? { isbn: info.isbn } : {}) }); toast("Exemplaire ajouté."); };
    return;
  }
  if (S.scanMode === "verifier") {
    const em = empruntParInfo(info);
    z.innerHTML = `<section class="carte">${tete}<div style="background:#dfe8df;border-radius:10px;padding:10px 12px"><b>Pas encore chez nous.</b>${em ? `<br>Mais on nous l'a prêté : ${esc(qui_emprunt(em))}, ${esc(periodeEmprunt(em))}.` : ""}</div><div class="grille2"><button class="btn plein" id="env">Ajouter à mes envies</button><button class="btn" id="ajt">L'ajouter à notre bibliothèque</button></div><button class="btn" id="onprete">On nous le prête</button><div id="formEmpScan"></div></section>`;
    document.getElementById("onprete").onclick = () => formulaireEmprunt(document.getElementById("formEmpScan"), { titre: info.title, auteur: info.author, isbn: String(info.isbn || "").replace(/[^0-9X]/gi, "") || null }, () => aller("#/prets"));
    document.getElementById("env").onclick = async () => { await addDoc(collection(db, "users", S.profil.uid, "wishes"), { titre: info.title, auteur: info.author, isbn: info.isbn || null, creeLe: serverTimestamp() }); await chargerLectures(S.profil.uid); toast("Ajouté à vos envies."); };
    document.getElementById("ajt").onclick = () => { S.scanMode = "ajouter"; vueScan(); };
    return;
  }
  const opts = Object.entries(PLAN.portes).flatMap(([p, n]) => Array.from({ length: n }, (_, i) => `${p}-${i + 1}`));
  z.innerHTML = `<section class="carte">${tete}<label class="champ">Emplacement<select class="saisie" id="emp"><option value="">À ranger plus tard</option><optgroup label="${esc(PLAN.meuble)}">${opts.map((o) => `<option value="m:${o}" ${!S.lieu && o === placeCourte(cible()) ? "selected" : ""}>${o}</option>`).join("")}</optgroup><optgroup label="${AILLEURS}">${lieuxMaison().map((x) => `<option value="l:${esc(x)}" ${S.lieu && norm(S.lieu) === norm(x) ? "selected" : ""}>${esc(x)}</option>`).join("")}</optgroup></select></label><button class="btn plein" id="ajouter">Ajouter à notre bibliothèque</button></section>`;
  document.getElementById("ajouter").onclick = async () => {
    const v = document.getElementById("emp").value; const [p, e] = v.startsWith("m:") ? v.slice(2).split("-") : [];
    const ref = await addDoc(collection(db, "books"), { title: info.title, author: info.author || "", year: info.year || null, isbn: info.isbn || null, couverture: info.isbn ? info.couverture : null, copies: 1, color: null, colorName: null, place: p ? { porte: p, etagere: Number(e) } : v ? { lieu: v.slice(2) } : null, confirmTitle: false, confirmYear: false, toIdentify: false, ajoutePar: S.profil.nom, creeLe: serverTimestamp() });
    S.scanRes = null; toast("Livre ajouté à notre bibliothèque."); aller("#/livre/" + ref.id);
  };
}

// ---------- prêts ----------
function vuePrets() {
  nav("prets");
  const fam = estFamille();
  const pretes = [...S.livres.values()].filter((l) => l.pret).sort((a, b) => (a.pret.echeance?.seconds || 0) - (b.pret.echeance?.seconds || 0));
  if (!fam) {
    const chezMoi = pretes.filter((l) => l.pret.uid === S.profil.uid);
    $app.innerHTML = `<header class="entete"><div class="surtitre">Mes emprunts</div><h1>Livres empruntés</h1></header><div class="contenu" style="padding-top:0">
      <h2>Demandes en attente</h2>${S.demandes.filter((d) => d.statut === "en_attente").map((d) => `<div class="carte"><b>${esc(d.titre)}</b><div class="mini doux">Demandé le ${esc(dateFr(d.creeLe))}</div></div>`).join("") || '<div class="doux petit">Aucune.</div>'}
      <h2>Chez moi</h2>${chezMoi.map((l) => `<a class="carte" href="#/livre/${l.id}" style="color:#2b2420"><b>${esc(l.title)}</b><div class="mini doux">Depuis le ${esc(dateFr(l.pret.depuis))} · à rendre vers le ${esc(dateFr(l.pret.echeance))}</div></a>`).join("") || '<div class="doux petit">Aucun livre emprunté pour l\'instant.</div>'}
      <a class="btn plein" href="#/catalogue">Parcourir notre bibliothèque</a></div>`;
    return;
  }
  const att = S.demandes.filter((d) => d.statut === "en_attente");
  $app.innerHTML = `<header class="entete"><div class="surtitre">Les livres qui voyagent</div><h1>Prêts et demandes</h1></header><div class="contenu" style="padding-top:0">
    <h2>Demande${att.length > 1 ? "s" : ""} à valider</h2>
    ${att.map((d) => { const l = S.livres.get(d.livreId); return `<section class="carte"><div><b>${esc(d.nom)}</b> aimerait emprunter <b>${esc(d.titre)}</b>.</div><div class="mini doux">Reçue le ${esc(dateFr(d.creeLe))}${l ? " · " + esc(placeLongue(l)) : ""}${l && l.pret ? " · actuellement prêté" : ""}</div><div class="grille2"><button class="btn plein" data-ok="${d.id}" ${!l || l.pret ? "disabled" : ""}>Accepter</button><button class="btn" data-non="${d.id}">Refuser</button></div></section>`; }).join("") || '<div class="doux petit">Aucune demande en attente.</div>'}
    <h2 style="margin-top:6px">Livres prêtés</h2>
    ${pretes.map((l) => `<section class="carte"><div class="ligne ecart" style="align-items:flex-start"><div><b>${esc(l.title)}</b><div class="petit doux">${esc(nomAuteur(l.author))} · prêté à ${esc(l.pret.nom)}</div></div>${l.pret.rappele ? '<span class="badge pret">Rappel envoyé</span>' : ""}</div><div class="mini doux">Depuis le ${esc(dateFr(l.pret.depuis))} · rappel le ${esc(dateFr(l.pret.echeance))}${l.pret.email ? "" : " · pas d'e-mail, pas de rappel"}</div><button class="btn" data-rendu="${l.id}">Marquer comme rendu</button></section>`).join("") || '<div class="doux petit">Aucun livre prêté.</div>'}
    <h2 style="margin-top:6px">Qu'on nous a prêtés</h2>
    <button class="btn plein" id="ajEmp">+ Un livre qu'on nous prête</button><div id="formEmp"></div>
    ${(() => { const cours = S.empruntes.filter((e) => !e.renduLe).sort((a, b) => (msDe(a.retour) || 9e15) - (msDe(b.retour) || 9e15)), rendus = S.empruntes.filter((e) => e.renduLe).sort((a, b) => msDe(b.renduLe) - msDe(a.renduLe));
      const carte = (e) => { const retard = !e.renduLe && e.retour && msDe(e.retour) < Date.now(); return `<section class="carte" data-emp="${e.id}"><div class="ligne ecart" style="align-items:flex-start"><div class="ligne" style="gap:12px;align-items:flex-start">${e.couverture ? `<img src="${esc(e.couverture)}" alt="" style="width:52px;height:78px;object-fit:cover;border-radius:3px;flex:none" onerror="this.remove()">` : ""}<div><b>${esc(e.titre)}</b><div class="petit doux">${e.auteur ? esc(nomAuteur(e.auteur)) + " · " : ""}${esc(qui_emprunt(e))}</div></div></div>${retard ? '<span class="badge pret">À rendre</span>' : e.lu ? '<span class="badge">Lu</span>' : ""}</div><div class="mini doux">${esc(periodeEmprunt(e))}${e.note ? " · " + "★".repeat(e.note) : ""}</div>${e.avis ? `<div class="petit" style="font-style:italic">${esc(e.avis)}</div>` : ""}${e.resume ? `<details><summary class="petit" style="cursor:pointer;min-height:30px">Résumé</summary><div class="petit" style="text-align:justify">${esc(e.resume)}</div>${e.resumeSource ? `<div class="mini doux">Source : ${esc(e.resumeSource)}</div>` : ""}</details>` : ""}${dansMesEnvies(e) ? '<div class="mini" style="color:#3e5a3a">Dans mes envies ✓</div>' : `<button class="btn" data-envemp="${e.id}">J'aimerais l'avoir dans notre bibliothèque</button>`}<div class="grille2">${e.renduLe ? "" : `<button class="btn" data-renduemp="${e.id}">Rendu aujourd'hui</button>`}<button class="btn" data-modemp="${e.id}">Modifier</button></div><div id="z_${e.id}"></div></section>`; };
      return (cours.map(carte).join("") || '<div class="doux petit">Aucun livre emprunté en ce moment.</div>') + (rendus.length ? `<details class="carte"><summary style="font-weight:700;cursor:pointer;min-height:30px">Déjà rendus (${rendus.length})</summary>${rendus.map(carte).join("")}</details>` : ""); })()}
    <a class="btn pointille" href="#/admin">+ Inviter un proche</a></div>`;
  document.getElementById("ajEmp").onclick = () => formulaireEmprunt(document.getElementById("formEmp"));
  $app.querySelectorAll("[data-envemp]").forEach((b) => (b.onclick = async () => { b.disabled = true; const e = S.empruntes.find((x) => x.id === b.dataset.envemp); await addDoc(collection(db, "users", S.profil.uid, "wishes"), { titre: e.titre, auteur: e.auteur || "", isbn: e.isbn || null, note: `Prêté par ${e.preteur}`, creeLe: serverTimestamp() }); await chargerLectures(S.profil.uid); toast("Ajouté à vos envies."); }));
  $app.querySelectorAll("[data-renduemp]").forEach((b) => (b.onclick = async () => { b.disabled = true; await updateDoc(doc(db, "borrowed", b.dataset.renduemp), { renduLe: serverTimestamp() }); toast("Noté comme rendu."); }));
  $app.querySelectorAll("[data-modemp]").forEach((b) => (b.onclick = () => formulaireEmprunt(document.getElementById("z_" + b.dataset.modemp), S.empruntes.find((x) => x.id === b.dataset.modemp))));
  $app.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; const d = S.demandes.find((x) => x.id === b.dataset.ok); const l = S.livres.get(d.livreId);
    await enregistrerPret(l, { uid: d.uid, nom: d.nom, email: d.email || null }, d.id);
    await updateDoc(doc(db, "requests", d.id), { statut: "acceptee", traiteePar: S.profil.nom, traiteeLe: serverTimestamp() });
    if (d.email) await addDoc(collection(db, "outbox"), { vers: d.email, sujet: `Demande acceptée : ${d.titre}`, texte: `Bonne nouvelle ${d.nom} : votre demande pour « ${d.titre} » est acceptée par ${S.profil.nom}. Il ne reste plus qu'à convenir de la remise du livre.\n\n${APP_URL}`, envoye: false, creeLe: serverTimestamp() });
    toast("Prêt accepté.");
  }));
  $app.querySelectorAll("[data-non]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; const d = S.demandes.find((x) => x.id === b.dataset.non);
    await updateDoc(doc(db, "requests", d.id), { statut: "refusee", traiteePar: S.profil.nom, traiteeLe: serverTimestamp() });
    if (d.email) await addDoc(collection(db, "outbox"), { vers: d.email, sujet: `Votre demande : ${d.titre}`, texte: `Bonjour ${d.nom}, « ${d.titre} » n'est pas disponible pour le moment. N'hésitez pas à en demander un autre !\n\n${APP_URL}`, envoye: false, creeLe: serverTimestamp() });
    toast("Demande refusée.");
  }));
  $app.querySelectorAll("[data-rendu]").forEach((b) => (b.onclick = () => rendre_livre(S.livres.get(b.dataset.rendu))));
}

// ---------- moi : lectures, envies ----------
function vueMoi() {
  nav("moi");
  const fam = estFamille();
  if (!fam) {
    $app.innerHTML = `<header class="entete"><div class="ligne"><div class="avatar">${esc((S.profil.nom || "?")[0].toUpperCase())}</div><div><h1 style="font-size:24px">${esc(S.profil.nom)}</h1><div class="petit doux">Proche · ${esc(S.profil.email)}</div></div></div></header>
    <div class="contenu"><a class="btn" href="#/prets">Mes emprunts</a><button class="btn" id="dec">Se déconnecter</button></div>`;
    document.getElementById("dec").onclick = () => signOut(auth); return;
  }
  const famille = S.membres.filter((m) => m.role !== "proche").sort((a, b) => (a.uid === S.profil.uid ? -1 : b.uid === S.profil.uid ? 1 : a.nom.localeCompare(b.nom, "fr")));
  const qui = S.vueMembre || S.profil.uid; const soi = qui === S.profil.uid;
  if (!S.lectures[qui]) { chargerLectures(qui); }
  const lect = S.lectures[qui] || {};
  const envies = soi ? S.envies : (S["envies_" + qui] || []);
  const onglets = [["en_cours", "En cours"], ["lu", "Lus"], ["a_lire", "À lire"], ["envies", "Envies"]];
  let corps;
  if (S.ongletMoi === "envies") {
    corps = envies.map((e) => `<div class="carte" style="flex-direction:row;align-items:center"><div style="flex:1"><b>${esc(e.titre)}</b><div class="mini doux">${esc(nomAuteur(e.auteur))}</div></div>${soi ? `<button class="btn" style="min-height:40px" data-env="${e.id}" aria-label="Retirer ${esc(e.titre)} des envies">Retirer</button>` : ""}</div>`).join("") || '<div class="doux petit">Aucune envie pour l\'instant.</div>';
    if (soi) corps += `<form class="carte" id="fe"><b>Ajouter une envie</b><div class="grille2"><input class="saisie" name="titre" placeholder="Titre" aria-label="Titre" required><input class="saisie" name="auteur" placeholder="Auteur" aria-label="Auteur"></div><button class="btn plein" type="submit">Ajouter</button></form>`;
  } else {
    const ids = Object.entries(lect).filter(([, s]) => s === S.ongletMoi).map(([id]) => id);
    corps = ids.map((id) => S.livres.get(id)).filter(Boolean).map((l) => `<a class="carte" href="#/livre/${l.id}" style="flex-direction:row;align-items:center;color:#2b2420"><div class="vignette" style="background:${esc(fond(l))}"></div><div style="flex:1;min-width:0"><b>${esc(l.title)}</b><div class="mini doux">${esc(nomAuteur(l.author))} · ${esc(place(l))}</div></div></a>`).join("") || '<div class="doux petit">Rien dans cette liste. Utilisez les boutons Lu / En cours / À lire sur la fiche d\'un livre.</div>';
  }
  $app.innerHTML = `<header class="entete"><div class="ligne"><div class="avatar" style="width:52px;height:52px;font-size:20px">${esc((S.profil.nom || "?")[0].toUpperCase())}</div><div><h1 style="font-size:24px">${esc(S.profil.nom)}</h1><div class="petit doux">Famille${estAdmin() ? " · administrateur" : ""}</div></div></div>
    <div class="puces">${famille.map((m) => `<button class="puce ${m.uid === qui ? "on" : ""}" data-qui="${m.uid}">${esc(m.nom)}</button>`).join("")}</div>
    <div class="onglets" role="tablist" aria-label="Listes">${onglets.map(([k, t]) => `<button role="tab" aria-selected="${S.ongletMoi === k}" class="${S.ongletMoi === k ? "on" : ""}" data-ong="${k}">${t}</button>`).join("")}</div></header>
  <div class="contenu" style="padding-top:0">${corps}
    <a class="btn pointille" href="#/scan">+ Ajouter un livre (scan ou saisie)</a>
    <div style="border-top:1px solid #d8ccb4;padding-top:14px;display:flex;flex-direction:column;gap:8px"><div class="mini surtitre">Réglages</div>
    <div class="ligne" style="flex-wrap:wrap;gap:10px"><span style="font-style:italic">Mon signet</span>${SIGNETS.map(([c, n]) => `<button type="button" data-sig="${c}" aria-label="Signet ${n}" aria-pressed="${maCouleur() === c}" style="width:44px;height:44px;border:0;background:none;padding:0;display:flex;align-items:flex-start;justify-content:center;cursor:pointer;${maCouleur() === c ? "outline:2px solid #2b2420;outline-offset:-2px" : ""}"><span class="signet" style="background:${c};width:16px;height:36px"></span></button>`).join("")}</div>
    <a class="btn plein" href="#/lectures">Cocher mes lectures et noter en série</a>
    <a class="btn" href="#/stats">Statistiques de la bibliothèque</a>
    <div class="grille2"><a class="btn" href="#/admin">${estAdmin() ? "Administration" : "Inviter un proche"}</a><button class="btn" id="dec">Se déconnecter</button></div></div></div>`;
  $app.querySelectorAll("[data-qui]").forEach((b) => (b.onclick = () => { S.vueMembre = b.dataset.qui; vueMoi(); }));
  $app.querySelectorAll("[data-ong]").forEach((b) => (b.onclick = () => { S.ongletMoi = b.dataset.ong; vueMoi(); }));
  $app.querySelectorAll("[data-env]").forEach((b) => (b.onclick = async () => { await deleteDoc(doc(db, "users", S.profil.uid, "wishes", b.dataset.env)); await chargerLectures(S.profil.uid); }));
  const fe = document.getElementById("fe"); if (fe) fe.onsubmit = async (e) => { e.preventDefault(); await addDoc(collection(db, "users", S.profil.uid, "wishes"), { titre: fe.titre.value.trim(), auteur: fe.auteur.value.trim(), isbn: null, creeLe: serverTimestamp() }); await chargerLectures(S.profil.uid); };
  $app.querySelectorAll("[data-sig]").forEach((b) => (b.onclick = async () => { try { await updateDoc(doc(db, "users", S.profil.uid), { signet: b.dataset.sig }); S.profil.signet = b.dataset.sig; toast("Signet choisi."); } catch (e) { toast("Non enregistré : " + e.message); } }));
  document.getElementById("dec").onclick = () => signOut(auth);
}

// ---------- administration ----------
async function vueAdmin() {
  nav("moi");
  const premier = S.dernierVue !== "admin"; S.dernierVue = "admin";
  const admin = estAdmin();
  $app.innerHTML = `<header class="entete"><div class="surtitre">Réglages</div><h1>${admin ? "Administration" : "Inviter un proche"}</h1></header>
  <div class="contenu" style="padding-top:0">
    <form class="carte" id="fi"><h2>Inviter quelqu'un</h2>
      <div class="grille2"><label class="champ">Prénom<input class="saisie" name="nom" required></label><label class="champ">E-mail<input class="saisie" name="email" type="email" required></label></div>
      ${admin ? `<label class="champ">Rôle<select class="saisie" name="role"><option value="proche">Proche (consulte et emprunte)</option><option value="famille">Famille (gère la bibliothèque)</option></select></label>` : `<input type="hidden" name="role" value="proche">`}
      <button class="btn plein" type="submit">Envoyer l'invitation</button><div id="lien" class="mini doux"></div></form>
    <section class="carte"><h2>Membres</h2>${S.membres.sort((a, b) => a.nom.localeCompare(b.nom, "fr")).map((m) => `<div class="rang" style="cursor:default"><div class="info"><b>${esc(m.nom)}</b><span class="mini doux">${esc(m.email)} · ${m.role === "proche" ? "proche" : m.role === "admin" ? "administrateur" : "famille"}</span></div>${admin && m.uid !== S.profil.uid ? `<button class="btn danger" style="min-height:40px" data-suppr="${m.uid}">Retirer</button>` : ""}</div>`).join("")}</section>
    <section class="carte" id="invits"><h2>Invitations en attente</h2><div class="doux petit">Chargement…</div></section>
    ${admin ? `<section class="carte"><h2>Importer la liste</h2><div class="petit doux">Choisissez le fichier « bibliotheque-import.json ». Les livres déjà présents (même titre et même auteur) sont ignorés.</div><input type="file" accept="application/json,.json" id="fic" aria-label="Fichier d'import"><div id="imp"></div></section>` : ""}
    <section class="carte"><h2>Résumés</h2><div class="petit doux">Ajoute un petit résumé à chaque livre qui n'en a pas : Google Livres, puis Wikipédia, puis Open Library. Le résumé de la fiche d'un livre se cherche aussi tout seul quand on l'ouvre.</div><button class="btn plein" id="resumes">${resEnCours ? "Arrêter la recherche" : `Ajouter les résumés (${sansResume().length} livres)`}</button><div id="resEtat" class="petit doux">${esc(S.resMsg || "")}</div>
      <div style="border-top:1px solid #cdbf9f;padding-top:10px;display:flex;flex-direction:column;gap:8px"><div class="petit">Pour ceux qui restent sans résumé : exportez la liste, envoyez-la à Claude, puis importez le fichier de résumés qu'il vous rend.</div>
      <div class="grille2"><button class="btn" id="expSansRes">Livres sans résumé (${[...S.livres.values()].filter((l) => !l.resume && !l.toIdentify).length})</button><button class="btn" id="expSansGenre">Livres sans genre (${[...S.livres.values()].filter((l) => !l.genre && !l.toIdentify).length})</button></div><button class="btn" id="impResBtn">Importer des résumés ou des genres</button><input type="file" id="impRes" accept=".json,application/json" hidden><div id="impResEtat" class="petit doux">${esc(S.impResMsg || "")}</div></div></section>
    <section class="carte"><h2>Couvertures</h2><div class="petit doux">Cherche la couverture de chaque livre qui n'en a pas encore, à partir du titre et de l'auteur : Google Livres, Open Library, Amazon (par ISBN) et Wikipédia. Comptez quelques minutes ; vous pouvez fermer l'écran et reprendre plus tard.</div><button class="btn plein" id="couvs">${couvEnCours ? "Arrêter la recherche" : `Chercher les couvertures (${sansCouverture().length} livres)`}</button><div id="couvEtat" class="petit doux">${esc(S.couvMsg || "")}</div></section>
    <section class="carte"><h2>Exporter l'inventaire</h2><div class="grille2"><button class="btn" id="csv">Tableur (CSV)</button><a class="btn" href="#/impression">PDF (imprimer)</a></div></section>
  </div>`;
  const fi = document.getElementById("fi");
  fi.onsubmit = async (e) => {
    e.preventDefault();
    const email = fi.email.value.trim().toLowerCase(), nom = fi.nom.value.trim(), role = fi.role.value;
    if (!emailValide(email)) return toast("Adresse e-mail incorrecte.");
    if (S.membres.some((m) => m.email === email)) return toast("Cette personne a déjà un compte.");
    const c = code();
    await setDoc(doc(db, "invites", c), { nom, email, role, utilisee: false, creePar: S.profil.nom, creeLe: serverTimestamp() });
    const lien = `${APP_URL}#/inscription?code=${c}`;
    await addDoc(collection(db, "outbox"), { vers: email, sujet: `${S.profil.nom} vous invite au Marque-page`, texte: `Bonjour ${nom},\n\n${S.profil.nom} vous invite à rejoindre Le Marque-page, la bibliothèque de la famille${role === "proche" ? " : vous pourrez parcourir notre bibliothèque et demander à emprunter des livres" : ""}.\n\nPour créer votre compte, ouvrez ce lien :\n${lien}\n\nÀ bientôt !`, envoye: false, creeLe: serverTimestamp() });
    document.getElementById("lien").innerHTML = `Invitation enregistrée : l'e-mail partira dans l'heure. Vous pouvez aussi transmettre ce lien vous-même :<br><a href="${esc(lien)}" style="word-break:break-all">${esc(lien)}</a>`;
    fi.reset(); chargerInvitations();
  };
  $app.querySelectorAll("[data-suppr]").forEach((b) => (b.onclick = async () => { const m = S.membres.find((x) => x.uid === b.dataset.suppr); if (confirm(`Retirer l'accès de ${m.nom} ? Son compte ne pourra plus rien voir.`)) await deleteDoc(doc(db, "users", m.uid)); }));
  const fic = document.getElementById("fic"); if (fic) fic.onchange = () => importer(fic.files[0]);
  document.getElementById("csv").onclick = exporterCsv;
  document.getElementById("couvs").onclick = toutesCouvertures;
  document.getElementById("resumes").onclick = tousResumes;
  document.getElementById("expSansRes").onclick = () => {
    const liste = [...S.livres.values()].filter((l) => !l.resume && !l.toIdentify).sort(triLivres).map((l) => ({ id: l.id, titre: l.title, auteur: l.author || "", annee: l.year || null, isbn: l.isbn || null }));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ type: "marque-page-sans-resume", date: new Date().toISOString().slice(0, 10), livres: liste }, null, 1)], { type: "application/json" }));
    a.download = `livres-sans-resume-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    toast(`${liste.length} livres exportés.`);
  };
  document.getElementById("expSansGenre").onclick = () => {
    const liste = [...S.livres.values()].filter((l) => !l.genre && !l.toIdentify).sort(triLivres).map((l) => ({ id: l.id, titre: l.title, auteur: l.author || "", annee: l.year || null, isbn: l.isbn || null }));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ type: "marque-page-sans-genre", date: new Date().toISOString().slice(0, 10), livres: liste }, null, 1)], { type: "application/json" }));
    a.download = `livres-sans-genre-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
    toast(`${liste.length} livres exportés.`);
  };
  document.getElementById("impResBtn").onclick = () => document.getElementById("impRes").click();
  document.getElementById("impRes").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const dire = (m) => { S.impResMsg = m; const zz = document.getElementById("impResEtat"); if (zz) zz.textContent = m; }; const z = { set textContent(m) { dire(m); } };
    let d; try { d = JSON.parse(await f.text()); } catch { z.textContent = "Fichier illisible."; return; }
    const liste = Array.isArray(d) ? d : d.resumes || d.genres || [];
    // un livre se retrouve par son identifiant, ou à défaut par son titre (et son auteur si plusieurs livres portent ce titre)
    const parTitre = new Map(); for (const l of S.livres.values()) { const k = norm(l.title); if (!parTitre.has(k)) parTitre.set(k, []); parTitre.get(k).push(l); }
    const trouver = (r) => { if (r.id) return S.livres.get(r.id); let c = parTitre.get(norm(r.titre)) || []; if (c.length > 1) c = c.filter((l) => norm(l.author) === norm(r.auteur)); return c.length === 1 ? c[0] : null; };
    let ok = 0, deja = 0, inconnus = 0, genres = 0;
    for (const r of liste) {
      const l = trouver(r); const t = String(r.resume || "").trim(); const g = String(r.genre || "").trim();
      if (l && g && !l.genre) { await updateDoc(doc(db, "books", l.id), { genre: g.slice(0, 60) }); genres++; }
      if (!l || (!t && !g)) { inconnus++; continue; }
      if (!t) continue;
      if (l.resume) { deja++; continue; }
      await updateDoc(doc(db, "books", l.id), { resume: t.slice(0, 2000), resumeSource: String(r.source || "Rédigé avec Claude").slice(0, 120), resumeRecherche: 2 });
      ok++; z.textContent = `${ok} résumé${ok > 1 ? "s" : ""} ajouté${ok > 1 ? "s" : ""}…`;
    }
    z.textContent = `${ok} résumé${ok > 1 ? "s" : ""} ajouté${ok > 1 ? "s" : ""}${genres ? ` · ${genres} genre${genres > 1 ? "s" : ""} ajouté${genres > 1 ? "s" : ""}` : ""}${deja ? ` · ${deja} livre${deja > 1 ? "s" : ""} avai${deja > 1 ? "ent" : "t"} déjà un résumé (gardé)` : ""}${inconnus ? ` · ${inconnus} ligne${inconnus > 1 ? "s" : ""} ignorée${inconnus > 1 ? "s" : ""}` : ""}.`;
    e.target.value = "";
  };
  if (premier || S.invitsHtml == null) chargerInvitations(); else document.getElementById("invits").innerHTML = S.invitsHtml, brancherInvits();
}
async function chargerInvitations() {
  const z = document.getElementById("invits"); if (!z) return;
  const qs = await getDocs(query(collection(db, "invites"), where("utilisee", "==", false)));
  const l = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
  S.invitsHtml = `<h2>Invitations en attente</h2>${l.map((i) => `<div class="rang" style="cursor:default"><div class="info"><b>${esc(i.nom)}</b><span class="mini doux">${esc(i.email)} · ${i.role}</span></div><button class="btn" style="min-height:40px" data-annul="${i.id}">Annuler</button></div>`).join("") || '<div class="doux petit">Aucune.</div>'}`;
  z.innerHTML = S.invitsHtml; brancherInvits();
}
function brancherInvits() {
  const z = document.getElementById("invits"); if (!z) return;
  z.querySelectorAll("[data-annul]").forEach((b) => (b.onclick = async () => { await deleteDoc(doc(db, "invites", b.dataset.annul)); chargerInvitations(); }));
}
async function importer(fichier) {
  const z = document.getElementById("imp");
  try {
    const data = JSON.parse(await fichier.text());
    if (data.format !== "marque-page-import-1" || !Array.isArray(data.books)) throw new Error("Ce n'est pas un fichier d'import du Marque-page.");
    const deja = new Set([...S.livres.values()].map((l) => norm(l.title) + "|" + norm(l.author)));
    const nouveaux = data.books.filter((b) => b.toIdentify || !deja.has(norm(b.title) + "|" + norm(b.author)));
    if (!confirm(`Importer ${nouveaux.length} livre${nouveaux.length > 1 ? "s" : ""} (${data.books.length - nouveaux.length} déjà présent${data.books.length - nouveaux.length > 1 ? "s" : ""}) ?`)) return;
    z.innerHTML = `<div class="doux petit">Import en cours…</div>`;
    for (let i = 0; i < nouveaux.length; i += 400) {
      const lot = writeBatch(db);
      for (const b of nouveaux.slice(i, i + 400)) lot.set(doc(collection(db, "books")), { title: b.title, author: b.author || "", year: b.year ?? null, color: b.color || null, colorName: b.colorName || null, copies: b.copies || 1, photo: b.photo || null, source: b.source || null, notes: b.notes || null, confirmTitle: !!b.confirmTitle, confirmYear: !!b.confirmYear, toIdentify: !!b.toIdentify, isbn: null, couverture: null, place: null, creeLe: serverTimestamp() });
      await lot.commit();
    }
    z.innerHTML = `<div class="badge">${nouveaux.length} livres importés. Ils sont tous « à ranger ».</div>`;
  } catch (e) { z.innerHTML = `<div class="erreur">${esc(e.message)}</div>`; }
}
function lignesInventaire() {
  return [...S.livres.values()].sort(triLivres);
}
function exporterCsv() {
  const col = ["Titre", "Auteur", "Année", "Exemplaires", "Emplacement", "Statut", "ISBN", "Couleur de tranche", "Observations"];
  const cel = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lignes = lignesInventaire().map((l) => [l.title, l.author, l.year, l.copies || 1, l.place ? l.place.lieu || `${PLAN.piece} ${l.place.porte}-${l.place.etagere}` : "À ranger", l.pret ? "Prêté à " + l.pret.nom : l.sorti ? "Sorti : " + sortiTexte(l) : "Disponible", l.isbn, l.colorName, l.notes].map(cel).join(";"));
  const blob = new Blob(["\ufeff" + [col.map(cel).join(";"), ...lignes].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `inventaire-bibliotheque-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function vueImpression() {
  nav("moi");
  const l = lignesInventaire(); const vol = l.reduce((s, x) => s + (Number(x.copies) || 1), 0);
  $app.innerHTML = `<div class="contenu impression"><div class="ligne ecart non-imprime"><a class="btn" href="#/admin">← Retour</a><button class="btn plein" id="imp">Imprimer / Enregistrer en PDF</button></div>
  <h1>Inventaire de la bibliothèque</h1><div class="doux petit">${l.length} titres · ${vol} volumes · état au ${new Date().toLocaleDateString("fr-FR")}</div>
  <table><thead><tr><th>Auteur</th><th>Titre</th><th>Année</th><th>Ex.</th><th>Emplacement</th></tr></thead><tbody>${l.map((x) => `<tr><td>${esc(x.author)}</td><td>${esc(x.title)}</td><td>${esc(x.year ?? "")}</td><td>${esc(x.copies || 1)}</td><td>${esc(x.place ? placeCourte(x.place) : "à ranger")}</td></tr>`).join("")}</tbody></table></div>`;
  document.getElementById("imp").onclick = () => window.print();
}

// ---------- cocher ses lectures en série ----------
async function vueLectures() {
  nav("moi");
  const moi = S.profil.uid;
  if (S.lectures[moi] && S.mesNotes) return dessinerLectures();
  $app.innerHTML = `<header class="entete"><div class="surtitre">Mes lectures</div><h1>Cocher et noter</h1></header><div class="contenu" style="padding-top:0"><div class="doux">Chargement…</div></div>`;
  if (!S.lectures[moi]) await chargerLectures(moi);
  if (!S.mesNotes) {
    try { const qs = await getDocs(collectionGroup(db, "reviews")); S.mesNotes = {}; qs.docs.forEach((d) => { if (d.id === moi) S.mesNotes[d.ref.parent.parent.id] = d.data().etoiles || 0; }); }
    catch (e) { S.mesNotes = {}; }
  }
  if (route().v !== "lectures") return;
  dessinerLectures();
}
function dessinerLectures(listeSeule) {
  const moi = S.profil.uid, lect = S.lectures[moi] || {}, notes = S.mesNotes || {};
  const q = norm(S.lectQ || ""), f = S.lectF || "Tous";
  const tous = [...S.livres.values()].filter((l) => !l.toIdentify).sort(triLivres);
  const liste = tous.filter((l) => (!q || norm(l.title + " " + l.author).includes(q)) && (f === "Tous" || (f === "Lus" ? lect[l.id] === "lu" : lect[l.id] !== "lu")));
  const nbLus = tous.filter((l) => lect[l.id] === "lu").length;
  const etoiles = (id) => [1, 2, 3, 4, 5].map((n) => `<button type="button" data-note="${id}" data-n="${n}" aria-label="${n} étoile${n > 1 ? "s" : ""}" aria-pressed="${(notes[id] || 0) >= n}" style="background:none;border:0;padding:0;width:30px;min-height:44px;font-size:22px;color:#8e2a23;cursor:pointer">${(notes[id] || 0) >= n ? "★" : "☆"}</button>`).join("");
  const zl = document.getElementById("listeLect");
  if (listeSeule && zl) {
    zl.innerHTML = `${liste.map((l) => `<div class="rang" style="cursor:default;gap:8px;padding:6px 0">
      <label style="display:flex;align-items:center;justify-content:center;width:44px;min-height:44px;flex:none;cursor:pointer"><input type="checkbox" data-lu="${l.id}" ${lect[l.id] === "lu" ? "checked" : ""} aria-label="Lu : ${esc(l.title)}" style="width:24px;height:24px;accent-color:#8e2a23"></label>
      <div class="info"><a href="#/livre/${l.id}" style="color:#2b2420"><b style="font-size:14px">${esc(l.title)}</b></a><span class="mini doux">${esc(nomAuteur(l.author))}</span></div>
      <div style="display:flex;flex:none">${etoiles(l.id)}</div></div>`).join("") || '<div class="doux petit">Aucun livre.</div>'}`;
    zl.querySelectorAll("[data-lu]").forEach((c) => (c.onchange = () => marquerLu(c.dataset.lu, c.checked)));
    zl.querySelectorAll("[data-note]").forEach((b) => (b.onclick = () => noter(b.dataset.note, Number(b.dataset.n))));
    return;
  }
  $app.innerHTML = `<header class="entete"><div class="surtitre">Mes lectures · ${esc(S.profil.nom)}</div><h1>Cocher et noter</h1>
    <div class="petit doux">Cochez les livres lus et touchez les étoiles : tout s'enregistre aussitôt. Donner une note coche aussi « Lu ». Toucher à nouveau la même étoile retire la note.</div>
    <label class="recherche">${svg(ico.loupe, 20, "#5e5348")}<input id="lq" type="search" placeholder="Titre ou auteur" aria-label="Filtrer" value="${esc(S.lectQ || "")}"></label>
    <div class="ligne ecart"><div class="puces">${["Tous", "Non lus", "Lus"].map((x) => `<button class="puce ${x === f ? "on" : ""}" data-lf="${x}">${x}</button>`).join("")}</div><span class="petit doux" id="compteLus">${nbLus} lu${nbLus > 1 ? "s" : ""} / ${tous.length}</span></div></header>
  <div class="contenu" style="padding-top:0;gap:0" id="listeLect"></div>`;
  const lq = document.getElementById("lq");
  lq.oninput = () => { S.lectQ = lq.value; dessinerLectures(true); };
  $app.querySelectorAll("[data-lf]").forEach((b) => (b.onclick = () => { S.lectF = b.dataset.lf; dessinerLectures(); }));
  dessinerLectures(true);
}
async function marquerLu(id, lu) {
  const moi = S.profil.uid, l = S.livres.get(id); S.lectures[moi] = S.lectures[moi] || {};
  const ref = doc(db, "users", moi, "reading", id);
  try {
    if (lu) { S.lectures[moi][id] = "lu"; await setDoc(ref, { statut: "lu", titre: l ? l.title : "", majLe: serverTimestamp() }); }
    else { delete S.lectures[moi][id]; await deleteDoc(ref); }
    majCompteLus();
  } catch (e) { toast("Non enregistré : " + e.message); }
}
async function noter(id, n) {
  const moi = S.profil.uid; S.mesNotes = S.mesNotes || {};
  const nouvelle = S.mesNotes[id] === n ? 0 : n;
  const ref = doc(db, "books", id, "reviews", moi);
  try {
    if (nouvelle) {
      const ex = await getDoc(ref); const d = ex.exists() ? ex.data() : {};
      await setDoc(ref, { nom: S.profil.nom, etoiles: nouvelle, texte: d.texte || "", prive: !!d.prive, majLe: serverTimestamp() });
      if ((S.lectures[moi] || {})[id] !== "lu") { await marquerLu(id, true); const c = document.querySelector(`[data-lu="${id}"]`); if (c) c.checked = true; }
    } else {
      const ex = await getDoc(ref);
      if (ex.exists() && ex.data().texte) await setDoc(ref, { ...ex.data(), etoiles: 0, majLe: serverTimestamp() }); else await deleteDoc(ref);
    }
    S.mesNotes[id] = nouvelle;
    document.querySelectorAll(`[data-note="${id}"]`).forEach((b) => { const k = Number(b.dataset.n); b.textContent = nouvelle >= k ? "★" : "☆"; b.setAttribute("aria-pressed", String(nouvelle >= k)); });
  } catch (e) { toast("Non enregistré : " + e.message); }
}
function majCompteLus() {
  const z = document.getElementById("compteLus"); if (!z) return;
  const lect = S.lectures[S.profil.uid] || {}; const tous = [...S.livres.values()].filter((l) => !l.toIdentify);
  const n = tous.filter((l) => lect[l.id] === "lu").length; z.textContent = `${n} lu${n > 1 ? "s" : ""} / ${tous.length}`;
}

// ---------- statistiques ----------
function barres(items, opts = {}) {
  const max = Math.max(1, ...items.map((x) => x.n));
  return `<div style="display:flex;flex-direction:column;gap:6px">${items.map((x) => `<div style="display:grid;grid-template-columns:${opts.large || "minmax(0,1.3fr)"} minmax(0,2fr) 38px;gap:8px;align-items:center;font-size:14px">
    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(x.label)}">${x.lien ? `<a href="${esc(x.lien)}">${esc(x.label)}</a>` : esc(x.label)}</span>
    <span style="background:#e9dfca;border-radius:4px;height:16px;overflow:hidden"><span style="display:block;height:100%;width:${Math.max(2, Math.round((x.n / max) * 100))}%;background:${esc(x.couleur || "#8e2a23")};border-radius:4px${x.couleur && /^#f/i.test(x.couleur) ? ";box-shadow:inset 0 0 0 1px #c4b597" : ""}"></span></span>
    <span style="text-align:right;font-weight:700">${x.n}</span></div>`).join("")}</div>`;
}
const chiffre = (n, l, sous = "") => `<div class="carte" style="gap:2px;padding:12px 14px"><div style="font-family:'EB Garamond',serif;font-size:26px;color:#8e2a23;font-weight:700">${n}</div><div class="petit" style="font-weight:600">${l}</div>${sous ? `<div class="mini doux">${sous}</div>` : ""}</div>`;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
async function vueStats() {
  nav("moi");
  $app.innerHTML = `<header class="entete"><div class="surtitre">Notre bibliothèque en chiffres</div><h1>Statistiques</h1></header><div class="contenu" style="padding-top:0"><div class="doux">Calcul en cours…</div></div>`;
  const famille = S.membres.filter((m) => m.role !== "proche");
  let avis = [], histo = [];
  try {
    await Promise.all(famille.map((m) => (S.lectures[m.uid] ? null : chargerLectures(m.uid))));
    const [a, h] = await Promise.all([getDocs(collectionGroup(db, "reviews")), getDocs(collection(db, "loans"))]);
    avis = a.docs.map((d) => ({ livreId: d.ref.parent.parent.id, ...d.data() })); histo = h.docs.map((d) => d.data());
  } catch (e) { console.error(e); }
  if (route().v !== "stats") return;
  const L = [...S.livres.values()], livres = L.filter((l) => !l.toIdentify);
  const vol = L.reduce((t, l) => t + (Number(l.copies) || 1), 0);
  const ranges = L.filter((l) => l.place).length, couv = L.filter((l) => l.couverture).length;
  const pretes = L.filter((l) => l.pret), maintenant = Date.now();
  const enRetard = pretes.filter((l) => l.pret.echeance && (l.pret.echeance.toMillis ? l.pret.echeance.toMillis() : l.pret.echeance.seconds * 1000) < maintenant);
  // auteurs
  const auteurs = indexAuteurs().map((c) => [affPersonne(c), c.livres.size]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
  const seuls = auteurs.filter(([, n]) => n === 1).length;
  // années
  const annees = livres.map((l) => parseInt(String(l.year || "").match(/\d{4}/)?.[0])).filter((y) => y > 1400 && y < 2100).sort((a, b) => a - b);
  const decen = new Map(); annees.forEach((y) => { const d = Math.floor(y / 10) * 10; decen.set(d, (decen.get(d) || 0) + 1); });
  const avant = annees.filter((y) => y < 1900).length;
  const decennies = [...decen.entries()].filter(([d]) => d >= 1900).sort((a, b) => a[0] - b[0]);
  const lignesAnnees = [...(avant ? [{ label: "Avant 1900", n: avant }] : []), ...decennies.map(([d, n]) => ({ label: `${d}–${d + 9}`, n }))];
  const mediane = annees.length ? annees[Math.floor(annees.length / 2)] : null;
  const plusAncien = livres.filter((l) => parseInt(l.year) === annees[0])[0], plusRecent = livres.filter((l) => parseInt(l.year) === annees[annees.length - 1])[0];
  // genres
  const gen = new Map(); livres.forEach((l) => { if (l.genre) gen.set(l.genre, (gen.get(l.genre) || 0) + 1); });
  const genres = [...gen.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "fr"));
  const sansGenre = livres.filter((l) => !l.genre).length;
  // couleurs de tranche
  const coul = new Map(); L.forEach((l) => { if (l.colorName) { const k = l.colorName; const c = coul.get(k) || { n: 0, hex: l.color }; c.n++; coul.set(k, c); } });
  const couleurs = [...coul.entries()].sort((a, b) => b[1].n - a[1].n);
  // rangement par porte
  const portes = Object.entries(PLAN.portes).map(([p, n]) => ({ label: `Porte ${p}`, n: L.filter((l) => l.place && l.place.porte === p).length }));
  portes.push(...lieuxMaison().map((x) => ({ label: x, n: comptePlace({ lieu: x }) })).filter((x) => x.n));
  const etageres = Object.entries(PLAN.portes).flatMap(([p, n]) => Array.from({ length: n }, (_, i) => ({ label: `${p}-${i + 1}`, n: compteEtagere(p, i + 1) })));
  const pleine = etageres.slice().sort((a, b) => b.n - a.n)[0];
  // lectures
  const lect = famille.map((m) => { const r = S.lectures[m.uid] || {}; const v = Object.values(r); return { m, lu: v.filter((x) => x === "lu").length, enc: v.filter((x) => x === "en_cours").length, al: v.filter((x) => x === "a_lire").length, env: (m.uid === S.profil.uid ? S.envies : S["envies_" + m.uid] || []).length }; });
  const luParLivre = new Map(); famille.forEach((m) => Object.entries(S.lectures[m.uid] || {}).forEach(([id, st]) => { if (st === "lu") luParLivre.set(id, (luParLivre.get(id) || 0) + 1); }));
  const luParTous = [...luParLivre.entries()].filter(([, n]) => n >= 2).map(([id, n]) => ({ l: S.livres.get(id), n })).filter((x) => x.l).sort((a, b) => b.n - a.n).slice(0, 5);
  const totalLus = new Set([...luParLivre.keys()]).size;
  // avis
  const notes = new Map(); avis.forEach((a) => { if (!a.etoiles) return; const x = notes.get(a.livreId) || { s: 0, n: 0 }; x.s += a.etoiles; x.n++; notes.set(a.livreId, x); });
  const mieuxNotes = [...notes.entries()].map(([id, x]) => ({ l: S.livres.get(id), moy: x.s / x.n, n: x.n })).filter((x) => x.l).sort((a, b) => b.moy - a.moy || b.n - a.n).slice(0, 5);
  const moyenne = avis.filter((a) => a.etoiles).length ? (avis.filter((a) => a.etoiles).reduce((t, a) => t + a.etoiles, 0) / avis.filter((a) => a.etoiles).length) : 0;
  const parNoteur = new Map(); avis.forEach((a) => parNoteur.set(a.nom, (parNoteur.get(a.nom) || 0) + 1));
  // prêts (historique + en cours)
  const tousPrets = [...histo.map((h) => ({ id: h.livreId, titre: h.titre, nom: h.nom })), ...pretes.map((l) => ({ id: l.id, titre: l.title, nom: l.pret.nom }))];
  const parEmprunteur = new Map(); tousPrets.forEach((p) => parEmprunteur.set(p.nom || "?", (parEmprunteur.get(p.nom || "?") || 0) + 1));
  const parLivrePrete = new Map(); tousPrets.forEach((p) => { const x = parLivrePrete.get(p.id) || { titre: p.titre, n: 0 }; x.n++; parLivrePrete.set(p.id, x); });
  const durees = histo.filter((h) => h.depuis && h.rendu).map((h) => ((h.rendu.toMillis ? h.rendu.toMillis() : h.rendu.seconds * 1000) - (h.depuis.toMillis ? h.depuis.toMillis() : h.depuis.seconds * 1000)) / 864e5);
  const dureeMoy = durees.length ? Math.round(durees.reduce((a, b) => a + b, 0) / durees.length) : null;
  // ajouts
  const ajouts = L.filter((l) => l.ajoutePar);
  const sec = (t, c) => `<section class="carte"><h2>${t}</h2>${c}</section>`;
  const vide = (t) => `<div class="doux petit">${t}</div>`;
  $app.innerHTML = `<header class="entete"><div class="surtitre">Notre bibliothèque en chiffres</div><h1>Statistiques</h1><div class="mini doux">État au ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</div></header>
  <div class="contenu" style="padding-top:0">
    <div class="grille2">${chiffre(L.length, "titres", `${vol} volumes${L.filter((l) => (l.copies || 1) > 1).length ? ` · ${L.filter((l) => (l.copies || 1) > 1).length} en plusieurs exemplaires` : ""}`)}${chiffre(auteurs.length, "auteurs", `${seuls} avec un seul livre`)}${chiffre(pct(ranges, L.length) + " %", "rangés", `${ranges} rangés · ${L.length - ranges} à ranger`)}${chiffre(pct(couv, L.length) + " %", "avec couverture", `${couv} sur ${L.length}`)}${chiffre(pretes.length, "prêtés en ce moment", enRetard.length ? `dont ${enRetard.length} depuis plus de ${RAPPEL_JOURS} jours` : "aucun en retard")}${chiffre(totalLus, "livres lus", "par au moins un membre de la famille")}</div>
    ${L.filter((l) => l.toIdentify || l.confirmTitle || l.confirmYear).length ? `<a class="carte" href="#/catalogue" style="color:#6b4a22;background:#fbe7b5;border-color:#e8cf8f">${L.filter((l) => l.toIdentify).length} livre(s) à identifier · ${L.filter((l) => l.confirmTitle || l.confirmYear).length} fiche(s) à confirmer (filtre « À confirmer »)</a>` : ""}
    ${sec("Auteurs les plus présents", barres(auteurs.slice(0, 12).map(([a, n]) => ({ label: a, n }))))}
    ${sec("Genres", genres.length ? `<div class="petit doux">${genres.length} genre${genres.length > 1 ? "s" : ""}${sansGenre ? ` · ${sansGenre} livre${sansGenre > 1 ? "s" : ""} sans genre` : ""}</div>${barres(genres.map(([g, n]) => ({ label: g, n })))}<a class="btn pointille" href="#/catalogue?tri=genre">Voir les livres par genre</a>` : vide("Aucun genre renseigné : importez-les depuis l'administration ou saisissez-les dans la fiche des livres."))}
    ${sec("Années de parution", annees.length ? `<div class="petit doux">${annees.length} livres datés · le plus ancien : <b>${esc(plusAncien?.title || "")}</b> (${annees[0]}) · le plus récent : <b>${esc(plusRecent?.title || "")}</b> (${annees[annees.length - 1]}) · année médiane : ${mediane}</div>${barres(lignesAnnees, { large: "90px" })}` : vide("Aucune date renseignée."))}
    ${sec("Couleurs des tranches", couleurs.length ? barres([...couleurs.slice(0, 12).map(([c, x]) => ({ label: c, n: x.n, couleur: x.hex || "#9a6b3a" })), ...(couleurs.length > 12 ? [{ label: `Autres (${couleurs.length - 12} couleurs)`, n: couleurs.slice(12).reduce((t, [, x]) => t + x.n, 0), couleur: "#9a6b3a" }] : [])]) : vide("Pas de couleur renseignée."))}
    ${sec("Rangement", `${barres(portes, { large: "110px" })}${pleine && pleine.n ? `<div class="petit doux">Étagère la plus remplie : <b>${pleine.label}</b> (${pleine.n} livres)</div>` : ""}<a class="btn pointille" href="#/plan">Voir le plan</a>`)}
    ${sec("Lectures de la famille", lect.length ? `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr style="text-align:left;color:#5e5348"><th style="padding:4px">Membre</th><th>Lus</th><th>En cours</th><th>À lire</th><th>Envies</th></tr></thead><tbody>${lect.map((x) => `<tr style="border-top:1px solid #eee3cf"><td style="padding:6px 4px;font-weight:600">${esc(x.m.nom)}</td><td>${x.lu}</td><td>${x.enc}</td><td>${x.al}</td><td>${x.env}</td></tr>`).join("")}</tbody></table></div>${luParTous.length ? `<div class="petit"><b>Lus par plusieurs d'entre nous :</b> ${luParTous.map((x) => `<a href="#/livre/${x.l.id}">${esc(x.l.title)}</a> (${x.n})`).join(", ")}</div>` : ""}` : vide("Pas encore de lectures."))}
    ${sec("Avis et notes", avis.length ? `<div class="petit doux">${avis.length} avis · note moyenne ${moyenne.toFixed(1).replace(".", ",")} / 5 · ${[...parNoteur.entries()].map(([n, c]) => `${esc(n)} : ${c}`).join(" · ")}</div>${mieuxNotes.length ? `<div class="petit"><b>Les mieux notés</b></div>${mieuxNotes.map((x) => `<a class="rang" href="#/livre/${x.l.id}"><div class="vignette" style="background:${esc(fond(x.l))}"></div><div class="info"><b>${esc(x.l.title)}</b><span class="mini doux">${esc(nomAuteur(x.l.author))}</span></div><span class="etoiles" aria-label="${x.moy.toFixed(1)} sur 5">${"★".repeat(Math.round(x.moy))}</span></a>`).join("")}` : ""}` : vide("Pas encore d'avis : notez les livres depuis leur fiche."))}
    ${sec("Prêts", tousPrets.length ? `<div class="petit doux">${tousPrets.length} prêt(s) enregistré(s) depuis le début${dureeMoy !== null ? ` · durée moyenne d'un prêt : ${dureeMoy} jour(s)` : ""}</div><div class="petit"><b>Emprunteurs</b></div>${barres([...parEmprunteur.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, c]) => ({ label: n, n: c })))}<div class="petit"><b>Livres les plus prêtés</b></div>${barres([...parLivrePrete.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5).map(([id, x]) => ({ label: x.titre, n: x.n, lien: "#/livre/" + id })))}` : vide("Aucun prêt pour l'instant. L'historique commence avec les premiers retours."))}
    ${ajouts.length ? sec("Nouveautés", `<div class="petit doux">${ajouts.length} livre(s) ajouté(s) depuis l'import de la liste.</div>`) : ""}
  </div>`;
}

// ---------- installation hors ligne ----------
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
rendre();
