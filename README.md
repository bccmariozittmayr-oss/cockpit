# Cockpit

Statische, verschlüsselte Übersichtsseite (privat). Die Daten liegen nur als `daten.enc.json` vor
(AES-256-GCM, Schlüssel per PBKDF2-SHA256 mit 600.000 Runden aus einem zufälligen Passwort).
Ohne Passwort ist die Seite leer. `test/` arbeitet nur mit erfundenen Demo-Daten.
