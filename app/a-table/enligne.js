// À table ! en ligne : connexion de la famille et données partagées dans Firestore (projet du Marque-page).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, GoogleAuthProvider, signInWithPopup } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, doc, getDoc, setDoc, deleteDoc, onSnapshot, collection } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { FIREBASE_CONFIG, ADMIN_EMAIL } from "../config.js";

const fb = initializeApp(FIREBASE_CONFIG, "a-table");
const auth = getAuth(fb);
let db;
try { db = initializeFirestore(fb, { localCache: persistentLocalCache() }); } catch (e) { db = initializeFirestore(fb, {}); }

const vue = () => document.getElementById("vue");
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
let utilisateur = null, membres = [], cleIA = null, demarre = false, appCharge = false;
const dernier = { recettes: null, reglages: null, semaines: {} };
const etat = { recettes: null, reglages: null, semaines: {} };
const desabonner = [];

function msgAuth(e) {
  const c = (e && e.code) || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return "Adresse ou mot de passe incorrect.";
  if (c.includes("email-already-in-use")) return "Un compte existe déjà avec cette adresse : utilisez « Se connecter » (même mot de passe que le Marque-page).";
  if (c.includes("weak-password")) return "Mot de passe trop court (6 caractères minimum).";
  if (c.includes("operation-not-allowed")) return "La connexion Google n'est pas encore activée : utilisez l'adresse et le mot de passe.";
  if (c.includes("unauthorized-domain")) return "La connexion Google n'est pas encore autorisée pour cette adresse : utilisez l'adresse et le mot de passe.";
  if (c.includes("popup-closed")) return "Fenêtre Google fermée.";
  if (c.includes("too-many-requests")) return "Trop d'essais : patientez quelques minutes.";
  return "Connexion impossible (" + c + ").";
}

function ecranConnexion(message) {
  document.querySelector(".nav").style.visibility = "hidden";
  vue().innerHTML = `<div class="carte" style="max-width:460px;margin:40px auto;display:flex;flex-direction:column;gap:16px">
    <h1 class="titre" style="font-size:32px">À table !</h1><p class="sous" style="margin:0">Les menus de la famille. Connectez-vous avec votre adresse e-mail.</p>
    <button class="btn" id="google" type="button">Se connecter avec Google</button>
    <div class="discret" style="text-align:center">ou</div>
    <form id="f" style="display:flex;flex-direction:column;gap:12px">
      <label class="champ">Adresse e-mail<input name="email" type="email" required autocomplete="email"></label>
      <label class="champ">Mot de passe<input name="mdp" type="password" required minlength="6" autocomplete="current-password"></label>
      <div class="actions"><button class="btn principal" type="submit">Se connecter</button><button class="btn" type="button" id="creer">Créer mon compte</button></div>
      <button class="btn lien" type="button" id="oubli">Mot de passe oublié ?</button>
    </form>
    <p class="discret" style="margin:0;line-height:1.5">Xavier et Meriem : même mot de passe que pour le Marque-page et Nos séances.</p>
    <p id="msg" style="margin:0;color:var(--rouille2);font-size:14px">${esc(message || "")}</p></div>`;
  const f = document.getElementById("f"), msg = (t) => { document.getElementById("msg").textContent = t; };
  f.onsubmit = async (e) => { e.preventDefault(); try { await signInWithEmailAndPassword(auth, f.email.value.trim(), f.mdp.value); } catch (x) { msg(msgAuth(x)); } };
  document.getElementById("creer").onclick = async () => { if (!f.reportValidity()) return; try { await createUserWithEmailAndPassword(auth, f.email.value.trim(), f.mdp.value); } catch (x) { msg(msgAuth(x)); } };
  document.getElementById("oubli").onclick = async () => { const em = f.email.value.trim(); if (!em) { msg("Indiquez d'abord votre adresse e-mail."); return; } try { await sendPasswordResetEmail(auth, em); msg("Un e-mail pour choisir un nouveau mot de passe vient d'être envoyé."); } catch (x) { msg(msgAuth(x)); } };
  document.getElementById("google").onclick = async () => { try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (x) { msg(msgAuth(x)); } };
}

