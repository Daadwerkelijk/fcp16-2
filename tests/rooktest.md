# Rooktest — kernflows fcp16-2

Handmatige checklist om na een grotere wijziging (nieuwe feature,
architectuurwijziging, Supabase-wijziging, deploy) af te vinken in de
echte app. Vervangt geen automatische tests, maar vangt de flows die
het meest pijn doen als ze breken.

Datum: ____________  Wijziging getest: ____________

## Kernflows

- [ ] **Wedstrijd opslaan** — resultaat, cijfers en MOTM invullen en
      opslaan (Agenda → wedstrijd → bewerken); na herladen staat alles
      nog goed.
- [ ] **Live pushen** — een wijziging in het Live-scherm van de trainer
      (index.html) komt op de publieke pagina `live.html` binnen, zonder
      handmatig verversen.
- [ ] **Live zonder bereik** — zet tijdens Live de vliegtuigstand aan, deel
      een notitie en tel een doelpunt: onder de klok staat "Geen bereik · …
      wachten". Vliegtuigstand uit: binnen ongeveer 20 s verdwijnt het label,
      staat er "alsnog verstuurd" en verschijnt alles op `live.html`.
- [ ] **Speler toevoegen** — nieuwe speler aanmaken via Team → Spelers,
      verschijnt correct in de spelerslijst en in de opstelling.
- [ ] **Opstelling maken** — een formatie kiezen en spelers plaatsen via
      Team → Opstelling, en per wedstrijd; blijft bewaard na herladen.
- [ ] **Training/oefening plannen** — een trainingsweek/-sessie inplannen
      en aanwezigheid registreren (Agenda → training); na herladen staat de
      aanwezigheid nog goed.
- [ ] **Back-up** — Instellingen → "Back-up downloaden" geeft een bestand
      `fcp16-2-backup-<datum>.json` en de melding "Back-up gedownload".

## Aandachtspunten

- [ ] Veld/opstelling volledig zichtbaar zonder scrollen (telefoon,
      portrait én landscape).
- [ ] Geen console-errors tijdens bovenstaande flows.
- [ ] PWA update opgepikt na wijziging aan `sw.js` (versienummer
      opgehoogd, nieuwe versie laadt na herladen).

## Resultaat

Gevonden problemen: ____________
