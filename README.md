# CleverGoon 🔥

Ein Knopf, deine Streak, deine Goon Buddys.

CleverGoon ist eine kleine Web-App für dich und deine Freunde:

- **Ein Knopf:** Ein Tipp auf den Knopf legt eine neue Goon-Session an. Wer sich vertippt hat, kann es ein paar Sekunden lang rückgängig machen.
- **Tägliche Streak:** Jeder Tag mit mindestens einem Eintrag verlängert deine Streak. Wenn du gestern dabei warst und heute noch nicht, erinnert dich die App daran.
- **Pause-Streak:** Zählt die Tage seit deiner letzten Goon-Session, mit Pause-Rekord (deine längste Pause). Zu sehen auf der Startseite unter der Streak, im Profil, in der Monatsansicht (Pausentage grün, längste Pause im Monat) und in einer eigenen Rangliste bei den Goon Buddys.
- **Goon Buddys:** Freunde über den Benutzernamen suchen, Anfrage schicken, annehmen. Die Rangliste zeigt, wer die längste Streak hat und wer heute schon dabei war.
- **Gemeinsame Ziele:**
  - 🔢 **Anzahl:** Alle Goon-Sessions der Teilnehmer zählen zusammen, z. B. „50 Goon-Sessions in 7 Tagen“.
  - 🔥 **Streak:** Alle müssen an jedem Tag des Zeitraums dabei sein, z. B. „7 Tage am Stück“.
  - 🌿 **Längste Pausen-Streak:** Wer schafft im Zeitraum die meisten Tage am Stück ohne Goon-Session? Eine Rangliste zeigt den Stand, am Ende gewinnt die längste Pause.
- **Private Ziele:** Im Reiter Ziele gibt es „👥 Gemeinsam“ und „🔒 Privat“. Unter „Privat“ lassen sich alle Zieltypen (Anzahl, Streak, Pausen-Streak) nur für sich allein anlegen – niemand sonst sieht sie.
- **Profil:** Statistiken, Verlauf der letzten 17 Wochen mit Monatsansicht und die Rubrik „Hilfe & Infos“ (warum CleverGoon gegen die Sucht nach Selbstbefriedigung helfen kann und wo es Hilfe gibt).
- Installierbar auf dem Handy-Homebildschirm und startet auch offline.

Die einzelnen Einträge (Uhrzeiten) sieht nur man selbst. Buddys sehen nur Streak, Gesamtzahl und wann man zuletzt dabei war.

## Wie CleverGoon gegen die Sucht nach Selbstbefriedigung helfen kann

Wer das Gefühl hat, beim Masturbieren die Kontrolle zu verlieren, braucht vor allem eines: einen ehrlichen Blick auf das eigene Verhalten. Genau dabei hilft CleverGoon. Die App wertet nicht und verbietet nichts. Sie macht sichtbar, was sonst im Verborgenen bleibt.

- **Sichtbar machen statt verdrängen:** Jede Goon-Session wird mit einem Tipp festgehalten. Der Verlauf und die Monatsansicht im Profil zeigen schwarz auf weiß, wie oft es wirklich passiert. Viele unterschätzen das. Sich selbst zu beobachten (Selbstbeobachtung) ist ein bewährter erster Schritt, um ein Verhalten zu verändern.
- **Auslöser erkennen:** Bei jeder Session kannst du festhalten, was dich dazu gebracht hat, z. B. Langeweile, Stress, Einsamkeit, Gewohnheit oder etwas Gesehenes. Mit der Zeit erkennst du Muster („immer abends, wenn ich gestresst bin“). Wer seine Auslöser kennt, kann gezielt gegensteuern, etwa mit Sport, einem Spaziergang, einem Anruf bei einem Freund oder dem Handy außer Reichweite.
- **Ehrlich auf das Gefühl danach schauen:** Die App fragt, wie du dich danach fühlst, z. B. entspannt, leer, müde oder mit schlechtem Gewissen. Fühlt es sich danach oft schlecht an, ist das ein wichtiges Signal. Die eigenen Antworten von früher machen das greifbar.
- **Pausen sichtbar belohnen:** Die Pause-Streak zählt die Tage seit deiner letzten Goon-Session, und der Pause-Rekord zeigt deine längste Pause. So wird jeder Tag ohne Goon-Session zu einem kleinen Erfolg, den du siehst und an dem du wachsen kannst – „Neuer Pause-Rekord“ inklusive.
- **Regelmäßige Erinnerung an Pausen:** Nach jeder 5. Goon-Session erinnert dich CleverGoon daran, auch mal eine Goon-Pause einzulegen. Das unterbricht den Autopiloten und gibt dir einen Moment zum Nachdenken.
- **Nicht allein damit sein:** Über Goon Buddys könnt ihr euch gegenseitig begleiten. Wer will, teilt Angaben, und jeder entscheidet selbst, was öffentlich ist. Offen über ein Tabuthema zu sprechen nimmt Scham und Druck, und jemand an der Seite hilft beim Durchhalten. Ihr könnt euch auch gegenseitig bei euren Pause-Streaks anfeuern oder im Ziel „Längste Pausen-Streak“ gegeneinander antreten: Wer hält am längsten durch?
- **Privatsphäre schützt die Ehrlichkeit:** Alle Angaben sind standardmäßig privat und für jede Angabe einzeln einstellbar. Nur wer sich sicher fühlt, trägt ehrlich ein, und nur ehrliche Einträge helfen.

