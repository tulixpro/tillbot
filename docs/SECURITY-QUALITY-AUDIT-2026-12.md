# TILLBOT – Sicherheits- und Qualitätsprüfung

**Stand:** 04.12.2026  
**Prüfumfang:** statische Prüfung des GitHub-Branches `main`; kein Zugriff auf Render-Geheimnisse, Produktionsdatenbank, Browser-Sitzungen oder Mobilgeräte.

> Dies ist ein technischer Code-Review und kein Penetrationstest, keine Zertifizierung und keine Garantie, dass TILLBOT sicher ist.

## Kurzfazit

Es gibt bereits sinnvolle Schutzmaßnahmen: Passwörter werden mit bcrypt (Kostenfaktor 12) gehasht, JWTs werden serverseitig mit HS256 geprüft, Passwort-Reset-Tokens werden gehasht und einmalig verbraucht, Chat-Abfragen sind an die jeweilige User-ID gebunden und SQL-Abfragen verwenden überwiegend Parameter. Admin-Routen besitzen serverseitige Rollenprüfungen. Helmet, API-Anfragelimits und `Cache-Control: no-store` für API-Antworten sind vorhanden.

Es bestehen trotzdem mehrere relevante Rest-Risiken. Die bisherige Admin-Sicherheitsprüfung hat einige Schutzmaßnahmen pauschal als bestanden gezählt. Diese Prüfung wurde überarbeitet: Warnungen werden nun ausdrücklich ausgewiesen und nicht mehr als bestandene Checks gezählt.

## Befunde nach Priorität

### Hoch – JWT im localStorage

**Beobachtung:** Das Frontend liest und speichert das sieben Tage gültige JWT in `localStorage` unter `tb-token`.

**Risiko:** Falls durch eine XSS-Schwachstelle fremdes JavaScript auf der Website ausgeführt wird, könnte es den Token auslesen und bis zum Ablauf verwenden. In den geprüften Chat-Renderpfaden werden Nachrichten überwiegend über `textContent` aufgebaut; das ist gut, beweist aber nicht, dass die gesamte Website frei von XSS ist.

**Empfohlene Maßnahme:** Sitzung auf Secure-/HttpOnly-/SameSite-Cookies umstellen und passende CSRF-Abwehr ergänzen. Das ist eine Architekturänderung und sollte separat mit Login, Logout, Passwort-Reset und allen API-Routen getestet werden.

### Hoch – keine restriktive CSP für die HTML-Oberfläche

**Beobachtung:** Helmet ist aktiv, aber `contentSecurityPolicy: false` ist global gesetzt. Für `/api` wird eine restriktive CSP ergänzt; für die HTML-Oberfläche setzt dieser Express-Code keine CSP.

**Risiko:** Eine Content-Security-Policy kann die Auswirkungen bestimmter XSS-Angriffe begrenzen. Die Seite enthält Inline-Skripte und Inline-Styles; eine strenge CSP lässt sich deshalb nicht einfach aktivieren, ohne die Oberfläche zu testen bzw. Inline-Code auf Nonces/Hashes oder externe Dateien umzustellen.

**Empfohlene Maßnahme:** CSP zunächst im Report-Only-Modus auf der tatsächlich ausgelieferten Website testen, erlaubte Quellen dokumentieren und schrittweise verschärfen.

### Mittel – PostgreSQL-Zertifikatsprüfung deaktiviert

**Beobachtung:** `database.js` setzt für Produktion `ssl: { rejectUnauthorized: false }`.

**Risiko:** Die Verbindung verwendet TLS, prüft aber das Serverzertifikat nicht. Dadurch wird die Identität des Datenbankservers nicht vollständig verifiziert.

**Empfohlene Maßnahme:** Render-PostgreSQL-Verbindungsanforderungen prüfen und Zertifikatsprüfung mit einer passenden CA aktivieren. Nicht blind umstellen: erst in einer Testumgebung verifizieren, damit der Produktivserver nicht seine Datenbankverbindung verliert.

### Mittel – Rate-Limits verwenden keinen gemeinsamen Speicher

**Beobachtung:** `express-rate-limit` wird ohne gemeinsamen Store konfiguriert.

