# Codekaart

Zoek op het kopje (`─── Agenda`) of de functienaam en lees alleen dat deel. Geen
regelnummers: die verouderen. Alleen de belangrijkste functies staan hier.
Gewijzigd, nieuw of weg? Werk deze kaart bij (max. 8 kB).

Zoeken: `grep -n "─── " index.html` (alle kopjes), `grep -n "function naam" index.html app.js`.

## index.html: opbouw

1. HTML per scherm en sheet, kopjes `═══ TEAM ═══`. Scherm = `#screen-<naam>`.
2. Script per onderdeel, kopjes `─── Team ───`. Schermen: `ALLE_SCHERMEN_V2`.

### Basis
- `─── Thema`: `kiesThemaV2`, `pasThemaV2Toe` (licht/donker/systeem)
- `─── Data direct uit localStorage`: `toonVeldFout`, `tweedeTik` (zeker weten?),
  `meldOpslagFout`, `spelers`, `actieveSpelers`, `wedstrijden`, `customWeken`
- `─── "In gebruik"-checks`: `gebruikteCategorieen` e.d. (blokkeert verwijderen)
- `─── Spelerbeoordelingen`: `laadBeoordelingenV2`
- `─── Formaties: ingebouwde systemen`: `alleFormatiesV2` (op id opzoeken)
- `─── Live-state`: `liveState`, `alleAgendaItems` (wedstrijden + trainingen)
- `─── Navigatie`: `toonScherm`
- `─── Echte data ophalen bij login`: `syncEchteDataV2`
- `─── Inlog-gate`: `initAuthGateV2`, `renderInlogScreen`, `gaNaarVandaagOfLiveV2`

### Vandaag en Agenda
- `─── Verjaardagen`: `verjaardagenV2`
- `─── Vandaag`: `renderVandaag`, `checkLiveBannerV2` (loopt er iets live?)
- `─── Agenda`: `renderAgenda`, `setAgendaFilter`, `rijHtml`
- `─── Sheet: aanmaken`: `openAanmaakSheet`

### Wedstrijd
- `─── Wedstrijd — kijken`: `toonWedstrijd`, `slaWedAfwezigOp`,
  `checkPeriodeAfwezigWedstrijd` (vult afwezigheidsperiodes in)
- `─── Wedstrijd bewerken`: `openWedstrijdBewerken`, `slaWedstrijdOp`,
  `verwijderWedstrijd`, `wbVoegKaartToe`
- `─── Opstelling per wedstrijd`: `openWedOpstelling`, `renderWedOpstelling`,
  `zorgVoorStartOpstelling` (kopieert basis), `legWedFormatieVast`

### Team
- `─── Team ───`: `renderTeam`, `setTeamTab`, `renderTeamSpelers`
- `─── Opstelling — tap-op-positie`: gedeeld door team en wedstrijd:
  `openOpstSlotKiezer`, `kiesOpstSlot`, `opstPitchHtml`, `veldProjecteer`
  (staand/liggend), `renderTeamOpstelling`
- `─── Eigen systeem maken/bewerken` (formatie-editor): `openFormatieEditor`,
  `foRenderField`, `foStartDrag`, `foOpslaan`
- `─── Team → Oefeningen`: `renderTeamOefeningen`
- `─── Oefening aanmaken/bewerken`: `openOefeningBewerken`, `slaOefeningOp`

### Speler
- `─── Speler bewerken`: `spelerPositiesInWedstrijd` (positie-reconstructie),
  `renderWedstrijdSpelersV2` (tabel bij wedstrijd), `renderSpelerWedstrijdenV2`,
  `renderVergelijkingV2` (speler tegenover trainer)
- `─── Speler archiveren`: ook het spelerscherm zelf: `openSpelerBewerken`,
  `slaSpelerOp`, `verwijderSpeler`, `bevestigStatus` (archiveren/heractiveren),
  `slaPeriodeOp` (afwezigheid), `deelFormulierV2` (link), `wisFormulierV2`
- `─── Trainerbeoordeling-sheet`: `renderTbSheet`, `slaTrainerBeoordelingOp`
- `─── Geschiedenis-sheet`: `renderGsTijdlijn`, `gsIntrekken`

### Training
- `─── Training — sessie bekijken/bewerken`: `openTrainingSessie`,
  `renderTrainingSessie`, `slaAfwezigOp`, `kopieerTrainingWeek`, `nkVan` (sleutel)
- `─── Training — sessie bewerken (blokken`: `openTrainingBewerk`,
  `slaTrainingBewerkOp`, `verwijderTrainingSessie`
- `─── Oefening-picker sheet`: `openBlokKiezer`, `kiesBlok`, `slaBlokNieuweOefOp`
- `─── Training — nieuwe week`: `openTrainingWeekNieuw`, `slaTrainingWeekNieuwOp`

### Live (trainer)
- `─── Live — trainerskant`: `openLiveTrainer`, `closeLiveTrainer`, `ltStartHelft`,
  `ltTogglePauze`, `ltZetRust`, `ltEinde`, `ltStap` (score),
  `openDoelpuntScorerSheet`, `ltAfrondenDoelpuntEigen`, `zorgVoorFormatieLokaal`
- `─── Kaart geven`: `openKaartSheet`, `ltAfrondenKaart`, `ltSyncNotities`
- `─── @tag in notities`: `ltMentionQuery`, `ltNotitieInput`
- `─── Spraaknotities`: ook het Live-scherm zelf: `renderLiveTrainer`,
  `ltStand` (bewaard voor herladen), `ltVoegNotitieToe`, `ltIntrekken`, `ltPubliekeNotitieTekst`, `ltToggleSpraak`
