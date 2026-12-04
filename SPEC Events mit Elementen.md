# Spec: WinProgMan – Events mit Elementen

Dec 4, 2026 · @Joe

## Entscheidung: Ausbau statt Neubau

Das neue Konzept wird als Erweiterung von WinProgMan umgesetzt ([Repo](https://github.com/Jejepage/WinProgMan), Stand 0.7.0), nicht als neue App. WinProgMan hat bereits fast alles, was das Konzept braucht, und es läuft im Alltag:

- Projekte mit Themen (Projektkategorien), Status, Nummer, Verantwortlichem und Links
- Events mit Kategorie, Datum/Uhrzeit und Markdown-Notiz, dazu Notizen als eigene Ansicht
- Drag & Drop aus Outlook für Mails und Termine (`.msg`-Parser, Vorbelegung des Event-Editors)
- Aufgaben mit Fälligkeit, „Do next“ und den Ansichten pro Projekt und global
- Ordner-Sync über OneDrive zwischen Rechnern, mit Konfliktregeln, Papierkorb und täglichen Backups
- Globale Suche (Strg+K), Windows-App über Tauri, 145 Unit-Tests und rund 40 Browsertests

Neu ist im Kern nur eines: **Events bekommen Elemente** (Info, Aufgabe, Entscheidung), und ein Event kann **mehrere Projekte** betreffen. Das ist eine Schema-Erweiterung mit Migration, kein Neubau.

## Was bleibt, wie es ist

Alles Bestehende bleibt erhalten, sofern hier nichts anderes steht:

- **Projekte und Themen** (Projektkategorien) inklusive Status, Nummer, Favorit, Verantwortlichem, Zeitraum und Links
- **Navigation und Ansichten**: Dashboard, Projects, Tasks, Events, Notes, Brainstorm, Projektseite
- **Aufgaben-Ansichten**: global und pro Projekt, mit Fälligkeitsgruppen, „Do next“, Projektfilter und Suche
- **Event-Kategorien**: Meeting, Telefonat, Milestone, Beschluss, Mail, Notiz
- **Outlook-Drop**: Erkennung, `.msg`-Auslesen und Vorbelegung (Titel, Datum, Uhrzeit, Notiz mit From/To/Cc bzw. Termindaten)
- **Sync, Papierkorb, Backups, Suche, Designs**, Sprache der Oberfläche
- Architektur gemäß `AGENTS.md`: Domain-Logik in `src/domain`, Speicher nur über `ProjectStore`, keine IndexedDB-Aufrufe in der UI

## Änderungen am Datenmodell (Schema 7)

Drei Änderungen in `src/domain/types.ts`: Events bekommen mehrere Projekte, Aufgaben einen Bezug zum Event und einen Verantwortlichen, und für Infos und Entscheidungen gibt es eine neue Sammlung. Aufgaben bleiben die bestehenden `Todo`-Datensätze, damit alle Aufgaben-Ansichten unverändert weiterlaufen.

| Typ | Änderung | Feld | Hinweis |
| --- | --- | --- | --- |
| `ProjectEvent` | ersetzt `projectId` | `projectIds: string[]` | mindestens ein Eintrag; Migration: `[projectId]` |
| `ProjectEvent` | neu, optional | `source: "manual" \| "outlook" \| "json"` | nur zur Info; fehlt bei Altdaten |
| `Todo` | neu, optional | `eventId?: string` | Ursprungs-Event; Altdaten und direkt angelegte Aufgaben haben keins |
| `Todo` | neu, optional | `owner?: string` | verantwortlich; fehlt = ich; gesetzt = „Waiting for“ |
| `Todo` | neu, optional | `order?: number` | Position innerhalb des Events |
| `EventItem` | neue Sammlung `eventItems` | `eventId`, `projectId`, `kind: "info" \| "decision"`, `text`, `decidedBy?`, `order` | erbt `Base` (inkl. `rev`) |

### Regeln

- **Projektzuordnung:** `Todo.projectId` bzw. `EventItem.projectId` muss in `projectIds` des Events stehen. Bei nur einem Projekt wird es automatisch gesetzt.
- **Projekt aus Event entfernen:** Haben noch Elemente dieses Projekt, fragt die App, welchem verbleibenden Projekt sie zugeordnet werden.
- **Aufgaben ohne Event** bleiben erlaubt: Altdaten und Aufgaben, die direkt in Tasks oder auf der Projektseite angelegt werden. So bleiben die Aufgaben-Ansichten wie heute.
- **Event löschen:** Event, seine `eventItems` und die verknüpften Aufgaben wandern gemeinsam in den Papierkorb (`group` = Event-ID) und lassen sich gemeinsam wiederherstellen.
- **Projekt löschen:** Events mit weiteren Projekten bleiben erhalten, nur das Projekt wird aus `projectIds` entfernt. Elemente dieses Projekts gehen mit in den Papierkorb. Events, die nur dieses Projekt hatten, werden wie bisher mitgelöscht.
- **Entscheidungsdatum** = Datum des Events, kein eigenes Feld.
- **Kategorie „Beschluss“** bleibt. Bestehende Beschluss-Events werden nicht umgewandelt.
- **Personen** (`owner`, `decidedBy`): Freitext mit Autovervollständigung aus allen bisher verwendeten Namen, wie beim Projekt-Verantwortlichen (`OwnerSelect`).

### Migration und Format

- `validation.ts` hebt v6 auf v7 an: `projectIds = [projectId]`, `eventItems = []`. Importe von v1 bis v6 bleiben möglich.
- `ExportEnvelope.schemaVersion` wird 7. Sync-Dateien im Format 7 werden von 0.7.x abgelehnt, daher **beide Rechner gleichzeitig aktualisieren** (wie schon beim Wechsel auf Format 6).

## Änderungen an den Ansichten

Es kommen keine neuen Hauptansichten dazu. Die bestehenden werden gezielt erweitert.

**Grundsatz:** Im Vordergrund stehen die Infos, Entscheidungen und Aufgaben eines Projekts. Events sind nur Mittel zum Zweck: Sie liefern Kontext und Herkunft und treten in der Darstellung zurück. Jedes Element zeigt sein Ursprungs-Event als kleinen Verweis (Typ-Symbol, Datum, Titel), das per Klick aufgeht.

| Ansicht | Änderung |
| --- | --- |
| Event-Editor / Event-Detail | Projektfeld wird Mehrfachauswahl. Darunter der neue Bereich „Elemente“ mit drei Gruppen (Infos, Tasks, Decisions), Schnelleingabe und inline editierbaren Zeilen. Aufgaben lassen sich dort abhaken. Die Markdown-Notiz bleibt wie heute. |
| Projektseite | Neu aufgebaut um die Elemente, in dieser Reihenfolge: **1. Offene Aufgaben** (nach Fälligkeit, mit Filter Mine / Waiting for). **2. Entscheidungen** (Entscheidungsprotokoll, neueste zuerst, mit Datum und „decided by“). **3. Infos** (neueste zuerst). **4. Timeline**: zeigt Entscheidungen als gut sichtbare Marken auf der Zeitachse, Events nur als kleine, dezente Punkte. Per Umschalter lassen sich Infos und erledigte Aufgaben dazuschalten. Klick auf eine Marke öffnet das Element mit seinem Ursprungs-Event. Berücksichtigt werden alle Events, in deren `projectIds` das Projekt steht. Die bisherige Event-Liste der Projektseite entfällt bzw. geht in der Timeline auf. |
| Tasks (global und Projekt) | Neuer Filter **Mine / Waiting for / All** (Standard: Mine). „Waiting for“ gruppiert nach Person. Aufgaben mit `eventId` zeigen einen Link zum Ursprungs-Event. Sonst unverändert. |
| Events / Notes | Bleiben als Nachschlage- und Erfassungsansichten erhalten. Neu: mehrere Projekt-Badges pro Event und ein kleiner Zähler der Elemente je Art. |
| Projects | Button „Copy project list“: kopiert die Namen aller nicht abgeschlossenen Projekte als Text, für den Copilot-Agenten. |
| Suche (Strg+K) | Findet auch Infos und Entscheidungen; Treffer springen zum Event. |
| Settings → Trash | Neue Art „Info/Decision“; Event-Gruppen werden gemeinsam wiederhergestellt. |

## Erfassung

Events entstehen wie heute manuell oder per Outlook-Drop. Neu sind die Schnelleingabe für Elemente und der Import eines Event-JSON vom Copilot-Agenten. Alle Wege münden im Event-Editor, der vor dem Speichern geprüft wird.

### Schnelleingabe für Elemente

Ein Eingabefeld im Bereich „Elemente“, eine Zeile pro Element. Enter legt das Element an, das Feld bleibt offen.

| Eingabe | Bedeutung |
| --- | --- |
| ` i  ` am Anfang | Info |
| ` a  ` am Anfang | Aufgabe |
| ` e  ` am Anfang | Entscheidung |
| `@Name` | verantwortlich (Aufgabe) bzw. entschieden von (Entscheidung), mit Autovervollständigung |
| `!15.12.` oder `!15.12.2026` | Fälligkeit (Aufgabe); ohne Jahr das nächste passende Datum |
| `#Projekt` | Projekt, nur bei mehreren Projekten im Event; ohne Angabe gilt das zuletzt gewählte |

Beispiel: `a Angebot anfordern @Thomas !15.12. #Projekt A`. Daneben gibt es Buttons für die Art und ein Projekt-Dropdown für die Eingabe ohne Präfixe. Der Parser kommt als reine Funktion nach `src/domain` und bekommt Unit-Tests.

### Outlook-Drop

- Erkennung, Auslesen und Vorbelegung bleiben, wie sie sind. Die Vorbelegung (`EventPrefill`) setzt künftig `projectIds` statt `projectId`. Beim Ablegen auf einer Projektseite ist dieses Projekt vorausgewählt.
- `source = "outlook"`. Die Original-Mail wird weiterhin nicht gespeichert.

### Event-JSON-Import

- Die bestehende Drop-Zone (`OutlookDropZone`) nimmt zusätzlich `.json`-Dateien an. Dazu kommt Einfügen per Strg+V bzw. ein Button „Paste event JSON“, falls Copilot nur Text liefert.
- Ein Event-JSON wird an seiner Form erkannt: Objekt mit `titel` und ohne `schemaVersion`. Vollständige Backups (mit `schemaVersion`) laufen weiter über den bestehenden Backup-Import mit Ersetzen.
- Ergebnis ist ein vorbelegter Event-Editor mit allen Elementen als Vorschau. Gespeichert wird erst nach Bestätigung. Format und Regeln: nächster Abschnitt.

## Importformat Event-JSON

Eine Datei (oder ein eingefügter Text) enthält genau ein Event-Objekt. Die Feldnamen sind deutsch und kleingeschrieben, damit der Copilot-Agent sie zuverlässig trifft.

```json
{
  "typ": "Meeting",
  "datum": "2026-12-04T10:00",
  "titel": "Steuerungsrunde Digitalisierung",
  "projekte": ["Projekt A", "Projekt B"],
  "teilnehmer": ["Thomas", "Anne"],
  "notizen": "## Agenda\n- Punkt 1\n- Punkt 2",
  "elemente": [
    { "art": "info", "projekt": "Projekt A", "text": "Budget ist freigegeben" },
    { "art": "aufgabe", "projekt": "Projekt A", "text": "Angebot anfordern",
      "verantwortlich": "Thomas", "faellig": "2026-12-15" },
    { "art": "entscheidung", "projekt": "Projekt B", "text": "Pilot startet im Januar",
      "entschieden_von": "COPIL" }
  ]
}
```

| Feld | Pflicht | Regel |
| --- | --- | --- |
| typ | ja | Meeting, Telefonat, Milestone, Beschluss, Mail oder Notiz (die bestehenden WinProgMan-Kategorien); unbekannter Wert wird zu Notiz |
| datum | ja | ISO 8601, `YYYY-MM-DD` oder `YYYY-MM-DDTHH:MM` |
| titel | ja | nicht leer |
| projekte | ja | mindestens ein Name |
| teilnehmer | nein | Liste von Namen; wird als Zeile „Teilnehmer: …“ oben ins Notizfeld übernommen |
| notizen | nein | Markdown als String |
| elemente | nein | Liste, darf leer sein |
| elemente\[\].art | ja | info, aufgabe oder entscheidung |
| elemente\[\].projekt | bedingt | Pflicht bei mehreren Projekten; muss in `projekte` stehen; bei nur einem Projekt darf es fehlen |
| elemente\[\].text | ja | nicht leer |
| elemente\[\].verantwortlich | nein | nur bei aufgabe; fehlt es, gilt "ich" |
| elemente\[\].faellig | nein | nur bei aufgabe; `YYYY-MM-DD` |
| elemente\[\].entschieden\_von | nein | nur bei entscheidung |

**Verhalten beim Import**

- **Projektabgleich:** Namen werden ohne Beachtung von Groß-/Kleinschreibung und Leerzeichen am Rand mit den Projektnamen abgeglichen. Ist ein Name unbekannt, bietet die Vorschau an, ihn einem bestehenden Projekt zuzuordnen oder ein neues Projekt anzulegen.
- **Fehlerhaftes JSON:** Die App zeigt eine verständliche Meldung, inklusive Feld und Zeile, und speichert nichts.
- **Unbekannte Felder** werden ignoriert, aber in der Vorschau als Hinweis angezeigt.
- **Codeblock-Hülle:** Steht das JSON in einem Markdown-Codeblock (```` ```json … ``` ````), entfernt die App die Hülle vor dem Parsen. Copilot gibt JSON oft so aus.
- **Mehrere Events:** Ist die oberste Ebene ein Array, werden die Events nacheinander in der Vorschau angezeigt (nice to have, nicht Phase 1).
- Als Quelle wird `json-import` gesetzt.

## Sync, Speicher und Technik

Der Speicher- und Sync-Mechanismus bleibt (IndexedDB lokal, `device-*.json` im OneDrive-Ordner). Er muss nur die neue Sammlung und die neuen Felder kennen.

| Bereich | Datei(en) | Anpassung |
| --- | --- | --- |
| Typen und Änderungen | `src/domain/types.ts` | `EventItem`, `eventItems` in `AppData`, Tombstone-Art `eventItem`; neue `DomainChange`s `eventItem.save`, `eventItem.delete` und `event.saveWithElements` (Event + Aufgaben + Items atomar) |
| Speicher | `src/storage/IndexedDbProjectStore.ts`, `ProjectStore.ts` | neuer Object Store, DB-Version erhöhen, Export/Import Format 7 |
| Validierung | `src/storage/validation.ts` | Migration v6 → v7, Prüfung `projectIds` nicht leer, Element-Projekt im Event enthalten |
| Merge | `src/sync/merge.ts` | `eventItems` wie andere Sammlungen (höheres `rev` gewinnt); Regel „Bearbeitung schlägt Löschung“ auch für Items an gelöschten Events (Event wird wiederbelebt) |
| Konflikte | `src/sync/conflicts.ts` | `eventItems` in die Konflikterkennung aufnehmen |
| Suche | `src/domain/search.ts` | Infos und Entscheidungen durchsuchen |
| Abfragen | `src/domain/queries.ts` | Events pro Projekt über `projectIds`; Entscheidungen/Infos pro Projekt; Waiting-for-Gruppierung |
| Outlook | `src/features/outlook/outlookDraft.ts` | `projectIds` statt `projectId` |
| Event-JSON | neu: `src/domain/eventImport.ts` | Parser und Validierung des Importformats, Codeblock-Hülle entfernen, Projektabgleich über Namen |
| Schnelleingabe | neu: `src/domain/quickEntry.ts` | Parser für `i`/`a`/`e`, `@`, `!`, `#` |

**Tests:** Unit-Tests für Migration, Merge mit `eventItems`, Schnelleingabe-Parser und Event-JSON-Import. Browsertests für Event mit zwei Projekten, Elemente erfassen und abhaken, JSON per Drop und per Einfügen, Filter „Waiting for“. Alle bestehenden Tests müssen grün bleiben.

## Anweisungen für den Copilot-Agenten

Der Agent macht aus Meetingnotizen, einer Mail oder einem Transkript genau ein Event-JSON im Importformat. Der Text unten wird 1:1 in die Anweisungen des Agenten kopiert. Die Projektliste kommt über den Button „Copy project list“ dazu, entweder fest in den Anweisungen oder jedes Mal mit in den Chat.

````markdown
Du wandelst Meetingnotizen, Mails oder Transkripte in genau ein Event im JSON-Format um.

AUSGABE
- Gib ausschließlich gültiges JSON aus, in einem einzigen ```json-Codeblock. Kein Text davor oder danach.
- Struktur:
  {
    "typ": "Meeting" | "Telefonat" | "Milestone" | "Beschluss" | "Mail" | "Notiz",
    "datum": "YYYY-MM-DDTHH:MM" (oder "YYYY-MM-DD", wenn keine Uhrzeit bekannt),
    "titel": kurzer, aussagekräftiger Titel,
    "projekte": [Projektnamen],
    "teilnehmer": [Namen],
    "notizen": Markdown-Zusammenfassung,
    "elemente": [
      { "art": "info", "projekt": "...", "text": "..." },
      { "art": "aufgabe", "projekt": "...", "text": "...", "verantwortlich": "...", "faellig": "YYYY-MM-DD" },
      { "art": "entscheidung", "projekt": "...", "text": "...", "entschieden_von": "..." }
    ]
  }

PROJEKTE
- Verwende nur Namen aus der Projektliste, exakt so geschrieben.
- Ist kein Projekt erkennbar, verwende "Allgemein".
- Betrifft das Event mehrere Projekte, nenne alle in "projekte" und gib bei jedem Element genau eines davon an.

ELEMENTE
- info: relevante Fakten, Stände und Hinweise, die man später wissen muss.
- aufgabe: konkrete nächste Schritte. Der Text beginnt mit einem Verb (z. B. "Angebot anfordern").
  - "verantwortlich": Name der zuständigen Person. Ist es Joe bzw. "ich", lass das Feld weg.
  - "faellig": nur wenn ein Termin genannt wird; relative Angaben ("bis Freitag") ausgehend vom Event-Datum umrechnen.
- entscheidung: nur, was ausdrücklich beschlossen oder festgelegt wurde. Vorschläge und offene Punkte sind keine Entscheidungen.
  - "entschieden_von": Gremium oder Person, falls genannt (z. B. COPIL, Collège échevinal).
- Jedes Element ist ein kurzer, eigenständig verständlicher Satz. Keine Dopplungen.
- Erfinde nichts. Was unklar ist, kommt als info mit dem Hinweis "Unklar: ..." rein.

NOTIZEN
- Kurze Zusammenfassung in Markdown (Überschriften, Stichpunkte), höchstens ca. 15 Zeilen.

SPRACHE
- Schreibe Titel, Notizen und Elemente in der Sprache der Vorlage (Deutsch oder Französisch).
- Die Feldnamen und die Werte für "typ" und "art" bleiben immer wie oben.

PROJEKTLISTE
<hier die Liste aus „Copy project list“ einfügen>
````

Im Chat reicht dann: Notizen einfügen (oder Datei/Transkript anhängen), bei Bedarf Datum und Typ dazuschreiben. Den Codeblock kopierst du und fügst ihn in der App per Strg+V ein.

## Umsetzungsschritte und offene Punkte

Vier Schritte auf einem eigenen Branch. Nach jedem Schritt sind alle Tests grün, und der Schritt wird freigegeben, bevor der nächste beginnt.

1. **Datenmodell und Migration:** Typen, Schema 7, IndexedDB, Validierung, Merge, Konflikte, Papierkorb. Noch keine sichtbare UI-Änderung außer der Mehrfachauswahl der Projekte im Event-Editor.
2. **Elemente im Event:** Bereich „Elemente“ mit Schnelleingabe, Infos und Entscheidungen, Aufgaben mit `eventId` und `owner`.
3. **Ansichten:** Projektseite neu (Aufgaben, Entscheidungen, Infos, Timeline mit Entscheidungen), Tasks-Filter Mine / Waiting for / All, Badges und Zähler, Suche, „Copy project list“.
4. **Event-JSON-Import:** Drop und Einfügen, Vorschau, Projektabgleich. Danach Windows-Installer über die bestehende CI bauen und auf beiden Rechnern gleichzeitig installieren.

**Offene Punkte**

- [ ] Sollen bestehende „Beschluss“-Events irgendwann in Entscheidungs-Elemente umgewandelt werden (Knopf in Settings), oder bleiben sie so?
- [ ] Copilot-Agent: Projektliste fest in den Anweisungen oder jedes Mal mitgeben?
