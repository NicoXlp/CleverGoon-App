// Löscht Fotos und Videos, die älter als 4 Wochen sind, damit der Speicher nicht vollläuft.
//   – Fotos und Videos von Goon-Sessions (privat, für Buddys und Einzelfreigaben)
//   – Fotos und Videos aus den Privatchats, auch nicht angesehene Goon-Hilfe
//   – Beiträge im GoonHub
// Bleiben erhalten: Profilbilder, Sticker, Sprachnachrichten und alle Angaben der Sessions.
// Läuft einmal täglich per GitHub Action (.github/workflows/cleanup.yml).
//
// Benötigtes GitHub-Secret: FIREBASE_SERVICE_ACCOUNT (JSON des Firebase-Dienstkontos)
// Aufruf lokal: node scripts/cleanup-media.mjs [--dry-run]
// Mit dem Emulator: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/cleanup-media.mjs

import admin from 'firebase-admin';

export const MAX_AGE_DAYS = 28;

/** Räumt auf und gibt zurück, was gelöscht wurde. */
export async function cleanupMedia(db, { now = Date.now(), dry = false } = {}) {
  const cutoff = now - MAX_AGE_DAYS * 864e5;
  const del = admin.firestore.FieldValue.delete();
  const w = db.bulkWriter();
  w.onWriteError((e) => { console.warn('Schreiben fehlgeschlagen', e.documentRef.path, e.message); return false; });
  const out = { sessionPhotos: 0, sessionVideos: 0, chatMedia: 0, chatChunks: 0, hubPosts: 0 };
  const remove = (ref) => { if (!dry) w.delete(ref); };
  const update = (ref, data) => { if (!dry) w.update(ref, data); };

  // Videos (alle mit Zeitstempel, auch wenn die Session schon fehlt)
  const vids = await db.collection('videos').where('at', '<', cutoff).get();
  const oldVideo = new Set();
  for (const v of vids.docs) {
    oldVideo.add(v.id);
    const chunks = await v.ref.collection('chunks').listDocuments();
    chunks.forEach(remove);
    remove(v.ref);
    out.sessionVideos++;
  }

  // Goon-Sessions mit Foto oder Video
  const users = await db.collection('users').listDocuments();
  for (const u of users) {
    const goons = await u.collection('goons').where('at', '<', cutoff).select('hasPhoto', 'hasVideo').get();
    for (const g of goons.docs) {
      const { hasPhoto, hasVideo } = g.data();
      if (!hasPhoto && !hasVideo && !oldVideo.has(g.id)) continue;
      if (hasPhoto) {
        remove(u.collection('goonPhotos').doc(g.id));
        remove(db.collection('sessionPhotos').doc(g.id));
        out.sessionPhotos++;
      }
      update(g.ref, { hasPhoto: false, hasVideo: false });
      // Eintrag für die Buddys: Foto/Video-Hinweis entfernen (falls vorhanden)
      const s = await db.collection('sessions').doc(g.id).get();
      if (s.exists && (s.get('pub.photo') || s.get('pub.video'))) update(s.ref, { 'pub.photo': del, 'pub.video': del });
      const grants = await db.collection('mediaGrants').where('sid', '==', g.id).get();
      grants.docs.forEach((x) => remove(x.ref));
    }
  }

  // Privatchats: Medien-Stücke …
  const chunks = await db.collection('chatChunks').where('createdAt', '<', cutoff).select().get();
  chunks.docs.forEach((c) => remove(c.ref));
  out.chatChunks = chunks.size;
  // … und die Nachrichten dazu (Vorschaubilder stehen in der Nachricht selbst)
  const msgs = await db.collection('messages').where('createdAt', '<', cutoff).get();
  for (const m of msgs.docs) {
    const d = m.data();
    if (d.expired) continue;
    if (d.media?.length) {
      update(m.ref, { media: del, expired: d.media.every((x) => x.kind === 'video') ? 'video' : 'photo' });
      out.chatMedia++;
    } else if (d.help?.kind === 'once' && !d.helpDone) {
      update(m.ref, { expired: true });
      out.chatMedia++;
    }
  }
  // GoonHub: alte Beiträge samt Foto-/Video-Stücken
  // (listDocuments liefert auch gelöschte Beiträge, unter denen noch Kommentare liegen)
  const hubRefs = await db.collection('hub').listDocuments();
  for (const ref of hubRefs) {
    const s = await ref.get();
    if (s.exists && (s.get('createdAt') || 0) >= cutoff) continue;
    if (s.exists) out.hubPosts++;
    if (!dry) await db.recursiveDelete(ref);
  }
  const hubChunks = await db.collection('hubChunks').where('createdAt', '<', cutoff).select().get();
  hubChunks.docs.forEach((d) => remove(d.ref));
  await w.close();
  return out;
}

// Direkt aufgerufen (nicht beim Import in Tests)
if (import.meta.url === `file://${process.argv[1]}`) {
  const { FIREBASE_SERVICE_ACCOUNT, FIRESTORE_EMULATOR_HOST } = process.env;
  if (!FIREBASE_SERVICE_ACCOUNT && !FIRESTORE_EMULATOR_HOST) {
    console.log('Aufräumen ist nicht eingerichtet (Secret FIREBASE_SERVICE_ACCOUNT fehlt), nichts zu tun.');
    process.exit(0);
  }
  admin.initializeApp(FIRESTORE_EMULATOR_HOST ? { projectId: 'clevergoon' } : { credential: admin.credential.cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
  const res = await cleanupMedia(admin.firestore(), { dry: process.argv.includes('--dry-run') });
  console.log('Gelöscht (älter als 4 Wochen):', JSON.stringify(res));
}
