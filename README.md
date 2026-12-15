# fcp16-2

Trainersapp voor FC Purmerend JO16-2: agenda, opstelling, live wedstrijd,
trainingen, spelersontwikkeling en inzicht in speeltijd.

Statische PWA in vanilla HTML, CSS en JavaScript, zonder build-tool. Data staat
in Supabase, met een lokale kopie in de browser voor offline gebruik.

## Pagina's

- `index.html`: de app voor trainers (inloggen nodig, alleen op uitnodiging)
- `live.html`: publiek scorebord, zonder login
- `spelerformulier.html`: zelfbeoordeling door een speler, via een persoonlijke link
- `check.html`: controle van verbinding en data

Gedeelde logica staat in `app.js`, opmaak in `ui-v2.css` en
`responsive-layer.css`, offline gebruik in `sw.js`.

## Ontwikkelen

- Lees eerst `CLAUDE.md` (afspraken) en `docs/codekaart.md` (wat staat waar).
- Controleer een wijziging met `bash .claude/check.sh` en loop bij grotere
  wijzigingen `tests/rooktest.md` na.
- Gebruik alleen verzonnen testdata: deze repo is openbaar.

## Online zetten

Elke push naar `main` komt automatisch op GitHub Pages. Hoog bij elke wijziging
aan de app `CACHE` in `sw.js` op, anders blijft de oude versie op telefoons staan.

## Installeren op een telefoon

Open de app in de browser en kies "Voeg toe aan beginscherm" (iPhone: via het
deel-icoon in Safari).
