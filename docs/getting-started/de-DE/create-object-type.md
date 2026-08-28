# Objekttyp erstellen

[English](../en-US/create-object-type.md) · [简体中文](../create-object-type.md) · [繁體中文（香港）](../zh-HK/create-object-type.md) · **Deutsch** · [Français](../fr-FR/create-object-type.md)

Ein Objekttyp beschreibt eine fachliche Entität wie Schiff, Hafen, Arbeitsauftrag oder Kunde. Der Objekttyp definiert Struktur und Governance; jeder konkrete Datensatz ist eine Objektinstanz dieses Typs.

## Voraussetzungen

- Öffnen Sie das Zielprojekt und prüfen Sie Ihre Berechtigung zum Bearbeiten der Ontologie.
- Wählen Sie einen stabilen, nicht leeren Primärschlüssel, der jeden Datensatz eindeutig kennzeichnet.
- Bereiten Sie bei einer datengestützten Erstellung den Datensatz oder die Datenquelle vor und prüfen Sie die Feldtypen.

## Schritte

1. Öffnen Sie den **Ontologie-Manager** über das Anwendungsmenü und prüfen Sie links oben das Zielprojekt.
2. Wählen Sie **Neu → Objekttyp**.
3. Wählen Sie eine Datenbasis:
   - **Ohne Datenquelle fortfahren**, um zuerst die Struktur zu definieren und Zuordnungen später anzulegen.
   - **Vorhandenen Datensatz oder vorhandene Datenquelle verwenden**, um Eigenschaften aus bestehenden Feldern abzuleiten.
4. Ohne vorhandene Quelle wählen Sie den Speicherort für den Berechtigungsdatensatz. Andernfalls wählen und prüfen Sie die korrekte Datenquelle.

![Datenquelle eines Objekttyps auswählen](../images/create-object-03-source.png)

5. Konfigurieren Sie die Metadaten:
   - **Name**: sichtbare Singularform.
   - **Pluralname**: Bezeichnung in Listen und Übersichten.
   - **API-Name**: stabile Kennung für Code und Integrationen; nach Veröffentlichung möglichst nicht ändern.
   - **Lebenszyklusstatus und Sichtbarkeit**: gemäß der Projekt-Governance.
6. Prüfen Sie Eigenschaften und Datentypen und definieren Sie:
   - **Primärschlüssel**: eindeutige Kennung; kein häufig wechselnder Anzeigename.
   - **Titel**: Hauptbezeichnung in Suche, Listen und Beziehungsgraphen.
   - Weitere Eigenschaften: korrekten Zeichenfolgen-, Zahlen-, Datums-/Zeit- oder sonstigen Typ zuweisen.

![Primärschlüssel, Titel und Eigenschaften konfigurieren](../images/create-object-05-properties.png)

7. Definieren Sie bei Bedarf Aktionen und Speicherort, prüfen Sie die Zusammenfassung und wählen Sie **Objekttyp erstellen**.
8. Führen Sie in der Übersicht die Validierung aus. Veröffentlichen Sie erst nach Prüfung der Datenzuordnungen und Sicherheitsrichtlinien.

## Ergebnis prüfen

- Die Validierung enthält keine blockierenden Fehler.
- Primärschlüssel sind eindeutig und nicht leer.
- Der Titel macht Objekte für Fachanwender erkennbar.
- Datenzuordnungen sowie Objekt- und Eigenschaftsberechtigungen entsprechen der Projektrichtlinie.
- Erwartete Objektinstanzen sind über den Objekt-Explorer oder die API lesbar.

> Ein Objekttyp ist kein Geschäftsdatensatz. Objektinstanzen werden normalerweise über Datenzuordnungen, Aktionen oder kontrollierte APIs geschrieben.

[Zurück zu „Erste Schritte“](README.md)