function ecranRefus(email) {
  vue().innerHTML = `<div class="carte" style="max-width:520px;margin:40px auto;display:flex;flex-direction:column;gap:14px"><h1 class="titre" style="font-size:28px">Accès réservé à la famille</h1>
    <p style="margin:0;line-height:1.6">L'adresse <b>${esc(email)}</b> n'est pas dans la liste des membres. Demandez à Xavier de l'ajouter dans Réglages.</p><button class="btn" id="sortir">Changer de compte</button></div>`;
  document.getElementById("sortir").onclick = () => signOut(auth);
}

const estAdmin = () => !!utilisateur && (utilisateur.email || "").toLowerCase() === ADMIN_EMAIL;
const partReglages = (S) => ({ version: S.version, reglages: S.reglages, regles_famille: S.regles_famille, fruits: S.fruits, idees: S.idees, historiqueImporte: S.historiqueImporte });

function assembler() {
  const r = JSON.parse(etat.reglages);
  const S = { ...r, recettes: JSON.parse(etat.recettes), semaines: {} };
  Object.entries(etat.semaines).forEach(([k, v]) => { S.semaines[k] = JSON.parse(v); });
  S.modifieLe = new Date().toISOString();
  return S;
}

async function ecrire(S) {
  const t = [];
  const rec = JSON.stringify(S.recettes), reg = JSON.stringify(partReglages(S));
  if (rec !== dernier.recettes) { dernier.recettes = rec; etat.recettes = rec; t.push(setDoc(doc(db, "atable", "recettes"), { json: rec, par: utilisateur.email, le: new Date().toISOString() })); }
  if (reg !== dernier.reglages) { dernier.reglages = reg; etat.reglages = reg; t.push(setDoc(doc(db, "atable", "reglages"), { json: reg, par: utilisateur.email, le: new Date().toISOString() })); }
  const cles = new Set(Object.keys(S.semaines || {}));
  for (const k of cles) {
    const j = JSON.stringify(S.semaines[k]);
    if (j !== dernier.semaines[k]) { dernier.semaines[k] = j; etat.semaines[k] = j; t.push(setDoc(doc(db, "atable_semaines", k), { json: j, par: utilisateur.email, le: new Date().toISOString() })); }
  }
  for (const k of Object.keys(dernier.semaines)) if (!cles.has(k)) { delete dernier.semaines[k]; delete etat.semaines[k]; t.push(deleteDoc(doc(db, "atable_semaines", k))); }
  await Promise.all(t);
}

function pret() { return etat.recettes != null && etat.reglages != null; }
function aJour() {
  if (!pret() || !appCharge) return;
  const S = assembler();
  if (!demarre) { demarre = true; document.querySelector(".nav").style.visibility = ""; window.__atableDemarrer(S); }
  else window.__atableMaj(S);
}

function chargerApp() {
  return new Promise((ok, ko) => { if (appCharge) return ok(); const s = document.createElement("script"); s.src = "app.js?v=1"; s.onload = () => { appCharge = true; ok(); }; s.onerror = ko; document.body.appendChild(s); });
}

