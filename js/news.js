// „Neues“: Ankündigungen auf der Startseite.
// Neuen Eintrag OBEN einfügen → die Kachel zeigt immer den neuesten, ältere erreicht man per Scrollen.
// Pro Tag je ein Eintrag für „❗ Wichtiges“ (ganz oben), „✨ Neue Funktionen“ und „🛠️ Bug-Fixes“.
// Schreibweise der Texte: keine Gedankenstriche (– oder —) und keine Doppelpunkte, nur Punkt und Komma. Das Vermietertagebuch nicht erwähnen.
// Bereits angekündigte ids nicht ändern, sonst kommt die Mitteilung zu „Neues“ noch einmal.
// Jede Meldung braucht eine neue, eindeutige id. label: „✨ Neue Funktionen“, „🛠️ Bug-Fixes“ oder „❗ Wichtiges“.
// Ein Punkt kann einen Knopf haben: go = Reiter, zu dem er springt ('home' | 'buddies' | 'goals' | 'profile'), fb = 'bug' | 'wish' (öffnet „Wünsche & Anregungen“) oder hub = true (öffnet den GoonHub); btn = Beschriftung.
// Bitte keine Browser-APIs hier verwenden.
export const NEWS = [
  {
    id: '2026-12-03-fix',
    date: '2026-12-03',
    label: '🛠️ Bug-Fixes',
    items: [
      { icon: '⚡', title: 'Schneller und stabiler', text: 'Die App startet schneller, auch bei schlechtem Netz. GIFs im Chat und in den Kommentaren laden deutlich schneller. Videos in Entdecken starten auf dem iPhone sofort, statt erst nach ein paar Sekunden, und hängende Videos laden von selbst neu. Fotos und Videos belegen weniger Speicher, dadurch stürzt die App auch beim langen Scrollen nicht mehr ab.' },
      { icon: '🎯', title: 'Mehrere Themen gleichzeitig', text: 'In Entdecken wählst du die Themen jetzt in einer übersichtlichen Liste mit Häkchen. Du kannst bis zu vier Themen auf einmal wählen, zum Beispiel Muscle und Cumshot. Dann siehst du nur GIFs, die zu allen passen.', hub: true, btn: 'Ausprobieren' },
      { icon: '🆕', title: 'Viele neue Themen', text: 'Neu für alle sind Gang Bang, Bukkake, Facecum, Cum, German, Uniform, American Cum und Canadian Cum. Nur bei Gay gibt es zusätzlich Men Cum, German Muscle, American Muscle, Canadian Muscle, Sauna, Gym, Outdoor, Gemeinsames Wichsen, Police und Feuerwehrmann. Insgesamt gibt es außerdem mehr GIFs.', hub: true, btn: 'Zum GoonHub' },
      { icon: '❤️', title: 'Eigener Reiter für Gefällt mir', text: 'Deine gelikten GIFs findest du jetzt im eigenen Reiter „❤️ Gefällt mir“ oben im GoonHub, nicht mehr in der Themenauswahl.' },
      { icon: '🫧', title: 'Linsen zum Ziehen', text: 'Die Glas-Linsen bei den Reitern und Kategorien im GoonHub lassen sich jetzt mit dem Finger ziehen, genau wie in der Navigationsleiste.' },
      { icon: '🧹', title: 'Passendere Inhalte', text: 'Bei Gay tauchen keine Hetero-Inhalte mehr auf. Transgender, Furry, Femboy und Asia Inhalte werden ausgeblendet, wenn sie in den Hashtags stehen.' },
      { icon: '🐻', title: 'Neue Themen in Entdecken', text: 'Bei Gay und Bi gibt es jetzt Hairy Chest und Hairy, nur bei Gay zusätzlich Shredded, Sixpack und Big Dick.', hub: true, btn: 'Zum GoonHub' },
      { icon: '🤖', title: 'Keine KI GIFs mehr', text: 'GIFs, die mit künstlicher Intelligenz erstellt wurden, werden in Entdecken nicht mehr angezeigt.' },
      { icon: '❤️', title: 'Gefällt mir bleibt für immer', text: 'Alles, was du in Entdecken likst, bleibt dauerhaft unter „❤️ Gefällt mir“ gespeichert und wird nie automatisch gelöscht.' },
      { icon: '#️⃣', title: 'Hashtags und Creator antippen', text: 'Tippe auf einen Hashtag, um alle passenden GIFs zu sehen. Mit einem Tipp auf den Namen des Creators kommst du zu seinem Profil.' },
      { icon: '🫧', title: 'Unauffälligere Knöpfe im GoonHub', text: 'Knöpfe und Leisten im GoonHub sind jetzt durchsichtiger, wie die Kacheln auf der Startseite. So stören sie weniger und sind trotzdem da.' },
    ],
  },
  {
    id: '2026-12-03-neu',
    date: '2026-12-03',
    label: '✨ Neue Funktionen',
    items: [
      { icon: '🔥', title: 'GoonHub Entdecken', text: 'Im GoonHub gibt es neben „Buddys“ jetzt den Reiter „Entdecken“. Dort wischst du durch Porn GIFs aus dem Internet, passend zu deiner Kategorie Gay, Bi oder Hetero. Oben wählst du ein Thema, zum Beispiel Cumshot, Blowjob, Wichsen, Anal oder Solo, bei Gay zusätzlich Muscle und Anzüge. Jeden Tag kommen frische GIFs dazu, ältere fallen heraus. Die Videos starten jetzt deutlich schneller.', hub: true, btn: 'Zum GoonHub' },
      { icon: '❤️', title: 'Liken, reagieren und Gefällt mir', text: 'Jedes GIF in Entdecken kannst du mit dem Herz oder per Doppeltippen liken und mit Emojis reagieren. Alles, was du gelikt hast, findest du im Reiter „❤️ Gefällt mir“ wieder. Diese Liste siehst nur du.', hub: true, btn: 'Ausprobieren' },
      { icon: '👀', title: 'Freie Sicht im GoonHub', text: 'Nach ein paar Sekunden blenden sich Knöpfe und Texte im GoonHub aus, damit du das Video ungestört siehst. Einmal antippen holt alles zurück, ohne dass das Video anhält.' },
      { icon: '🙈', title: 'NSFW Inhalte ausschalten', text: 'Wer generell keine NSFW Inhalte sehen will, kann sie unter Profil › Inhalte ausschalten. Dann verschwinden der GoonHub und alle Körperbilder, auch das eigene. Du kannst sie jederzeit wieder anschalten.', go: 'profile', btn: 'Zur Einstellung' },
    ],
  },
  {
    id: '2026-12-02-neu-2',
    date: '2026-12-02',
    label: '✨ Neue Funktionen',
    items: [
      { icon: '📸', title: 'Rückblicke als Bild teilen', text: 'Jeden Monats- und Jahresrückblick kannst du jetzt als schönes Bild gestalten. Tippe im Rückblick auf „Als Bild teilen“ und wähle eines von fünf Designs, Nacht, Sonnenuntergang, Ozean, Hell oder Neon. Danach teilst du das Bild direkt oder speicherst es in deiner Galerie.', go: 'profile', btn: 'Zu den Rückblicken' },
      { icon: '📊', title: 'Monats- und Jahresrückblicke', text: 'Zum Ende jedes Monats bekommst du einen Rückblick mit Monatsbilanz, am 31. Dezember zusätzlich deinen Jahresrückblick. Er fasst alle Zahlen zusammen, von Goon-Sessions und Pausen über deine längste Serie bis zu den Horny-Momenten, und zieht Bilanz, ob du im gesunden Rahmen warst oder eher zu viel gegoont hast. Alle Rückblicke findest du jederzeit im Profil unter „Rückblicke“, getrennt nach Jahren und Monaten.', go: 'profile', btn: 'Zu den Rückblicken' },
      { icon: '🎞️', title: 'GIFs verschicken, posten und kommentieren', text: 'GIFs gehen jetzt an drei Stellen. Im Privatchat tippst du auf den Sticker-Knopf und dann auf „GIF suchen“, eigene GIFs schickst du über den Foto-Knopf. Im GoonHub kannst du GIFs als Beitrag posten, einfach beim Posten ein GIF aus deinen Bildern auswählen. In den Kommentaren im GoonHub tippst du auf „GIF“, suchst ein passendes aus oder wählst ein eigenes GIF vom Handy. Eigene GIFs bleiben überall animiert.', go: 'buddies', btn: 'Zu den Chats' },
      { icon: '🧊', title: 'Streak auf Eis', text: 'Deine Streak geht nicht mehr verloren. Verpasst du einen Tag, wird sie eingefroren und ist auf Eis, bis du die nächste Goon-Session anlegst. Dann läuft sie genau da weiter, wo sie aufgehört hat. Auf der Startseite und im Profil siehst du, seit wann sie auf Eis ist, und in der Monatsansicht sind die Tage auf Eis blau umrandet.', go: 'profile', btn: 'Zur Statistik' },
    ],
  },
  {
    id: '2026-12-01-neu-2',
    date: '2026-12-01',
    label: '✨ Neue Funktionen',
    items: [
      { icon: '💬', title: 'Privatchats', text: 'Schreib deinen Goon Buddys jetzt direkt. Im Reiter Buddys oben auf „💬 Chats“ tippen oder im Profil eines Buddys auf „Nachricht“. Du kannst Sprachnachrichten aufnehmen, Fotos und Videos senden, auf Nachrichten antworten und mit Emojis reagieren. Aus deinen eigenen Fotos machst du eigene Sticker. Den Chat seht nur ihr beide, und unter Profil › Mitteilungen kannst du die Chat-Mitteilungen einzeln an- und ausschalten.', go: 'buddies', btn: 'Zu den Chats' },
      { icon: '🧹', title: 'Fotos und Videos nach 4 Wochen gelöscht', text: 'Damit der Speicher nicht vollläuft, werden Fotos und Videos aus der ganzen App nach 4 Wochen automatisch gelöscht, egal ob in Goon-Sessions oder in Chats. Deine Goon-Sessions mit allen anderen Angaben bleiben erhalten, ebenso Profilbilder, Sticker und Sprachnachrichten.' },
      { icon: '🥵', title: 'Horny-Counter', text: 'Unter dem Goon-Knopf gibt es jetzt den Knopf „Horny“. Tipp ihn an, wenn du horny warst, aber nicht gegoont hast. Deine Pause-Streak bleibt dabei bestehen. Im Profil und in der Monatsansicht siehst du, wie oft du stark geblieben bist. Deine Buddys sehen es auch, unter Profil › Privatsphäre kannst du es privat stellen.', go: 'profile', btn: 'Statistik ansehen' },
    ],
  },
  {
    id: '2026-11-30-wichtig-push',
    date: '2026-11-30',
    label: '❗ Wichtiges',
    items: [
      { icon: '🔔', title: 'Mitteilungen einschalten', text: 'Damit du erfährst, wenn deine Buddys eine Goon-Session anlegen, es Neues gibt oder deine Streak um Mitternacht zu enden droht (Erinnerung um 22 Uhr), schalte unter Profil › Mitteilungen den Schalter ein und tippe bei der Frage deines Handys auf „Erlauben“. Auf dem iPhone geht das nur, wenn CleverGoon auf dem Home-Bildschirm liegt (Safari › Teilen › „Zum Home-Bildschirm“).', go: 'profile', btn: 'Zu den Mitteilungen' },
    ],
  },
  {
    id: '2026-11-30-wuensche',
    date: '2026-11-30',
    label: '✨ Neue Funktionen',
    items: [
      { icon: '❄️', title: 'Es schneit', text: 'In der ganzen App rieselt jetzt bis zum 26. Dezember leise Schnee, sogar schon in der Startanimation.' },
      { icon: '🎅', title: 'Weihnachtsmützen', text: 'Passend zum Winter trägt jedes Profilbild bis zum 26. Dezember eine kleine Weihnachtsmütze.', go: 'buddies', btn: 'Buddys ansehen' },
      { icon: '🎄', title: 'Farbschema „Weihnachten“', text: 'Festliches Farbschema in Weihnachtsrot, Tannengrün und warmem Gold, nur bis zum 26. Dezember. 💡 Am schönsten wirkt es, wenn die App auf „Dunkel“ eingestellt ist.', go: 'profile', btn: 'Farbschema wählen' },
      { icon: '🐞', title: 'Bugs melden', text: 'Etwas funktioniert nicht? Melde es direkt auf der Startseite unter „Wünsche & Anregungen“.', fb: 'bug', btn: 'Bug melden' },
      { icon: '💡', title: 'Wünsche äußern', text: 'Dir fehlt eine Funktion? Schreib sie auf, sie landet direkt beim Entwickler zum Umsetzen. Du bekommst Bescheid, sobald sich etwas tut.', fb: 'wish', btn: 'Wunsch äußern' },
      { icon: '🔒', title: 'Private Ziele', text: 'Im Reiter Ziele gibt es jetzt „👥 Gemeinsam“ und „🔒 Privat“. Unter „Privat“ legst du jedes Ziel, egal ob Anzahl, Streak oder Pause, nur für dich an. Niemand sonst sieht es.', go: 'goals', btn: 'Zu den Zielen' },
      { icon: '🌿', title: 'Pause-Streak und Ziel „Längste Pausen-Streak“', text: 'Die Pause-Streak zählt die Tage seit deiner letzten Goon-Session, mit Pause-Rekord, eigener Rangliste bei den Buddys und grünen Pausentagen in der Monatsansicht. Neu bei den Goon-Zielen ist die längste Pausen-Streak. Wer im Zeitraum die längste Pause schafft, gewinnt. 🏆', go: 'goals', btn: 'Ziel anlegen' },
      { icon: '📅', title: 'Monatsansicht im Verlauf', text: 'Im Profil zeigt der Verlauf jetzt auch einen Monatskalender. Blättere durch die Monate und tippe auf einen Tag, um die Goon-Sessions dieses Tages zu sehen.', go: 'profile', btn: 'Zum Verlauf' },
      { icon: '🔥', title: 'Streak-Erinnerung', text: 'Hast du bis 22 Uhr noch keine Goon-Session eingetragen, erinnert dich CleverGoon, bevor deine Streak um Mitternacht endet. Unter Profil › Mitteilungen kannst du jede Mitteilungsart einzeln an- und ausschalten.', go: 'profile', btn: 'Zu den Mitteilungen' },
      { icon: '🏠', title: 'Neue Startseite', text: 'Auf einen Blick siehst du Neuigkeiten, deine Buddys, eure Ziele und deine letzten Goon-Sessions.' },
      { icon: '💦', title: 'Details zu jeder Goon-Session', text: 'Nach dem Drücken kannst du festhalten, wie du dich danach fühlst, was dich dazu gebracht hat, ob du einen Orgasmus hattest, wie viel es war und ein Foto. Jede Angabe kannst du privat oder öffentlich stellen. Fertige Sessions findest du unten auf der Startseite und im Profil, dort kannst du sie auch nachträglich ergänzen.' },
      { icon: '🫂', title: 'Sessions deiner Buddys', text: 'Tipp in der Rangliste auf einen Buddy, um sein Profil und seine letzten Goon-Sessions mit den öffentlichen Angaben zu sehen.' },
      { icon: '👤', title: 'Dein Profil', text: 'Profilbild, Anzeigename, Farbe und Emoji, dazu Pronomen, Sexualität und Penisgröße, jeweils privat oder öffentlich. Du findest alles unter Profil › „Profil bearbeiten“.', go: 'profile', btn: 'Profil bearbeiten' },
      { icon: '🟢', title: 'Online-Status', text: 'Ein grüner Punkt am Profilbild zeigt, wer gerade online ist. Unter Profil › Privatsphäre kannst du deinen Status verbergen.' },
      { icon: '🎨', title: 'Neues Design und Farbschemata', text: 'Neue Glas-Optik, eine Navigationsleiste mit verschiebbarer Linse und mehrere Farbschemata unter Profil › Darstellung.' },
    ],
  },
  {
    id: '2026-11-30-fixes',
    date: '2026-11-30',
    label: '🛠️ Bug-Fixes',
    items: [
      { icon: '⚡', title: 'Startet sofort und läuft flüssiger', text: 'Die App zeigt beim Öffnen sofort deinen letzten Stand, Reiterwechsel hängen nicht mehr und es laufen keine unnötigen Animationen im Hintergrund.' },
      { icon: '🪟', title: 'Fenster öffnen sich sauberer', text: 'Fenster schweben jetzt zwischen Statusleiste und Navigationsleiste, die Seite dahinter scrollt nicht mehr mit, und Tippen daneben schließt sie.' },
      { icon: '🔍', title: 'Kein versehentliches Zoomen', text: 'Doppeltippen und Zwei-Finger-Zoom sind abgeschaltet.' },
      { icon: '📱', title: 'Startseite auf kleinen Handys', text: 'Auf schmalen Bildschirmen wie dem iPhone SE ragt die Startseite nicht mehr seitlich über den Rand.' },
    ],
  },
];
