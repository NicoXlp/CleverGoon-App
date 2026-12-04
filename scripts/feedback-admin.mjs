// Verwaltung von „Wünsche & Anregungen“ per GitHub Action (.github/workflows/feedback-admin.yml).
//   export: offene Meldungen VERSCHLÜSSELT ausgeben (das Repository ist öffentlich, Protokolle sind für alle sichtbar).
//           Verschlüsselt wird mit einem öffentlichen RSA-Schlüssel (Eingabe), nur der Besitzer des privaten
//           Schlüssels kann die Datei öffnen. Im Protokoll steht nur die Anzahl.
//   done:   Meldungen (ids) auf „erledigt“ stellen und der meldenden Person eine Mitteilung schicken.
//
// Benötigte Secrets: FIREBASE_SERVICE_ACCOUNT, VAPID_PRIVATE_KEY (nur für die Mitteilungen)

import admin from 'firebase-admin';
import { writeFileSync } from 'node:fs';
import { publicEncrypt, randomBytes, createCipheriv, constants } from 'node:crypto';
import { sendPush } from '../push-worker/src/webpush.js';
import { VAPID_PUBLIC_KEY } from '../js/config.js';

const { FIREBASE_SERVICE_ACCOUNT, VAPID_PRIVATE_KEY, MODE, PUBKEY, IDS } = process.env;
if (!FIREBASE_SERVICE_ACCOUNT) { console.log('Secret FIREBASE_SERVICE_ACCOUNT fehlt.'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
const db = admin.firestore();

if (MODE === 'export') {
  if (!PUBKEY) { console.log('Öffentlicher Schlüssel fehlt.'); process.exit(1); }
  const snap = await db.collection('feedback').where('status', 'in', ['open', 'doing']).get();
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.createdAt - b.createdAt);
  const key = randomBytes(32), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(JSON.stringify(items), 'utf8'), c.final()]);
  const pem = Buffer.from(PUBKEY, 'base64').toString('utf8');
  const ek = publicEncrypt({ key: pem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, key);
  const enc = JSON.stringify({ key: ek.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') });
  writeFileSync('feedback.enc.json', enc);
  // Zusätzlich als Anmerkungen (nur verschlüsselt, in kleinen Stücken, GitHub kürzt lange Anmerkungen), abrufbar über die GitHub-Schnittstelle
  const b64 = Buffer.from(enc).toString('base64'), size = 2500, n = Math.ceil(b64.length / size);
  for (let i = 0; i < n; i++) console.log(`::notice title=fbexport ${i + 1}/${n}::${b64.slice(i * size, (i + 1) * size)}`);
  console.log(`${items.length} offene Meldung(en) verschlüsselt exportiert.`);
} else if (MODE === 'gifcheck') {
  // GIF-Suche über den Push-Dienst prüfen (wie die App, mit deren Origin)
  const { PUSH_WORKER_URL } = await import('../js/config.js');
  const h = { headers: { Origin: 'https://nicoxlp.github.io' } };
  const st = await fetch(`${PUSH_WORKER_URL}/gifs?type=status`, h).then((r) => r.json()).catch((e) => ({ error: String(e) }));
  console.log('status:', JSON.stringify(st));
  for (const path of ['type=trending', 'type=search&q=hallo']) {
    const r = await fetch(`${PUSH_WORKER_URL}/gifs?${path}`, h);
    const j = await r.json().catch(() => ({}));
    console.log(path, '→ HTTP', r.status, 'GIFs:', (j.data || []).length, j.error ? `Fehler ${j.error} ${j.status || ''}` : '', (j.data || [])[0]?.images?.fixed_width?.url ? 'erste URL ok' : '');
  }
} else if (MODE === 'diag') {
  // Einstellungen der Anmeldung prüfen (ohne Geheimnisse auszugeben)
  const { access_token: token } = await admin.app().options.credential.getAccessToken();
  const get = async (path) => { const r = await fetch(`https://identitytoolkit.googleapis.com/admin/v2/projects/${process.env.PROJECT || 'clevergoon'}/${path}`, { headers: { Authorization: `Bearer ${token}` } }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const cfg = await get('config');
  console.log('config:', cfg.status, 'authorizedDomains =', JSON.stringify(cfg.body.authorizedDomains || null));
  const g = await get('defaultSupportedIdpConfigs/google.com');
  console.log('google.com:', g.status, 'enabled =', g.body.enabled ?? null, 'clientId gesetzt =', !!g.body.clientId, g.body.error ? `Fehler ${g.body.error.status}` : '');
} else if (MODE === 'done') {
  const ids = String(IDS || '').split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z0-9]{1,64}$/.test(s));
  if (!ids.length) { console.log('Keine gültigen ids.'); process.exit(1); }
  const vapid = VAPID_PRIVATE_KEY ? { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: 'https://nicoxlp.github.io/CleverGoon-App/' } : null;
  let done = 0, pushed = 0;
  for (const id of ids) {
    const ref = db.collection('feedback').doc(id);
    const s = await ref.get();
    if (!s.exists) { console.log('Nicht gefunden:', id); continue; }
    const f = s.data();
    await ref.update({ status: 'done', statusAt: Date.now() });
    done++;
    if (!vapid || !f.author) continue;
    const msg = { title: `${f.kind === 'bug' ? 'Dein Bug' : 'Dein Wunsch'} ist ✅ erledigt`, body: String(f.title || '').slice(0, 140), tag: `fb-${id}`, tab: 'home' };
    const subs = await db.collection('pushSubs').doc(f.author).collection('subs').get();
    for (const d of subs.docs) {
      const sub = d.data();
      try {
        const res = await sendPush({ endpoint: sub.endpoint, keys: sub.keys }, msg, vapid, { ttl: 4 * 3600 });
        if (res.ok) pushed++;
        else if (res.status === 404 || res.status === 410) await d.ref.delete().catch(() => {});
      } catch { /* ein Gerät ohne Erfolg ist kein Fehler */ }
    }
  }
  console.log(`${done} Meldung(en) auf erledigt gestellt, ${pushed} Mitteilung(en) verschickt.`);
} else {
  console.log('MODE muss export, done oder diag sein.'); process.exit(1);
}
process.exit(0);
