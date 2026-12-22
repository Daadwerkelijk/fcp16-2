# fcp16-2

Trainersapp voor FC Purmerend JO16-2 (seizoen 2026/2027). Statische PWA:
vanilla HTML/CSS/JS, geen build-tool. Optionele Supabase-koppeling voor
gedeelde/realtime data tussen de trainers.

## Code lezen: eerst de codekaart

- Lees eerst `docs/codekaart.md`, zoek dan op functienaam en lees alleen
  dat deel.
- Lees `index.html` nooit helemaal (ruim 400 kB).
- Werk de kaart bij als functies erbij komen, verdwijnen of van naam
  veranderen.

## Structuur

**Sinds 2026-09-18 is Interface V2 de enige interface.** De klassieke
interface (voorheen `index-classic.html` + bijbehorende pagina's) is
volledig verwijderd uit de repo — er is bewust geen rollback-pad meer
naar een oude schil, alleen de app zoals die nu is. Details: `docs/geschiedenis.md`.

- `index.html` — **Interface V2**: de volledige app
  (start/agenda/team/inzicht/instellingen), in één bestand, met eigen
  `ui-v2.css`. Bevat ook het formatie-editor-scherm als los intern
  scherm (`openFormatieEditor()`), niet als apart bestand.
- `live.html` — publieke live-scorebord/wedstrijdweergave; laadt bewust
  geen `app.js`, heeft een eigen (minimale) Supabase-config en een eigen
  kopie van `fieldRoleClass`. **Bevestigd bewust zo** (2026-08-28): dit is
  de publieke pagina en moet onafhankelijk van `app.js` blijven werken —
  het dubbele onderhoud (key/`fieldRoleClass` op 2 plekken) is een
  geaccepteerd nadeel, niet iets om te "fixen".
- `spelerformulier.html` — invulformulier voor spelersbeoordeling (15
  vaardigheden × 4 niveaus), gedeeld via een link (token + su/sk-
  parameters). **Bevestigd** (2026-08-28): dit wordt in de praktijk echt
  een paar keer per seizoen per speler bijgehouden — geen administratie
  die blijft liggen, dus prima om hier later op voort te bouwen (bijv.
  trendgrafieken).
- `check.html` — health check / diagnosepagina (Supabase-verbinding e.d.),
  gestyled met V2-ontwerptaal (`ui-v2.css`)
- `landscape-test.html` — devtool om landscape-layout te testen, geen
  onderdeel van de trainersflow. Bewaren: de geteste breakpoint-waarden
  staan nergens anders. **Toekomstige eis:** functionele wijzigingen
  moeten goed werken op mobiel (portrait én landscape), tablet (portrait
  én landscape) en desktop (basis landscape, maar responsive).
- `app.js` — gedeelde logica (auth, Supabase-datalaag, trainer_profielen)
- `ui-v2.css` — opmaak voor `index.html` en `check.html`;
  `responsive-layer.css` — aanpassingen per schermbreedte voor `index.html`
- `manifest.json`, `sw.js` — PWA-installatie en offline gebruik;
  versienummer (CACHE-constante) ophogen bij elke wijziging aan `sw.js`,
  zie hieronder

## Beveiliging — deel-token spelerformulier (2026-09-18)

`speler_beoordelingen` (naam, mobiel, geboortedatum, medische bijzonderheden)
stond volledig publiek open (SELECT + INSERT zonder identiteitscheck) — de
su/sk-parameters in de deel-link zijn puur de Supabase-URL/anon-key, geen
speler-geheim, en het `token`-parameter was alleen `base64(speler_id:naam)`,
dus geen echt bewijs van identiteit. Gefixed met een echt willekeurig
`players.deel_token` per speler (uuid, uniek), afgedwongen via RLS
(`heeft_geldig_deel_token()`, een `SECURITY DEFINER`-functie — nodig omdat
een gewone subquery op `players` blijft steken op RLS van die tabel zelf,
ook binnen de policy-check van een andere tabel). De link bevat nu
`speler_id:deel_token:naam`; `spelerformulier.html` stuurt het deel-token
mee als `x-deel-token`-header bij elke aanroep. Live tegen de echte database
geverifieerd (met/zonder/fout token) vóór het in de app is verwerkt.

**Besloten (2026-10-18):** `live_wedstrijden`/`live_updates` zijn publiek
leesbaar en tonen echte spelersnamen in de live-opstelling — dat mag zo
blijven, het publieke scorebord toont bewust namen.

## Formatie tijdens Live — posities verslepen (2026-12-13)

- `custom_formaties.wedstrijd_id` (nullable, FK wedstrijden ON DELETE CASCADE):
  een systeem dat alleen voor die wedstrijd geldt (gemaakt met "Posities
  verslepen" tijdens Live). Staat bewust in geen enkele keuzelijst
  (`kiesbareFormaties()` / `formatiesVoorSpelvorm()` in app.js), maar is wel
  op id op te zoeken via `alleFormatiesV2()`. Posities kunnen een eigen
  `label` hebben: de id (= sleutel in de opstelling) blijft bij slepen gelijk,
  alleen x/y en de positienaam veranderen.
- `formatie_wissels` (trainer-only, zelfde RLS als `positie_wissels`):
  momentopname bij elke formatiewissel tijdens Live (slepen of ander systeem
  kiezen): formatie + opstelling + minuut. `spelerPositiesInWedstrijd()` gebruikt
  dit zodat een verdediger die naar het middenveld gaat daarna als middenvelder
  telt (eis gebruiker).
- Positienamen per linie (DEF/MID/AANV + L/CL/C/CR/R) komen uit één regel in
  app.js (`formatieLabelsVoorPosities`), gedeeld met de formatie-editor. Bij
  slepen tijdens Live houdt een linie haar bestaande namen (ook VV-L, AM-L) zolang
  dezelfde posities er in dezelfde volgorde in staan (`formatieLabelsNaSlepen`).
- Positie-statistiek telt na een formatiewissel alleen een nieuwe positie bij een
  andere rol (`rolVanPositieLabel`) of een duidelijk andere plek in de breedte —
  niet bij alleen een andere naam. Test: `tests/positie-reconstructie-test.html`.
- Opslaan bij "Posities verslepen" gaat eerst naar Supabase; pas daarna wijzigt de
  Live-stand. Een ander apparaat haalt een onbekend systeem op id op
  (`zorgVoorFormatieLokaal`).
- `live.html` toont formatiewijzigingen niet apart; bewust zo gelaten (gebruiker:
  "hoeft ook niet").

## Backlog

Openstaande wensen en genomen besluiten staan in `BACKLOG.md`; mockups in
`mockups/`.

## Deploy

De app wordt gehost op **GitHub Pages** en gedeployed via **GitHub Actions**
(`.github/workflows/test-en-deploy.yml`, sinds 2026-12-21): elke push naar
`main` en elke pull request draait eerst `.claude/check.sh` (CACHE-versie,
syntax, alle testpagina's in `tests/`, in Europe/Amsterdam-tijd). Alleen als
dat slaagt, gaat een push naar `main` online. Vereist in de repo-instellingen:
Pages → Source = "GitHub Actions". Verborgen mappen (`.claude/`, `.github/`)
gaan niet mee naar de site. Er is geen los uploadproces — `git push` naar
`main` is voldoende.

## Meldingen en nieuwe versies (2026-12-21)

- `showToast()` (app.js) toont meldingen in `#toast` (`.app-toast` in
  ui-v2.css). Dat element ontbrak in Interface V2, waardoor o.a. "opslaan
  mislukt" nooit zichtbaar was.
- Na een nieuwe `sw.js`-versie toont de app "Er is een nieuwe versie" met een
  knop Vernieuwen (`toonUpdateMelding`), nooit automatisch herladen (Live!).
  De app kijkt opnieuw naar `sw.js` zodra hij weer in beeld komt.
- `live.html` heeft een eigen `esc()`: alle tekst uit de database gaat daar
  doorheen.
- Het lettertype (Google Fonts) bewaart `sw.js` in een eigen cache
  `fcp162-fonts`, die bij een nieuwe versie blijft staan: zo werkt het ook offline.

## Live bij slecht bereik (2026-12-21)

- Alles wat Live naar Supabase schrijft gaat via `sbLive()` (app.js). Mislukt het
  door het netwerk, dan komt het in `localStorage.fcp_live_wachtrij` en gaat het
  later alsnog, in volgorde: bij `online`, elke 20 s en bij het openen van de app.
  Nieuwe Live-schrijfacties ook via `sbLive()`, met een id die de app zelf maakt
  (een herhaalde POST geeft dan 409 = al opgeslagen).
- Live-notities: één upsert (`on_conflict=note_key`), niet meer DELETE + POST.
- Label onder de klok alleen als er iets wacht; "Einde wedstrijd" vraagt dan eerst
  bevestiging (mockup goedgekeurd 2026-12-21, daarna weggehaald volgens BACKLOG.md).

## live.html: breed scherm en Realtime (2026-12-21)

- Vanaf 760px: wedstrijden in 2 kolommen (vanaf 1100px 3), wedstrijdpagina met de
  stand over de hele breedte en daaronder opstelling links, verloop rechts. Onder
  760px is alles zoals het was (mockup goedgekeurd 2026-12-21).
- `live_wedstrijden` en `live_updates` staan in de publicatie `supabase_realtime`.
  live.html opent zelf een Realtime-websocket (zonder supabase-js) en ververst bij
  elke wijziging. Zonder verbinding: elke 8 s verversen zoals vroeger; met verbinding
  elke 30 s (voor de klok). Test: Playwright met een nagebootste websocket.

## Opslaan zonder verwijderen + opnieuw aanmaken (2026-12-21)

- `session_notes` (team_config, spelvorm, formaties, redenen, trainingsnotities):
  altijd via `bewaarSessionNote()` (één upsert), nooit DELETE + POST.
- `lineup`: upsert op `pos_id`. `aanwezigheid`: uniek op (training_key,
  player_id) sinds 2026-12-21 (20 identieke dubbelen opgeruimd, akkoord
  gebruiker); opslaan = één upsert voor alle spelers, daarna pas de regels van
  spelers die niet meer in de lijst staan weg.
- 403 (geen toegang) in de Live-wachtrij is een echte fout, 401 (sessie verlopen)
  blijft bewaard tot opnieuw inloggen; het label zegt dan "Opnieuw inloggen nodig".
- Back-up: Instellingen → "Back-up downloaden" (`haalAllesVoorBackup`, alle
  tabellen in `BACKUP_TABELLEN`). Nieuwe tabel? Daar toevoegen.

## Datalaag-regels (2026-12-22)

- Lijsten ophalen via `haalRijen()` of `sbFetchAlles()`, met een unieke `order`:
  Supabase geeft zonder melding hooguit 1000 rijen per keer.
- Opslaan via `sbWrite()` (Live: `sbLive()`); `sbFetch()` is één poging.
- Verwijderen altijd met een filter: Supabase weigert DELETE zonder WHERE.
- Mislukt ophalen is nooit "leeg": de lokale kopie blijft dan staan. Zonder
  bereik blijft de trainer ingelogd; alleen een echte afwijzing logt uit.
- De Live-stand staat ook in `localStorage.fcp_live_stand`, zodat herladen
  zonder bereik verdergaat waar je was.
- `check.html` laadt `app.js` (zelfde sessie en datalaag). `live.html` niet;
  `tests/live-formaties-gelijk-test.html` bewaakt de kopie van de formaties.

## RLS-policies (2026-12-21)

Policies roepen `(select public.is_actief_trainer())` aan, niet de kale
functie: zo draait de check één keer per query in plaats van per rij
(aanwezigheid: 14 ms → 1 ms). Doe dat ook bij nieuwe policies, net als
`(select auth.uid())`. `is_actief_trainer` heeft `search_path = ''`.

Elke foreign key heeft een eigen index (sinds 2026-12-21, migratie
`indexen_op_foreign_keys`). Nieuwe FK? Maak er meteen een index bij.

## Werkwijze-afspraken

### Testen, niet aannemen
- Valideer gewijzigde bestanden altijd op syntaxfouten voordat je iets
  "klaar" noemt.
- Test schrijfacties naar Supabase altijd echt: een rij aanmaken/wijzigen,
  het resultaat controleren, en bij een test met bestaande data die
  netjes terugzetten naar de oorspronkelijke waarde.
- Gebruik nooit een "verwijderen en opnieuw aanmaken"-patroon om een rij
  te verversen als er een andere tabel met ON DELETE CASCADE naar die rij
  verwijst — dat veegt gekoppelde data weg. Gebruik dan een update.
- Neem nooit aan dat bestaande code doet wat de naam doet vermoeden —
  lees de code eerst na voordat je een aanname baseert op hoe iets
  "waarschijnlijk" werkt.

### Voordat er iets naar GitHub gaat
- Vraag altijd expliciet toestemming voordat je commit en pusht naar
  GitHub. Leg eerst kort uit wat er gewijzigd is en waarom, en wacht op
  een duidelijk "ja" voordat je pusht.
- Verhoog bij elke wijziging aan `sw.js` het versienummer (CACHE-constante
  bovenaan), zodat de PWA de nieuwe versie ook echt oppikt.
- Andere apps van de gebruiker draaien op hetzelfde domein
  (`daadwerkelijk.github.io`) en delen cache-opslag, service workers en
  localStorage. Alleen eigen caches (voorvoegsel `fcp162-`) en de eigen
  service worker (scope `/fcp16-2/`) opruimen; nooit alles wissen of
  `localStorage.clear()` gebruiken.

### Na elke wijziging
- Geef een beknopte samenvatting: wat is er veranderd, welke bestanden,
  en — als het relevant is — wat ik zelf in de app zou moeten controleren
  om te bevestigen dat het werkt.
- Stel na een grotere wijziging (nieuwe feature, architectuurwijziging,
  Supabase-wijziging, deploy) voor om `tests/rooktest.md` te doorlopen:
  een vaste checklist van kernflows (wedstrijd opslaan, live pushen,
  speler toevoegen, opstelling maken, training plannen) om handmatig af
  te vinken in de echte app.
- Bij twijfel of onduidelijkheid: stel een gerichte vraag in plaats van
  te gokken. Kies bij kleine, voor de hand liggende keuzes gewoon een
  redelijke aanname en meld die kort, in plaats van er telkens naar te
  vragen.

### Privacy
- Sla nooit namen, geboortedata, telefoonnummers of andere persoonlijke
  spelersgegevens op buiten de app zelf (dus ook niet in documentatie,
  logs, of commit-berichten).

## Sessiebeheer

### Context en compact
- Stel na het afronden van een duidelijk afgebakende taak (een bugfix,
  een feature, een sessie zoals de opzet van deze werkwijze-afspraken)
  proactief voor om /compact te draaien, in plaats van te wachten tot
  de context vanzelf vol raakt. Vraag er niet steeds naar tussendoor,
  alleen op een natuurlijk eindpunt.
- Geef bij dat voorstel altijd een korte, concrete /compact-instructie
  mee die aansluit bij wat er nog moet gebeuren, bijvoorbeeld:
  "/compact Focus on de openstaande taken en welke bestanden gewijzigd zijn".
- Als de gebruiker aangeeft dat het volgende onderwerp niets meer met
  het huidige te maken heeft, stel dan /clear voor in plaats van /compact.
- Belangrijke, blijvende afspraken (werkwijze, testconventies,
  architectuurkeuzes) horen thuis in CLAUDE.md zelf, niet alleen ergens
  in het gesprek — dat overleeft een /compact wél volledig.