async function initialiser() {
  // 1. liste des membres
  const refM = doc(db, "atable_config", "membres");
  let snapM;
  try { snapM = await getDoc(refM); }
  catch (e) { ecranRefus(utilisateur.email); return; }
  if (!snapM.exists()) {
    if (!estAdmin()) { ecranRefus(utilisateur.email); return; }
    await setDoc(refM, { emails: [ADMIN_EMAIL] });
  }
  desabonner.push(onSnapshot(refM, (s) => { membres = (s.data() || {}).emails || []; if (demarre) window.__atableMaj(assembler()); }, () => {}));
  window.ATABLE_EN_LIGNE = api;
  await chargerApp();
  // 2. données de départ si la base est vide
  const refR = doc(db, "atable", "recettes"), refG = doc(db, "atable", "reglages");
  const [r0, g0] = await Promise.all([getDoc(refR), getDoc(refG)]);
  if (!r0.exists() || !g0.exists()) {
    if (!estAdmin()) { vue().innerHTML = '<div class="carte">Les recettes ne sont pas encore chargées : Xavier doit d\'abord les importer.</div>'; return; }
    await new Promise((fini) => ecranImport(fini));
  }
  // 3. écoute des changements faits par les autres
  desabonner.push(onSnapshot(refR, (s) => { if (!s.exists()) return; const j = s.data().json; if (j === etat.recettes && demarre) return; etat.recettes = j; dernier.recettes = j; aJour(); }));
  desabonner.push(onSnapshot(refG, (s) => { if (!s.exists()) return; const j = s.data().json; if (j === etat.reglages && demarre) return; etat.reglages = j; dernier.reglages = j; aJour(); }));
  desabonner.push(onSnapshot(doc(db, "atable", "cleia"), (s) => { cleIA = s.exists() ? (s.data().cle || null) : null; }, () => {}));
  desabonner.push(onSnapshot(collection(db, "atable_semaines"), (q) => {
    let change = false;
    q.docChanges().forEach((c) => {
      const k = c.doc.id;
      if (c.type === "removed") { if (k in etat.semaines) { delete etat.semaines[k]; delete dernier.semaines[k]; change = true; } return; }
      const j = c.doc.data().json; if (etat.semaines[k] === j) return;
      etat.semaines[k] = j; dernier.semaines[k] = j; change = true;
    });
    if (change || !demarre) aJour();
  }));
}

// Les recettes et les règles de la famille ne sont pas publiées avec l'appli : Xavier les importe une fois.
function ecranImport(fini) {
  document.querySelector(".nav").style.visibility = "hidden";
  vue().innerHTML = `<div class="carte" style="max-width:600px;margin:40px auto;display:flex;flex-direction:column;gap:14px"><h1 class="titre" style="font-size:28px">Première mise en route</h1>
    <p style="margin:0;line-height:1.6">Choisissez le fichier des recettes : <b>recettes-famille.json</b>, ou une sauvegarde exportée de l'appli de l'ordinateur (Réglages › Exporter une copie), qui garde aussi les semaines déjà faites.</p>
    <label class="btn principal" style="align-self:flex-start;cursor:pointer">Choisir le fichier<input type="file" id="fi" accept=".json,application/json" hidden></label><p id="msgi" style="margin:0;color:var(--rouille2);font-size:14px"></p></div>`;
  document.getElementById("fi").onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const x = JSON.parse(await f.text()); let S0;
      if (x.reglages && x.recettes && x.semaines) S0 = x;
      else if (x.recettes && x.regles_famille && x.rayons_ordre_magasin) {
        x.recettes.forEach((r) => { delete r.statut; delete r.exclu; if (r.id === "canard-confit" && !r.accompagnements) r.accompagnements = ["gratin-dauphinois", "salade-verte-vinaigrette"]; });
        window.DONNEES_INITIALES = x; S0 = window.__atableEtatNeuf();
      } else throw new Error("format");
      await ecrire(S0); fini();
    } catch (e) { document.getElementById("msgi").textContent = "Ce fichier n'est pas reconnu (recettes-famille.json ou sauvegarde À table !)."; }
  };
}

const api = {
  ecrire,
  email: () => (utilisateur && utilisateur.email) || "",
  estAdmin,
  membres: () => membres.slice(),
  ajouterMembre: async (m) => { if (!membres.includes(m)) await setDoc(doc(db, "atable_config", "membres"), { emails: [...membres, m] }); },
  retirerMembre: async (m) => { await setDoc(doc(db, "atable_config", "membres"), { emails: membres.filter((x) => x !== m) }); },
  cleIA: () => cleIA,
  ecrireCleIA: (v) => { cleIA = v || null; return v ? setDoc(doc(db, "atable", "cleia"), { cle: v }) : deleteDoc(doc(db, "atable", "cleia")); },
  deconnecter: () => signOut(auth).then(() => location.reload())
};

onAuthStateChanged(auth, async (u) => {
  utilisateur = u;
  if (!u) { if (demarre) { location.reload(); return; } ecranConnexion(); return; }
  vue().innerHTML = '<p class="discret">Chargement des menus…</p>';
  try { await initialiser(); } catch (e) { console.error(e); vue().innerHTML = '<div class="carte">Impossible de charger les données (' + esc(e.code || e.message) + '). Rechargez la page.</div>'; }
});
