// Veröffentlicht firestore.rules automatisch in Firebase – kein Kopieren in die Firebase Console mehr nötig.
// Läuft per GitHub Action (.github/workflows/rules.yml), sobald sich firestore.rules auf main ändert.
// Benötigt das GitHub-Secret FIREBASE_SERVICE_ACCOUNT (dasselbe wie für die geplanten Mitteilungen).

import admin from 'firebase-admin';
import { readFileSync } from 'node:fs';

const { FIREBASE_SERVICE_ACCOUNT } = process.env;
if (!FIREBASE_SERVICE_ACCOUNT) {
  console.log('Secret FIREBASE_SERVICE_ACCOUNT fehlt – Regeln bitte einmalig von Hand veröffentlichen (Anleitung im README).');
  process.exit(0);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
const source = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const rules = admin.securityRules();
const current = await rules.getFirestoreRuleset().catch(() => null);
if (current?.source?.[0]?.content === source) {
  console.log('Regeln sind bereits aktuell – nichts zu tun.');
} else {
  const r = await rules.releaseFirestoreRulesetFromSource(source);
  console.log('✅ Neue Regeln veröffentlicht:', r.name);
}
