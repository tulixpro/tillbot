# TILLBOT Discord Bot

Ein separater Discord-Bot zum Testen von TILLBOT-Modellen, Melden von Fehlern, Erstellen privater Support-Tickets und Veröffentlichen von Admin-Ankündigungen.

## Slash-Befehle

- /ask frage: – TILLBOT fragen; Antwort wird privat angezeigt.
- /model modell: – persönliches Standardmodell wählen.
- /report titel: beschreibung: – privaten Support-Thread eröffnen.
- /status – öffentlichen Wartungsstatus des Backends prüfen.
- /announce nachricht: – Ankündigung im festgelegten Kanal senden; nur Mitglieder mit Server verwalten.

Der Bot verwendet nur Slash-Commands und benötigt keinen Message-Content-Intent. Der Modellwunsch wird bis zum Neustart im Speicher gehalten. KI-Anfragen werden nicht als Chatverlauf gespeichert.

## Lokal starten

Voraussetzungen: Node.js 20 oder neuer.

1. Im Discord Developer Portal eine Application namens TILLBOT erstellen und einen Bot-User anlegen.
2. Unter OAuth2 → URL Generator die Scopes bot und applications.commands auswählen. Berechtigungen: View Channels, Send Messages, Create Private Threads, Send Messages in Threads und Manage Threads.
3. .env.example nach .env kopieren und Werte eintragen. Niemals echte Tokens in GitHub oder öffentlichen Chats teilen.
4. Im Ordner discord-bot: npm install, npm run check und npm start ausführen.
5. Für den ersten Test DISCORD_GUILD_ID eintragen, damit Slash-Commands sofort im Testserver registriert werden.

## Support konfigurieren

- Erstelle einen Textkanal, z. B. #tillbot-support, und setze seine ID als SUPPORT_CHANNEL_ID.
- Gib der Bot-Rolle Rechte zum Anzeigen des Kanals, Erstellen privater Threads, Verwalten von Threads und Schreiben in Threads.
- Optional eine Support-Rolle als SUPPORT_ROLE_ID eintragen, damit sie im Ticket erwähnt wird.
- Für den tatsächlichen Zugriff auf private Threads die zuständigen Support-Mitarbeiter-IDs kommasepariert in SUPPORT_USER_IDS eintragen.
- Der Bot muss den Support-Kanal sehen können.

## Render Background Worker

Den Ordner discord-bot als separaten Background Worker deployen:
- Root Directory: discord-bot
- Build Command: npm install
- Start Command: npm start
- Runtime: Node, Version 20 oder neuer
- Environment: Werte aus .env.example in Render setzen.

Der Bot benötigt einen dauerhaft laufenden Worker. Secrets nur in Render Environment Variables eintragen, niemals in Git committen.

## Modelle und Datenschutz

Die Modellliste ist auf die drei in TILLBOT bereits freigegebenen Modelle begrenzt. Anfragen gehen vom Worker direkt an die Groq OpenAI-kompatible API. Groq-Schlüssel bleiben serverseitig. Nutzer sollen keine Passwörter, API-Schlüssel oder privaten Daten senden.

Der Bot verschickt keine ungefragten Direktnachrichten. KI-Antworten, Status und Ticketbestätigungen sind privat. Nur /announce postet öffentlich und ist auf Server-Admins beschränkt.
