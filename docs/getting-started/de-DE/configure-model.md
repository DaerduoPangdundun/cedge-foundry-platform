# Sprachmodell konfigurieren

[English](../en-US/configure-model.md) · [简体中文](../configure-model.md) · [繁體中文（香港）](../zh-HK/configure-model.md) · **Deutsch** · [Français](../fr-FR/configure-model.md)

Die Modellkonfiguration besteht aus zwei Ebenen. Eine Anbieterverbindung speichert API-Endpunkt und Authentifizierung; eine Modellregistrierung speichert Modell-ID, Fähigkeiten und Laufzeitparameter. Mehrere Modelle können dieselbe Anbieterverbindung verwenden.

## Voraussetzungen

- Ihr Konto darf AIP-Modelle und Zugangsdaten im Control Panel verwalten.
- Ein gültiger Anbieterendpunkt, eine Modell-ID und ein API-Schlüssel liegen vor.
- Sie haben entschieden, ob die Zugangsdaten nur dem aktuellen Konto oder der Plattform gemeinsam gehören.

## 1. Anbieterverbindung konfigurieren

1. Öffnen Sie **Control Panel → AIP-Modelle und Zugangsdaten → Modelle und Zugangsdaten**.
2. Wählen Sie **Anbieter hinzufügen**.
3. Geben Sie Modelltyp, Anzeigename, Anbietertyp und API-Basis-URL ein.
4. Wählen Sie die Authentifizierungsmethode und geben Sie, falls erforderlich, den API-Schlüssel ein.
5. Wählen Sie den Geltungsbereich der Zugangsdaten und anschließend **Schlüssel speichern**.

![Anbieterverbindung hinzufügen](../images/configure-model-01-provider.png)

Sicherheitsanforderungen:

- Schlüssel gehören ausschließlich in den Zugangsdaten-Speicher der Plattform, niemals in Git, Markdown, Screenshots, Browseradressen oder gewöhnliche Konfigurationsdateien.
- Die Plattform gibt gespeicherte Schlüssel nicht im Klartext an den Browser zurück.
- Meldet das Speichern `strong authentication enrollment is required`, erfüllt das Konto die Richtlinie für starke Authentifizierung noch nicht. Registrieren Sie MFA oder einen Passkey in den Authentifizierungseinstellungen der Organisation, melden Sie sich neu an und versuchen Sie es erneut. Wenden Sie sich andernfalls an einen Plattformadministrator.

## 2. Chatmodell registrieren

1. Öffnen Sie **LLM-Modelle**.
2. Wählen Sie **Chatmodell hinzufügen**.
3. Geben Sie Anzeigename und eine plattformweit eindeutige Modell-ID ein.
4. Wählen Sie die Anbieterverbindung und geben Sie den Modellnamen des Anbieters ein.
5. Übernehmen Sie normalerweise die Anbieterverbindung. Verwenden Sie eine Überschreibung auf Modellebene nur für getrennte Abrechnung, Limits oder Netzwerkumgebungen.
6. Konfigurieren Sie Kontextfenster, maximale Ausgabe und Fähigkeiten gemäß der Anbieterdokumentation.
7. Speichern Sie das Modell und legen Sie es bei Bedarf als Standard fest.

![Chatmodell registrieren](../images/configure-model-02-model.png)

## 3. Konfiguration prüfen

1. Wählen Sie auf der Anbieterseite **LLM-Verbindung testen**.
2. Testen Sie das Modell mit einer kurzen Eingabe ohne vertrauliche Daten.
3. Prüfen Sie Antwortinhalt, Modellname, Latenz und Anbieterfehler, nicht nur den HTTP-Status.
4. Öffnen Sie die verwendende AIP-Funktion und prüfen Sie Modell und Mandantenbereich.
5. Prüfen Sie im Auditprotokoll die Zuordnung zu Konto und Projekt.

> Ein Plattform-API-Schlüssel ermöglicht externer Software den Zugriff auf Cedge-APIs. Ein Modellanbieterschlüssel ermöglicht Cedge den Aufruf eines Modelldienstes. Beide Zugangsdaten sind nicht austauschbar.

[Zurück zu „Erste Schritte“](README.md)