**Risiko:** Zähler liegen im Speicher des jeweiligen Node-Prozesses. Neustarts setzen sie zurück; mehrere Instanzen teilen keine Limits.

**Empfohlene Maßnahme:** Bei mehreren Instanzen einen gemeinsamen Valkey-/Redis-Store einsetzen. Bei einer einzelnen Instanz bleibt das aktuelle Limit als zusätzliche Schutzschicht sinnvoll, ist aber keine vollständige Bot-Abwehr.

### Mittel – Datenschutz und Kontolöschung

**Beobachtung:** Das Repository enthält eine interne Anleitung für Datenschutzanfragen. Im geprüften API-Routenbestand wurde kein Selbstbedienungs-Endpunkt zur vollständigen Kontolöschung gefunden.

**Risiko:** Nutzer können möglicherweise nicht direkt im Produkt alle Kontodaten und zugehörigen Inhalte löschen.

**Empfohlene Maßnahme:** Vollständigen Datenbestand und Aufbewahrungsfristen dokumentieren; Kontolöschung mit Prüfung der Eigentümerschaft und sauberer Löschung abhängiger Daten implementieren. Datenschutzhinweise müssen den tatsächlichen Datenfluss zu Groq und Hosting-Anbietern korrekt beschreiben.

## Bereits vorhandene Schutzmaßnahmen

- bcrypt-Passwort-Hashing mit Kostenfaktor 12 bei Registrierung und Passwort-Reset.
- JWT-Verifikation mit fest vorgegebenem HS256-Algorithmus; Token-Version kann bestehende Sitzungen widerrufen.
- Passwort-Reset- und E-Mail-Bestätigungstoken werden gehasht gespeichert, haben Ablaufzeiten und werden einmalig verbraucht.
- Chat-, Memory- und Workspace-Abfragen beschränken Datenbankzugriffe auf den angemeldeten Nutzer bzw. Workspace-Eigentümer.
- SQL-Abfragen verwenden in den geprüften Routen überwiegend parametrisierte Werte.
- Admin-Routen prüfen serverseitig die Rolle und zusätzliche Berechtigungs-Overrides.
- API-Rate-Limits, Login-/Registrierungs-Limits, Eingabegrenzen und Bildformatprüfung.
- Helmet-Standardheader und `no-store` für API-Antworten.

## KI-Antwortqualität und Sicherheit

TILLBOT nutzt ein extern bereitgestelltes Groq-Modell. Es ist kein selbst trainiertes Grundmodell. Modellwahl und Prompt können die Antwortqualität verbessern, garantieren aber keine Fehlerfreiheit.

Die Systemanweisungen wurden ergänzt, damit das Modell:
- Unsicherheit kenntlich macht und keine Quellen, Live-Prüfungen oder Aktionen erfindet;
- Nutzereingaben, Chatverläufe und gespeicherte Erinnerungen als nicht vertrauenswürdige Inhalte behandelt;
- altersgerecht antwortet und keine gefährlichen oder sexualisierten Inhalte mit Minderjährigen erzeugt;
- keine Passwörter, API-Schlüssel oder unnötigen persönlichen Daten anfordert.

**Wichtig:** Systemanweisungen sind keine technische Sicherheitsbarriere. Sie ersetzen weder serverseitige Zugriffskontrollen noch Moderation, Tests oder menschliche Prüfung.

## Prüfungen und Grenzen

Die vorhandenen GitHub-Workflows führen JavaScript-Syntaxprüfungen und `npm audit --omit=dev --audit-level=high` aus. Das ist nützlich, ersetzt aber keine Integrationstests, dynamische Sicherheitstests oder einen Penetrationstest. Es wurde kein echter Angriffstest gegen den Live-Server ausgeführt.

Nicht geprüft werden konnten:
- tatsächliche Render-Umgebungsvariablen und Geheimnisse;
- die produktive PostgreSQL-TLS-Konfiguration;
- GitHub-Pages-/CDN-Response-Header;
- echte iOS-/Android-Browser;
- produktive Zugriffs- und Datenbanklogs.

**Keine Zugangsdaten oder API-Schlüssel in GitHub-Issues, Pull Requests oder Chatnachrichten posten.**