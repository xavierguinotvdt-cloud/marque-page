// Robot d'envoi des e-mails du Marque-page (lancé toutes les heures par GitHub Actions).
// 1. Envoie les e-mails déposés par l'appli dans la boîte d'envoi (collection "outbox").
// 2. Envoie les rappels de retour des livres prêtés dont l'échéance est passée.
import admin from "firebase-admin";
import nodemailer from "nodemailer";

const APP_URL = "https://xavierguinotvdt-cloud.github.io/marque-page/";
const { FIREBASE_SERVICE_ACCOUNT, GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;
if (!FIREBASE_SERVICE_ACCOUNT || !GMAIL_USER || !GMAIL_APP_PASSWORD) {
  console.error("Secrets manquants : FIREBASE_SERVICE_ACCOUNT, GMAIL_USER et GMAIL_APP_PASSWORD doivent être définis dans GitHub.");
  process.exit(1);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();
const courrier = nodemailer.createTransport({ service: "gmail", auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD.replace(/\s+/g, "") } });
const expediteur = `"Le Marque-page" <${GMAIL_USER}>`;
const emailValide = (e) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const coupe = (s, n) => String(s || "").slice(0, n);

const membres = (await db.collection("users").get()).docs.map((d) => d.data());
const famille = membres.filter((m) => m.role === "admin" || m.role === "famille").map((m) => m.email).filter(emailValide);
let envoyes = 0, erreurs = 0;

// 1. Boîte d'envoi
const boite = await db.collection("outbox").where("envoye", "==", false).limit(50).get();
for (const d of boite.docs) {
  const m = d.data();
  const dest = m.vers ? [m.vers].filter(emailValide) : m.versRole === "famille" ? famille : [];
  if (!dest.length) { await d.ref.update({ envoye: true, resultat: "aucun destinataire valable" }); continue; }
  try {
    await courrier.sendMail({ from: expediteur, to: dest.join(", "), subject: coupe(m.sujet, 200), text: coupe(m.texte, 5000) + "\n\n— Le Marque-page, la bibliothèque de la famille" });
    await d.ref.update({ envoye: true, envoyeLe: admin.firestore.FieldValue.serverTimestamp() });
    envoyes++;
  } catch (e) {
    erreurs++;
    const essais = (m.essais || 0) + 1;
    await d.ref.update({ essais, derniereErreur: coupe(e.message, 300), ...(essais >= 3 ? { envoye: true, resultat: "échec après 3 essais" } : {}) });
  }
}

// 2. Rappels de retour
const maintenant = Date.now();
const prets = await db.collection("books").where("pret.rappele", "==", false).get();
for (const d of prets.docs) {
  const l = d.data(); const p = l.pret;
  if (!p || !p.echeance || p.echeance.toMillis() > maintenant) continue;
  try {
    if (emailValide(p.email)) {
      await courrier.sendMail({ from: expediteur, to: p.email, subject: `Petit rappel : « ${coupe(l.title, 150)} »`,
        text: `Bonjour ${p.nom},\n\nVous avez emprunté « ${l.title} » il y a un petit moment. Pas de souci si vous ne l'avez pas encore fini : prévenez simplement la famille, ou pensez à le rapporter quand ce sera fait.\n\nBonne lecture !\n\n— Le Marque-page\n${APP_URL}` });
    }
    if (famille.length) {
      await courrier.sendMail({ from: expediteur, to: famille.join(", "), subject: `Rappel de retour : « ${coupe(l.title, 150)} »`,
        text: `« ${l.title} » est prêté à ${p.nom} depuis plus d'un mois.${emailValide(p.email) ? " Un rappel lui a été envoyé par e-mail." : " Aucune adresse e-mail n'a été indiquée : pensez à le relancer."}\n\n${APP_URL}#/prets` });
    }
    await d.ref.update({ "pret.rappele": true, "pret.rappeleLe": admin.firestore.FieldValue.serverTimestamp() });
    envoyes++;
  } catch (e) { erreurs++; console.error("Rappel non envoyé :", d.id, e.message); }
}
console.log(`Terminé : ${envoyes} envoi(s), ${erreurs} erreur(s).`);
process.exit(erreurs && !envoyes ? 1 : 0);
