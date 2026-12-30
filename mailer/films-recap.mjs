// Récapitulatif du lundi de Nos séances (lancé chaque lundi matin par GitHub Actions).
// Pour chaque membre qui ne l'a pas désactivé : ses envies (et les envies communes) disponibles
// sur vos abonnements, et les nouvelles saisons des séries suivies.
import admin from "firebase-admin";
import nodemailer from "nodemailer";

const APP_URL = "https://xavierguinotvdt-cloud.github.io/nos-seances/";
const { FIREBASE_SERVICE_ACCOUNT, GMAIL_USER, GMAIL_APP_PASSWORD, ESSAI } = process.env;
if (!FIREBASE_SERVICE_ACCOUNT || !GMAIL_USER || !GMAIL_APP_PASSWORD) {
  console.error("Secrets manquants : FIREBASE_SERVICE_ACCOUNT, GMAIL_USER et GMAIL_APP_PASSWORD doivent être définis dans GitHub.");
  process.exit(1);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();
const courrier = nodemailer.createTransport({ service: "gmail", auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD.replace(/\s+/g, "") } });
const expediteur = `"Nos séances" <${GMAIL_USER}>`;
const emailValide = (e) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const auj = new Date().toISOString().slice(0, 10);
const dateFr = (s) => s ? new Date(s + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";

const reglages = (await db.doc("films_config/reglages").get()).data() || {};
const cle = (reglages.tmdb || "").trim();
if (!cle) { console.log("Pas de clé TMDB : rien à envoyer."); process.exit(0); }
const abos = (reglages.abonnements || []).map((a) => a.id);

async function tmdb(chemin, params = {}) {
  const u = new URL("https://api.themoviedb.org/3" + chemin);
  const bearer = cle.length > 60;
  for (const [k, v] of Object.entries({ language: "fr-FR", ...params, ...(bearer ? {} : { api_key: cle }) })) u.searchParams.set(k, v);
  for (let essai = 0; essai < 4; essai++) {
    const r = await fetch(u, { headers: bearer ? { Authorization: "Bearer " + cle, accept: "application/json" } : { accept: "application/json" } });
    if (r.status === 429 || r.status >= 500) { await new Promise((ok) => setTimeout(ok, 2000 * (essai + 1))); continue; }
    if (!r.ok) throw new Error("TMDB " + r.status);
    return r.json();
  }
  throw new Error("TMDB indisponible");
}
const deCle = (k) => { const [type, id] = k.split("-"); return { type, id }; };

const membres = (await db.collection("films_membres").get()).docs.map((d) => ({ uid: d.id, ...d.data() }));
const titres = new Map((await db.collection("films_titres").get()).docs.map((d) => [d.id, d.data()]));
const communs = (await db.collection("films_communs").get()).docs.map((d) => d.id);
const vus = {}; const envies = {};
for (const m of membres) {
  vus[m.uid] = new Map((await db.collection(`films_users/${m.uid}/vus`).get()).docs.map((d) => [d.id, d.data()]));
  envies[m.uid] = (await db.collection(`films_users/${m.uid}/envies`).get()).docs.map((d) => d.id);
}
const vuPar = (uid, k) => { const v = vus[uid].get(k); return v && v.statut; };

// disponibilité (mémorisée pour ne pas interroger deux fois le même titre)
const dispos = new Map();
async function plateformes(k) {
  if (dispos.has(k)) return dispos.get(k);
  const { type, id } = deCle(k);
  let l = [];
  try { const r = await tmdb(`/${type}/${id}/watch/providers`); l = (r.results?.FR?.flatrate || []).filter((p) => abos.includes(p.provider_id)).map((p) => p.provider_name.replace(/ with Ads| Standard.*$| Basic.*$| Amazon Channel$/i, "").trim()); } catch { }
  l = [...new Set(l)]; dispos.set(k, l); return l;
}
// nouvelles saisons (même règle que l'appli)
const series = new Map();
async function nouvelleSaison(k, s, dateVu) {
  const { id } = deCle(k);
  if (!series.has(k)) { try { series.set(k, await tmdb(`/tv/${id}`)); } catch { series.set(k, null); } }
  const d = series.get(k); if (!d || !d.number_of_seasons) return null;
  const p = d.next_episode_to_air;
  const futur = p && p.air_date && p.air_date > auj;
  const diffusees = futur && p.season_number === d.number_of_seasons ? d.number_of_seasons - 1 : d.number_of_seasons;
  if (diffusees > s && (d.last_air_date || "") > dateVu) return `saison ${diffusees} disponible (vous en étiez à la saison ${s})`;
  if (futur && p.season_number > s) return `saison ${p.season_number} le ${dateFr(p.air_date)} (vous en étiez à la saison ${s})`;
  return null;
}

const il3ans = new Date(Date.now() - 3 * 365 * 864e5).toISOString().slice(0, 10);
let envoyes = 0;
for (const m of membres) {
  if (m.recap === false || !emailValide(m.email)) continue;
  if (ESSAI && m.email !== ESSAI) continue;
  const autres = membres.filter((x) => x.uid !== m.uid);
  // envies disponibles
  const cles = [...new Set([...communs, ...envies[m.uid]])].filter((k) => !vuPar(m.uid, k));
  const dispo = [];
  for (const k of cles) { const p = await plateformes(k); if (p.length) dispo.push({ k, p, commun: communs.includes(k) }); }
  // nouvelles saisons
  const nouv = [];
  for (const [k, v] of vus[m.uid]) {
    if (!k.startsWith("tv-") || !["vu", "en_cours"].includes(v.statut) || !v.derniereSaison || (v.vuLe || "") < il3ans) continue;
    const txt = await nouvelleSaison(k, v.derniereSaison, v.vuLe || "");
    if (txt) nouv.push({ k, txt });
  }
  if (!dispo.length && !nouv.length) { console.log(`Rien à signaler pour ${m.nom}.`); continue; }
  const nomT = (k) => titres.get(k)?.titre || "?";
  const lien = (k) => `${APP_URL}#/t/${k}`;
  const lignesTexte = [
    `Bonjour ${m.nom},`, "",
    ...(dispo.length ? ["Vos envies disponibles sur vos abonnements :", ...dispo.map((x) => `- ${nomT(x.k)} (${x.p.join(", ")})${x.commun ? " — à voir ensemble" : ""}`), ""] : []),
    ...(nouv.length ? ["Nouvelles saisons :", ...nouv.map((x) => `- ${nomT(x.k)} : ${x.txt}`), ""] : []),
    `Bonne séance !`, "", `— Nos séances`, APP_URL, "", `Pour ne plus recevoir ce récapitulatif : Réglages › Récapitulatif du lundi.`
  ];
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222;max-width:560px">
    <p>Bonjour ${esc(m.nom)},</p>
    ${dispo.length ? `<h3 style="margin:18px 0 6px">Vos envies disponibles sur vos abonnements</h3><ul>${dispo.map((x) => `<li><a href="${lien(x.k)}">${esc(nomT(x.k))}</a> — ${esc(x.p.join(", "))}${x.commun ? " <em>(à voir ensemble)</em>" : ""}</li>`).join("")}</ul>` : ""}
    ${nouv.length ? `<h3 style="margin:18px 0 6px">Nouvelles saisons</h3><ul>${nouv.map((x) => `<li><a href="${lien(x.k)}">${esc(nomT(x.k))}</a> : ${esc(x.txt)}</li>`).join("")}</ul>` : ""}
    <p>Bonne séance !</p><p style="color:#777;font-size:12px">Nos séances — <a href="${APP_URL}">ouvrir l'appli</a>. Pour ne plus recevoir ce récapitulatif : Réglages › Récapitulatif du lundi.</p></div>`;
  await courrier.sendMail({ from: expediteur, to: m.email, subject: `Nos séances : ${dispo.length} envie${dispo.length > 1 ? "s" : ""} disponible${dispo.length > 1 ? "s" : ""}${nouv.length ? ` et ${nouv.length} nouvelle${nouv.length > 1 ? "s" : ""} saison${nouv.length > 1 ? "s" : ""}` : ""}`, text: lignesTexte.join("\n"), html });
  envoyes++; console.log(`Récapitulatif envoyé à ${m.nom} (${dispo.length} envies, ${nouv.length} saisons).`);
}
console.log(`Terminé : ${envoyes} récapitulatif(s).`);
process.exit(0);