**Wichtig:** CleverGoon ersetzt keine Therapie. Wenn Selbstbefriedigung deinen Alltag, deine Beziehungen, deine Arbeit oder dein Wohlbefinden belastet und du es allein nicht in den Griff bekommst, hol dir Unterstützung. Das ist keine Schwäche. Mögliche Anlaufstellen sind deine Hausärztin bzw. dein Hausarzt, eine Psychotherapeutin bzw. ein Psychotherapeut, eine Suchtberatungsstelle in deiner Nähe oder eine Selbsthilfegruppe. Anonym und rund um die Uhr erreichst du in Deutschland die **TelefonSeelsorge** unter **0800 111 0 111** oder **0800 111 0 222** (kostenlos).

## Firebase einrichten (einmalig, ca. 10 Minuten)

1. Öffne die [Firebase-Konsole](https://console.firebase.google.com/) und klick auf **Projekt hinzufügen**. Als Name passt z. B. `clevergoon`. Google Analytics brauchst du nicht.
2. **Anmeldung:** Unter *Build → Authentication → Jetzt starten → Anmeldemethode*:
   - **E-Mail-Adresse/Passwort** aktivieren.
   - **Google** aktivieren und eine Support-E-Mail auswählen.
3. **Domain freigeben:** Unter *Authentication → Einstellungen → Autorisierte Domains* die Domain `nicoxlp.github.io` hinzufügen.
4. **Datenbank:** Unter *Build → Firestore Database → Datenbank erstellen*:
   - Standort in Europa wählen, z. B. `eur3`.
   - Im **Produktionsmodus** starten.
   - Dann im Tab **Regeln** den gesamten Inhalt von [`firestore.rules`](firestore.rules) einfügen und **Veröffentlichen** klicken.
   - Später geht das automatisch: Sobald das Secret `FIREBASE_SERVICE_ACCOUNT` hinterlegt ist, veröffentlicht die Action „Firestore-Regeln veröffentlichen“ jede Änderung an `firestore.rules` von selbst.
5. **Web-App registrieren:** Unter *Projekteinstellungen (Zahnrad) → Allgemein → Meine Apps* auf das Symbol `</>` klicken, einen Namen vergeben und die angezeigte `firebaseConfig` kopieren.
6. Die Werte in [`js/config.js`](js/config.js) bei `FIREBASE_CONFIG` eintragen. Diese Werte sind nicht geheim, geschützt werden die Daten durch die Regeln aus Schritt 4.

## Veröffentlichen (GitHub Pages)

1. Im Repository unter *Settings → Pages → Build and deployment* als **Source** die Option **GitHub Actions** wählen.
2. Jeder Push auf `main` veröffentlicht die App automatisch unter
   **https://nicoxlp.github.io/CleverGoon-App/**

## Lokal ausprobieren und testen

```bash
npm start   # startet http://localhost:5173
npm test    # testet die Streak- und Ziel-Logik
```

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `index.html`, `css/style.css` | Seite und Design (helles und dunkles Design folgen dem Gerät) |
| `js/app.js` | Oberfläche: Knopf, Buddys, Ziele, Profil |
| `js/db.js` | Anmeldung und Datenbank (Firebase) |
| `js/logic.js` | Streak- und Ziel-Berechnung ohne Firebase |
| `firestore.rules` | Sicherheitsregeln der Datenbank |
| `sw.js`, `manifest.webmanifest` | Installierbare App und Offline-Start |

## Push-Mitteilungen einrichten (einmalig)

Wenn jemand eine Goon-Session anlegt, bekommen seine bestätigten Buddys eine Mitteilung. Private Angaben und Fotos
stehen nie darin. Verschickt werden die Mitteilungen von einem kleinen, kostenlosen Cloudflare Worker (`push-worker/`),
der bei jedem Push auf `main` automatisch veröffentlicht wird – genau wie beim Vermietertagebuch.

1. **Cloudflare:** Unter *My Profile → API Tokens → Create Token* die Vorlage **„Edit Cloudflare Workers“** wählen und das Token kopieren.
   Die **Account ID** steht auf der Übersichtsseite von *Workers & Pages* rechts.
2. **GitHub → Repository → Settings → Secrets and variables → Actions:**
   - Unter **Secrets** anlegen: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` und `VAPID_PRIVATE_KEY` (geheimer VAPID-Schlüssel).
   - Unter **Variables** anlegen: `WORKER_ENABLED` = `true`.
3. **Actions → „Push-Mitteilungen veröffentlichen (Cloudflare)“ → Run workflow.**
4. In der App unter **Profil → Mitteilungen** einschalten. Auf dem iPhone geht das nur, wenn CleverGoon auf dem
   Home-Bildschirm liegt (Safari → Teilen → „Zum Home-Bildschirm“).

Der öffentliche VAPID-Schlüssel steht in `js/config.js` und `push-worker/wrangler.toml`, der geheime nur im GitHub-Secret.