- `─── Wissel — twee stappen`: `openWisselSheet`, `bevestigWissel`
- `─── Formatie wijzigen tijdens Live`, `─── Snel wisselen tussen hoofd-`:
  `openFormatieWijzigenSheet`, `fwPlaatsSpeler`, `bevestigFormatiewissel`
- `─── Posities verslepen tijdens Live`: `openPositiesSlepenSheet`,
  `bevestigPositiesSlepen`
- `─── Posities wisselen tijdens Live`: `openPositieSwapSheet`, `tikPositieSwap`
- `─── Live-wachtrij: label, lijst`: `renderWachtrijStatus`, `openWachtrijSheet`,
  `openEindeWachtSheet`
- `─── Live — publiek`: `renderLivePubliek` (voorbeeld; echt = `live.html`)

### Inzicht
- `─── Inzicht ───`: `renderInzicht`, `setInzichtTab`, `afwezigheidKaartHtml`,
  `speeltijdKaartHtml`
- `─── Inzicht → Skills`: ook de ranglijsten: `skillsVergelijkingData`,
  `openVaardigheidSheet`, `cijfersKaartHtml`, `motmKaartHtml`,
  `topscorersKaartHtml`, `kaartenKaartHtml`, `wedstrijdAfwezigeIds`

### Instellingen
- `─── Instellingen`: `renderInstellingen`
- `─── Trainers (invite-only)`: `renderTrainersV2`, `instUitnodigenTrainer`,
  `instOpslaanTeam`, `instOpslaanSupabase`, `instWisCache`, `instExporteerAlles`
- Beheer-sheets: `─── Categorieën-sheet`, `─── Redenenlijsten` (gedeeld:
  `redenenLijstBewaren`),
  `─── Afwezigheidsredenen-sheet`, `─── Wisselredenen-sheet`, `─── Formaties-sheet`

## app.js

### Verbinding en inloggen
- `─── AUTH`: `sbFetch` (één poging), `sbWrite` (met herhaling; voor opslaan),
  `sbFetchAlles`/`haalRijen` (lijsten, voorbij 1000 rijen)
- `─── Live-wachtrij`: `sbLive`, `verstuurLiveWachtrij`,
  `verwerkLiveWachtrij`, `liveWachtrijBevat`
- `─── Auth-functies`: `signIn`, `signOut`, `refreshAuthSession`
- `─── Trainer-profielen`: `nodigTrainerUit`, `trekTrainerIn`,
  `verwerkAuthHashIndienAanwezig` (uitnodigingslink)
- `─── Datalaag: Spelerontwikkeling`: ook `initSupabase`
- `─── SUPABASE LOAD ALL`: `loadFromSupabase` (alles naar localStorage)
- `─── STATE (localStorage)`: `savePlayers`, `saveWedstrijden` e.d.

### Datalaag (kopjes `─── Datalaag: …`)
Spelers, Oefeningen, Categorieën, Wedstrijden, Trainingsweken: `create…`,
`update…`, `delete…`. Verder:
- `session_notes`: `bewaarSessionNote` (upsert)
- `Back-up`: `haalAllesVoorBackup` (`BACKUP_TABELLEN`)
- `Basisopstelling`, `Aanwezigheid`: `assignLineupPositie`, `clearLineupRemote`,
  `saveAanwezigheidRemote`
- `Cascade-hernoemen`: `cascadeHernoemAfwezigheidsreden`, `cascadeHernoemWisselreden`
- `Live-scorebord synchronisatie`: `syncLiveWedstrijd`, `pushLiveScore`,
  `syncActueleLiveOpstelling`, `haalLiveNotities`
- `Live pushacties`: `setLiveStatus`, `pushLiveUpdate`, `intrekkenLiveUpdate`
- `Wissels`, `Positiewissels`, `Formatiewissels`: `registreerWissel`,
  `registreerPositieWissel`, `registreerFormatieWissel`
- `Afwezigheidsperiodes`: `haalAfwezigheidsperiodesInclFormulier`, ook `haalAlleWissels`
- `Doelpunten`: `registreerDoelpunt`
- `Kaarten`: `registreerKaart`, ook `berekenSpeeltijd`
- `Zelfgemaakte (sleepbare) formaties`: `createFormatie`, `normaliseerCustomFormatie`

### Pure logica (met tests in `tests/`)
- `─── Spelers in het team op een datum`: `spelerInTeamOp`, `aanwezigTeller`,
  `vandaagUitgelicht`, `wedstrijdFormatieId`, `sorteerWedstrijdSpelers`,
  `volgendeVerjaardagen`
- `─── Live-klok`: `liveKlokStart`, `liveKlokMinuut`, `liveKlokPauzeer`
- `─── Positienamen per linie`: `formatieLabelsVoorPosities`,
  `formatieLabelsNaSlepen`, `rolVanPositieLabel`, `kiesbareFormaties`

### Constanten en hulp
`─── FORMATIES LIBRARY` (`FORMATIES_BUILTIN`), `─── SPELVORM` (`loadSpelvorm`,
`saveFormatie`), `─── TEAM INSTELLINGEN`, `─── Spelerontwikkeling: gedeelde constanten`
(`FORM_SKILLS`), `─── UTILITIES` (`esc`: altijd bij invoer in HTML, `genId`, `showToast`, `toonUpdateMelding`).
