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
    id: '2026-12-01-neu-2',
    date: '2026-12-01',
    label: '✨ Neue Funktionen',
    items: [
      { icon: '🏷️', title: 'Tags für deine Buddys', text: 'Im Profil eines Buddys kannst du jetzt Tags vergeben, zum Beispiel „Würde Sex haben wollen“, „Finde ich heiß“ oder „Heimlicher Crush“. Du kannst mehrere auswählen. Die Tags siehst nur du, als kleine Emojis neben dem Namen in der Rangliste.', go: 'buddies', btn: 'Zu den Buddys' },
      { icon: '📅', title: 'Treffen ausmachen', text: 'Im Privatchat lädst du über den Kalender-Knopf zu einem Treffen für Sex oder einen Blowjob ein, mit Zeitpunkt, Ort und Nachricht. Dein Buddy kann zusagen oder ablehnen, und du kannst eine offene Einladung jederzeit zurückziehen. Die Einladung seht nur ihr beide.', go: 'buddies', btn: 'Zu den Chats' },
      { icon: '🔞', title: 'GoonHub', text: 'Neu auf der Startseite. Im GoonHub wischst du im Vollbild durch Nacktfotos und Goon-Videos, Video für Video. Du siehst dabei nur, was deine bestätigten Buddys posten, und nur sie sehen deine Beiträge. Mit Doppeltippen gibst du ein Herz. Der GoonHub ist erst ab 18 Jahren zugänglich, und wie alle Fotos und Videos werden Beiträge nach 4 Wochen automatisch gelöscht.', hub: true, btn: 'GoonHub öffnen' },
      { icon: '💬', title: 'Privatchats', text: 'Schreib deinen Goon Buddys jetzt direkt. Im Reiter Buddys oben auf „💬 Chats“ tippen oder im Profil eines Buddys auf „Nachricht“. Du kannst Sprachnachrichten aufnehmen, Fotos und Videos senden, auf Nachrichten antworten und mit Emojis reagieren. Aus deinen eigenen Fotos machst du eigene Sticker. Den Chat seht nur ihr beide, und unter Profil › Mitteilungen kannst du die Chat-Mitteilungen einzeln an- und ausschalten.', go: 'buddies', btn: 'Zu den Chats' },
      { icon: '🆘', title: 'Goon-Hilfe', text: 'Im Privatchat kannst du über den SOS-Knopf bei einem Goon Buddy Goon-Hilfe anfragen. Dein Buddy kann dir dann ein Dickpic oder ein Goon-Video schicken oder die Anfrage ablehnen. Goon-Hilfe lässt sich nur ein einziges Mal ansehen und wird sofort nach dem Schließen gelöscht.', go: 'buddies', btn: 'Zu den Chats' },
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
