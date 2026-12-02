// ─────────────────────────────────────────────────────────────────────────────
//  Firebase-Konfiguration für CleverGoon
//
//  Trage hier die Web-Konfiguration deines Firebase-Projekts ein
//  (Firebase-Konsole → Projekteinstellungen → Allgemein → „Meine Apps“ → Web-App).
//  Anleitung: README.md → „Firebase einrichten“.
//
//  Diese Werte sind nicht geheim – geschützt werden die Daten durch
//  firestore.rules und die Anmeldung.
// ─────────────────────────────────────────────────────────────────────────────

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBZUELWq8WVvFmSYGCe1gqTCW9x6ytjpHQ",
  authDomain: "clevergoon.firebaseapp.com",
  projectId: "clevergoon",
  storageBucket: "clevergoon.firebasestorage.app",
  messagingSenderId: "433972391973",
  appId: "1:433972391973:web:12fd658bde402b91a38fcc"
};

// ─── Push-Mitteilungen an die Goon Buddys ────────────────────────────────────
// Öffentlicher VAPID-Schlüssel (nicht geheim; der geheime liegt nur als GitHub-Secret beim Push-Dienst)
export const VAPID_PUBLIC_KEY = "BIT2oqeOBSqMMImelr9o6Y-LI6KcN-PUZt5RSkd9B_DXLv1XQ6Ac7F3qZrSkAVuyFwVTJUiHdm0aRkbFriuXgDE";
// Push-Dienst (Cloudflare Worker aus push-worker/). Anleitung: README → „Push-Mitteilungen einrichten“
export const PUSH_WORKER_URL = "https://clevergoon-push.niccoseiddel-2001.workers.dev";

// Wünsche & Anregungen werden an dieses Konto zugestellt (Benutzername). Steht auch in firestore.rules und push-worker/wrangler.toml.
export const FEEDBACK_OWNER = "notsonico";

// GIF-Suche (GIPHY) für Privatchat und GoonHub-Kommentare. Der Schlüssel liegt geheim beim Push-Dienst
// (Cloudflare › Workers › clevergoon-push › Einstellungen › Secret GIPHY_API_KEY). Hier bleibt er leer.
// Nur falls kein Push-Dienst genutzt wird, kann hier ein (dann öffentlicher) Schlüssel stehen.
export const GIPHY_API_KEY = '';
