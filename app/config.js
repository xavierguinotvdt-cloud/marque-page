// Réglages du Marque-page.
// Le bloc FIREBASE_CONFIG vient de la console Firebase (Paramètres du projet > Vos applications).
// Ces valeurs ne sont pas secrètes : la sécurité est assurée par les règles Firestore.
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyChxlnoC9DFjbnWHtmfxszyQFm9UeG2JpM",
  authDomain: "marque-page-75891.firebaseapp.com",
  projectId: "marque-page-75891",
  storageBucket: "marque-page-75891.firebasestorage.app",
  messagingSenderId: "96279408047",
  appId: "1:96279408047:web:a3a16b2187c82b1bba535a"
};

// Adresse de l'administrateur (doit être la même que dans firestore.rules).
export const ADMIN_EMAIL = "guinot.xavier89@gmail.com";

// Adresse publique de l'appli (sert aux liens d'invitation).
export const APP_URL = "https://xavierguinotvdt-cloud.github.io/marque-page/";

// Plan du salon : la bibliothèque vitrée, portes A à D, nombre d'étagères par porte.
export const PLAN = {
  piece: "Salon",
  meuble: "Bibliothèque vitrée",
  portes: { A: 4, B: 4, C: 4, D: 4 }
};

// Lieux de rangement proposés en dehors du meuble. D'autres peuvent être ajoutés depuis l'appli.
export const AUTRES_LIEUX = ["Chambre", "Salon du haut"];

// Délai avant le rappel de retour d'un livre prêté (en jours).
export const RAPPEL_JOURS = 30;
