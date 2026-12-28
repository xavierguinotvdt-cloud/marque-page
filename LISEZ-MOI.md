# Le Marque-page

Appli web de la bibliothèque familiale : catalogue, plan du salon, scan des codes-barres, prêts aux proches avec rappel par e-mail, lectures et envies de chacun, export de l'inventaire.

- Adresse : https://xavierguinotvdt-cloud.github.io/marque-page/
- Données : Firebase (projet `marque-page-75891`), Firestore + connexion par e-mail.
- E-mails : le robot `.github/workflows/emails.yml` tourne toutes les heures et envoie, depuis le compte Gmail, les e-mails déposés par l'appli (invitations, demandes d'emprunt, réponses) et les rappels de retour.

## Contenu du dépôt
- `app/` : l'appli (mise en ligne automatiquement sur GitHub Pages à chaque modification).
- `app/config.js` : réglages (Firebase, plan du salon, délai de rappel).
- `firestore.rules` : règles de sécurité, à coller dans la console Firebase (Firestore > Règles).
- `mailer/` : robot d'envoi des e-mails.

## Secrets GitHub nécessaires (Settings > Secrets and variables > Actions)
- `FIREBASE_SERVICE_ACCOUNT` : contenu du fichier de clé du compte de service Firebase.
- `GMAIL_USER` : adresse Gmail d'envoi.
- `GMAIL_APP_PASSWORD` : mot de passe d'application Gmail (16 lettres).

Le fichier d'import de la liste n'est pas dans le dépôt (il est public) : il s'importe depuis l'écran Administration de l'appli.

Remarque : GitHub met en pause les tâches planifiées d'un dépôt public sans activité pendant 60 jours. Si les e-mails ne partent plus, ouvrez l'onglet Actions et réactivez « Envoi des e-mails ».
