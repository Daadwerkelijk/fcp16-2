// ═══════════════════════════════════════════════
// FCP 16-2 — Gedeelde app logica
// ═══════════════════════════════════════════════

// ─── SUPABASE ───
// Standaard-koppeling voor de echte, gedeployde app — dezelfde publieke
// anon-key die live.html ook al hardgecodeerd gebruikt (geen wachtwoord,
// beschermd door RLS, dus veilig om mee te leveren). Zonder dit landde een
// trainer die een uitnodigingslink op een nieuw apparaat/browser opende
// altijd eerst op het "Supabase koppelen"-scherm i.p.v. wachtwoord
// instellen, omdat er dan nog niets in localStorage stond. Gemeld door
// gebruiker 2026-09-16 (trainer kon niet inloggen op een nieuw apparaat).
// localStorage blijft een override mogelijk maken (zie "Andere Supabase-
// koppeling gebruiken" in index.html, en .claude/lokale-testconfig.md
// voor lokaal testen tegen een andere instantie).
const SB_URL_DEFAULT = 'https://yjlvjteiaszvqtpyhwwn.supabase.co';
const SB_KEY_DEFAULT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlqbHZqdGVpYXN6dnF0cHlod3duIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAzMDY4NDMsImV4cCI6MjA5NTg4Mjg0M30.71xXmtGD9qP5-4p2BkRwtVm95SOn5AaVq21bxVr6Jrc';
let SB_URL = localStorage.getItem('sb_url') || SB_URL_DEFAULT;
let SB_KEY  = localStorage.getItem('sb_key')  || SB_KEY_DEFAULT;
let supabaseReady = false;

// ─── AUTH (trainer-login) ───
// Sinds de RLS-herziening (2026-09-04) vereisen alle privétabellen een
// ingelogde sessie (rol authenticated) — de kale anon-sleutel geeft daar
// geen toegang meer toe. AUTH_ACCESS_TOKEN wint dus van SB_KEY in de
// Authorization-header zodra er een (nog geldige) sessie is; de apikey-
// header blijft altijd de anon-sleutel, dat vereist Supabase's REST-API
// sowieso naast de Authorization-header. Zie initAuthGateV2() in index.html.
let AUTH_ACCESS_TOKEN = localStorage.getItem('sb_access_token') || '';
let AUTH_REFRESH_TOKEN = localStorage.getItem('sb_refresh_token') || '';
let AUTH_EXPIRES_AT = parseInt(localStorage.getItem('sb_expires_at'), 10) || 0;
// Ververst de sessie zelf, ruim vóór het echte verlopen (60s marge, zelfde
// marge als initAuthGateV2() bij het opstarten gebruikt) — een open sessie
// blijft zo geldig zolang de refresh-token geldig is en de app af en toe iets
// ophaalt, i.p.v. na een uur stilzwijgend terug te vallen op de anon-sleutel
// (RLS filtert dan alles leeg, zonder foutmelding, zonder signaal). Gemeld
// door gebruiker 2026-09-11: "ik wil uitloggen als ik zeg dat ik wil
// uitloggen en anders niet". Async i.p.v. sync omdat verversen zelf een
// netwerkaanroep is; bezigMetVerversen voorkomt dat meerdere gelijktijdige
// sbFetch-aanroepen elk hun eigen refresh-aanvraag sturen (Supabase's
// refresh-tokens zijn single-use/rotating, dus een tweede gelijktijdige
// aanvraag met dezelfde token zou juist mislukken).
let bezigMetVerversen = null;
async function huidigeAuthToken() {
  const nu = Math.floor(Date.now() / 1000);
  if (AUTH_ACCESS_TOKEN && AUTH_EXPIRES_AT - nu > 60) return AUTH_ACCESS_TOKEN;
  if (AUTH_REFRESH_TOKEN) {
    if (!bezigMetVerversen) bezigMetVerversen = refreshAuthSession().finally(() => { bezigMetVerversen = null; });
    const ok = await bezigMetVerversen;
    if (ok) return AUTH_ACCESS_TOKEN;
  }
  return SB_KEY; // geen (geldige) sessie meer — val terug op anon; het inlogscherm vangt dit verderop af
}

// timeoutMs (optioneel): breek af als er zo lang geen antwoord komt. Alleen de
// Live-wachtrij gebruikt dit: op een sportpark met zwak bereik kan een verzoek
// anders minutenlang blijven hangen. Afgebroken telt als netwerkfout (status 0).
async function sbFetch(path, method = 'GET', body = null, extraHeaders = null, timeoutMs = 0) {
  if (!SB_URL || !SB_KEY) return null;
  const opts = {
    method,
    headers: {
      'apikey': SB_KEY,
      'Authorization': 'Bearer ' + await huidigeAuthToken(),
      'Content-Type': 'application/json',
      // PATCH krijgt ook return=representation, net als POST — alleen zo kunnen we zien
      // of een update daadwerkelijk een rij raakte. Zonder dit antwoordt PostgREST een
      // PATCH standaard met 204 No Content, zelfs als RLS de rij wegfilterde en er dus
      // feitelijk niets is gewijzigd: dat zag er dan uit als een geslaagde opslag terwijl
      // de data nooit is aangepast. Precies dit kostte op 2026-09-05 een trainer een echte
      // wedstrijduitslag + coach-notities, stil, zonder foutmelding, tijdens een RLS-test.
      'Prefer': (method === 'POST' || method === 'PATCH') ? 'return=representation' : '',
      ...extraHeaders,
    }
  };
  if (body) opts.body = JSON.stringify(body);
  let afbreekTimer = null;
  if (timeoutMs) {
    const ctl = new AbortController();
    opts.signal = ctl.signal;
    afbreekTimer = setTimeout(() => ctl.abort(), timeoutMs);
  }
  try {
    const r = await fetch(SB_URL + '/rest/v1/' + path, opts);
    if (!r.ok) {
      let msg = '';
      try { const j = await r.json(); msg = j.message || j.error || ''; } catch(e) { msg = r.statusText; }
      return { _error: true, status: r.status, message: msg };
    }
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : true;
    // Een PATCH die 0 rijen teruggeeft, raakte niets — meestal RLS die de rij wegfiltert
    // (verkeerde/verlopen rechten) of een inmiddels niet meer bestaand ID. De HTTP-status
    // is dan alsnog 2xx, dus dit moet expliciet gecheckt worden, anders blijft dit stil.
    if (method === 'PATCH' && Array.isArray(data) && data.length === 0) {
      return { _error: true, status: r.status, message: 'Update raakte geen enkele rij (geen toegang of onbekend ID) — niets opgeslagen.' };
    }
    return data;
  } catch(e) {
    return { _error: true, status: 0, message: e.message };
  } finally {
    if (afbreekTimer) clearTimeout(afbreekTimer);
  }
}

// Wrapper om sbFetch die bij een mislukte schrijfactie (PATCH/POST/DELETE) eerst automatisch
// een paar keer opnieuw probeert (een kortstondige hapering herstelt daarmee vanzelf, zonder
// dat de gebruiker er iets van merkt) en pas als dat ook niet lukt een duidelijke, langer
// zichtbare waarschuwing toont — in plaats van de fout stil te negeren. Dat laatste zorgde
// ervoor dat data (bv. wedstrijduitslagen/opmerkingen) na een refresh weer leek te verdwijnen:
// de lokale wijziging leek opgeslagen, maar Supabase had 'm nooit ontvangen, dus bij de
// volgende paginalaad won de oude Supabase-data het weer van de nooit-opgeslagen wijziging.
async function sbWrite(path, method, body, pogingen = 3, extraHeaders = null) {
  let r;
  for (let i = 0; i < pogingen; i++) {
    r = await sbFetch(path, method, body, extraHeaders);
    if (!(r && r._error)) return r; // gelukt
    if (i < pogingen - 1) await new Promise(res => setTimeout(res, 700 * (i + 1)));
  }
  showToast('⚠️ Opslaan naar Supabase mislukt na ' + pogingen + ' pogingen: ' + (r.message || ('fout ' + r.status)) + ' — probeer het zo nog eens', 6000);
  return r;
}

// ─── Live-wachtrij (slecht bereik) ───
// Alles wat tijdens Live naar Supabase gaat, loopt via sbLive(). Lukt het niet
// door het netwerk (geen bereik, time-out, sessie nog niet ververst, server-
// hapering), dan komt het in een wachtrij in localStorage en gaat het later
// alsnog, in dezelfde volgorde: zodra de telefoon weer verbinding meldt, elke
// 20 s, en bij het (her)openen van de app. Staat er al iets in de wachtrij, dan
// sluit een nieuwe actie achteraan aan, zodat de volgorde (bv. score na
// doelpunt) klopt. Een echte fout (bv. ongeldige data) lost wachten niet op:
// die wordt na WACHTRIJ_MAX_FOUTEN pogingen opgegeven, met een melding.
// Toevoegen (POST) gebeurt altijd met een id die de app zelf maakt; kwam een
// POST wel aan maar ging het antwoord verloren, dan geeft de volgende poging
// 409 (bestaat al) en telt dat als gelukt.
const WACHTRIJ_SLEUTEL = 'fcp_live_wachtrij';
const WACHTRIJ_MAX_FOUTEN = 5;
const WACHTRIJ_TIMEOUT_MS = 10000;
const WACHTRIJ_INTERVAL_MS = 20000;

function liveWachtrij() {
  try { const l = JSON.parse(localStorage.getItem(WACHTRIJ_SLEUTEL) || '[]'); return Array.isArray(l) ? l : []; }
  catch (e) { return []; }
}
function bewaarLiveWachtrij(lijst) {
  localStorage.setItem(WACHTRIJ_SLEUTEL, JSON.stringify(lijst));
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('livewachtrij'));
}
function liveWachtrijAantal() { return liveWachtrij().length; }
// Staat de rij met dit id (bv. een live_updates-id van een gedeelde notitie) nog in de wachtrij?
function liveWachtrijBevat(rijId) { return !!rijId && liveWachtrij().some(i => i.rijId === rijId); }

// Pure logica (getest in tests/live-wachtrij-test.html).
// Tijdelijk = later opnieuw proberen heeft zin. 401 = sessie verlopen of nog niet
// ververst: na (opnieuw) inloggen lukt het wel, dus blijven bewaren. 403 = geen
// toegang (bv. ingetrokken trainer, RLS weigert): wachten helpt niet, dus een echte fout.
function wachtrijTijdelijkeFout(res) {
  if (!res || !res._error) return false;
  const s = res.status;
  return s === 0 || s === 401 || s === 408 || s === 429 || s >= 500;
}
// Wat het label onder de klok zegt (index.html): bij een verlopen sessie helpt
// bereik niet, dan moet de trainer opnieuw inloggen.
function liveWachtrijReden() {
  const eerste = liveWachtrij()[0];
  return eerste && eerste.laatsteStatus === 401 ? 'inloggen' : 'bereik';
}
// Een POST met een al bestaand id: de vorige poging kwam dus wél aan.
function wachtrijAlOpgeslagen(item, res) {
  return item.method === 'POST' && !!res && !!res._error && res.status === 409;
}
// Nieuw item achteraan; met dezelfde samenvoeg-sleutel (bv. de volledige
// notitielijst van één wedstrijd) vervangt het de oudere, die niets meer toevoegt.
function wachtrijToevoegen(lijst, item) {
  if (item.samenvoeg) {
    const i = lijst.findIndex(x => x.samenvoeg === item.samenvoeg);
    if (i >= 0) {
      const nieuw = lijst.slice();
      nieuw[i] = { ...item, pogingen: Math.max(item.pogingen, lijst[i].pogingen),
        laatsteStatus: item.laatsteStatus != null ? item.laatsteStatus : lijst[i].laatsteStatus };
      return nieuw;
    }
  }
  return lijst.concat([item]);
}

// Lukt het verversen van de sessie niet (geen bereik), dan valt huidigeAuthToken()
// terug op de anon-sleutel; RLS filtert dan alles weg en dat lijkt een echte fout.
// Daarom eerst kijken of er een sessie is: zo niet, dan is het tijdelijk.
async function sbFetchLive(path, method, body, headers) {
  if (AUTH_REFRESH_TOKEN && (await huidigeAuthToken()) === SB_KEY) {
    return { _error: true, status: 401, message: 'Sessie nog niet ververst' };
  }
  return sbFetch(path, method, body, headers, WACHTRIJ_TIMEOUT_MS);
}

let wachtrijTimer = null;
let wachtrijBezig = null;
function liveWachtrijBezig() { return !!wachtrijBezig; }

async function sbLive(path, method, body, opties = {}) {
  const item = {
    id: genId(), path, method, body: body == null ? null : body, headers: opties.headers || null,
    label: opties.label || 'Opslaan', detail: opties.detail || '',
    minuut: opties.minuut == null ? null : opties.minuut,
    rijId: opties.rijId || (body && body.id) || null, samenvoeg: opties.samenvoeg || null,
    pogingen: 0, fouten: 0, t: Date.now(),
  };
  if (!liveWachtrijAantal()) {
    item.pogingen = 1;
    const res = await sbFetchLive(path, method, body, item.headers);
    if (res && res._error && !wachtrijTijdelijkeFout(res)) {
      // Een fout die wachten niet oplost (bv. ongeldige data): meteen melden, zoals sbWrite deed.
      showToast('⚠️ Niet opgeslagen: ' + item.label + ' (' + (res.message || ('fout ' + res.status)) + ')', 6000);
    }
    if (!wachtrijTijdelijkeFout(res)) return res; // gelukt, of een fout die wachten niet oplost
    item.laatsteStatus = res.status;
  }
  bewaarLiveWachtrij(wachtrijToevoegen(liveWachtrij(), item));
  planLiveWachtrij();
  if (item.pogingen === 0) verstuurLiveWachtrij(); // er stond al iets: meteen alles in volgorde proberen
  return { _wachtrij: true };
}

function planLiveWachtrij() {
  if (wachtrijTimer) return;
  wachtrijTimer = setInterval(() => {
    if (!liveWachtrijAantal()) { clearInterval(wachtrijTimer); wachtrijTimer = null; return; }
    verstuurLiveWachtrij();
  }, WACHTRIJ_INTERVAL_MS);
}

function verstuurLiveWachtrij() {
  if (!wachtrijBezig) {
    wachtrijBezig = verwerkLiveWachtrij().finally(() => {
      wachtrijBezig = null;
      bewaarLiveWachtrij(liveWachtrij()); // status opnieuw tonen ("Versturen…" is klaar)
    });
    bewaarLiveWachtrij(liveWachtrij());
  }
  return wachtrijBezig;
}

// Verwerkt de wachtrij van voor naar achter; stopt bij de eerste die (nog) niet lukt.
// fetcher is te vervangen in de test.
async function verwerkLiveWachtrij(fetcher) {
  const stuur = fetcher || sbFetchLive;
  let verstuurd = 0;
  for (;;) {
    const eerste = liveWachtrij()[0];
    if (!eerste) break;
    const res = await stuur(eerste.path, eerste.method, eerste.body, eerste.headers);
    const lijst = liveWachtrij(); // kan intussen gegroeid of samengevoegd zijn
    let i = lijst.findIndex(x => x.id === eerste.id);
    const gelukt = !(res && res._error) || wachtrijAlOpgeslagen(eerste, res);
    // Intussen vervangen door een nieuwere versie (samenvoegen)? Dan de fout bij die bijhouden.
    if (i < 0 && !gelukt && eerste.samenvoeg) i = lijst.findIndex(x => x.samenvoeg === eerste.samenvoeg);
    if (gelukt) {
      if (i >= 0) lijst.splice(i, 1);
      bewaarLiveWachtrij(lijst);
      verstuurd++;
      continue;
    }
    if (i >= 0) {
      lijst[i].pogingen++;
      lijst[i].laatsteStatus = res ? res.status : 0;
      if (!wachtrijTijdelijkeFout(res) && ++lijst[i].fouten >= WACHTRIJ_MAX_FOUTEN) {
        lijst.splice(i, 1);
        bewaarLiveWachtrij(lijst);
        showToast('⚠️ Niet opgeslagen: ' + eerste.label + ' (' + (res.message || ('fout ' + res.status)) + ')', 8000);
        continue;
      }
      bewaarLiveWachtrij(lijst);
    }
    break;
  }
  if (verstuurd && !liveWachtrijAantal()) {
    showToast('✓ ' + verstuurd + (verstuurd === 1 ? ' actie' : ' acties') + ' alsnog verstuurd', 3500);
  }
  return verstuurd;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { if (liveWachtrijAantal()) verstuurLiveWachtrij(); });
  window.addEventListener('load', () => {
    if (!liveWachtrijAantal()) return;
    planLiveWachtrij();
    setTimeout(verstuurLiveWachtrij, 2000); // even ruimte voor het opstarten en verversen van de sessie
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && liveWachtrijAantal()) verstuurLiveWachtrij();
  });
}

// ─── Datalaag: Principes ───
// Enige plek die weet hoe een principe wordt opgeslagen (tabelnaam, veldnamen, methode).
// Schrijft via sbWrite (incl. automatische herhaalpogingen).
async function updatePrincipe(id, velden) {
  return await sbWrite('principes?id=eq.' + id, 'PATCH', velden);
}

// ─── Datalaag: Spelers ───
// createPlayer gebruikt bewust sbFetch (geen automatische herhaling): de aanroeper
// (addPlayer) toont direct een eigen "Opslaan mislukt"-melding zonder wachttijd,
// dat gedrag blijft ongewijzigd t.o.v. de eerdere losse implementatie.
async function createPlayer(p) {
  return await sbFetch('players', 'POST', { id:p.id, naam:p.naam, omschrijving:p.omschrijving, posities:p.posities, opmerkingen:p.opmerkingen, ontwikkeling:p.ontwikkeling });
}
async function deletePlayerRemote(id) {
  return await sbWrite('players?id=eq.' + id, 'DELETE');
}
async function updatePlayer(id, velden) {
  return await sbWrite('players?id=eq.' + id, 'PATCH', velden);
}

// ─── Datalaag: Oefeningen ───
// toSbOef bepaalt welke velden naar Supabase gaan.
function toSbOef(o) {
  return { id:o.id, cat:o.cat, title:o.title, duur:o.duur||'', spelers:o.spelers||'', beschrijving:o.desc||o.beschrijving||'', stappen:o.stappen||[], tip:o.tip||'', url:o.url||'', formaties:o.formaties||[] };
}
// create/updateOefening gebruiken bewust sbFetch (geen automatische herhaling): de
// aanroeper toont zelf een eigen "wordt alleen lokaal bewaard"-melding, dat gedrag
// blijft ongewijzigd t.o.v. de eerdere losse implementatie.
async function createOefening(oef) {
  return await sbFetch('custom_oef', 'POST', toSbOef(oef));
}
async function updateOefening(id, oef) {
  return await sbFetch('custom_oef?id=eq.' + id, 'PATCH', toSbOef(oef));
}
async function deleteOefeningRemote(id) {
  return await sbWrite('custom_oef?id=eq.' + id, 'DELETE');
}

// ─── Datalaag: Categorieën ───
async function createCategorie(naam, sortOrder) {
  return await sbFetch('categories', 'POST', { naam, sort_order: sortOrder });
}
async function renameCategorie(oudeNaam, nieuweNaam) {
  const r1 = await sbWrite('categories?naam=eq.' + encodeURIComponent(oudeNaam), 'PATCH', { naam: nieuweNaam });
  const r2 = await sbWrite('custom_oef?cat=eq.' + encodeURIComponent(oudeNaam), 'PATCH', { cat: nieuweNaam });
  return { r1, r2 };
}
async function updateCategorieSortOrder(naam, sortOrder) {
  return await sbWrite('categories?naam=eq.' + encodeURIComponent(naam), 'PATCH', { sort_order: sortOrder });
}
async function deleteCategorieRemote(naam) {
  return await sbFetch('categories?naam=eq.' + encodeURIComponent(naam), 'DELETE');
}

// ─── Datalaag: Cascade-hernoemen van afwezigheids-/wisselredenen — zelfde
// idee als renameCategorie() hierboven, maar over meerdere tabellen. Bij
// aanwezigheid en afwezigheidsperiodes staat de reden in een plat veld
// (bulk-PATCH, net als custom_oef.cat). Bij wedstrijden.afwezig staat de
// reden verstopt in een JSON-array-als-tekst-kolom, die kan niet in één
// bulk-PATCH gematcht worden — elke wedstrijd die de oude reden bevat wordt
// daarom los opgehaald, de reden vervangen, en teruggeschreven. Gevraagd
// door gebruiker 2026-09-25 (hernoemen moet blijven werken, i.p.v. dat een
// reden alleen nog verwijderd/toegevoegd kan worden).
async function cascadeHernoemAfwezigheidsreden(oud, nieuw) {
  const fouten = [];
  const r1 = await sbWrite('aanwezigheid?reden=eq.' + encodeURIComponent(oud), 'PATCH', { reden: nieuw });
  if (r1 && r1._error) fouten.push(r1);
  const r2 = await sbWrite('afwezigheidsperiodes?reden=eq.' + encodeURIComponent(oud), 'PATCH', { reden: nieuw });
  if (r2 && r2._error) fouten.push(r2);
  const wed = await sbFetch('wedstrijden?select=id,afwezig');
  if (wed && !wed._error) {
    for (const w of wed) {
      let afwezig;
      try { afwezig = JSON.parse(w.afwezig || '[]'); } catch (e) { afwezig = []; }
      if (!Array.isArray(afwezig) || !afwezig.some(a => a && a.reden === oud)) continue;
      afwezig.forEach(a => { if (a && a.reden === oud) a.reden = nieuw; });
      const r3 = await sbWrite('wedstrijden?id=eq.' + w.id, 'PATCH', { afwezig: JSON.stringify(afwezig) });
      if (r3 && r3._error) fouten.push(r3);
    }
  } else if (wed && wed._error) {
    fouten.push(wed);
  }
  return fouten.length ? fouten : null;
}
async function cascadeHernoemWisselreden(oud, nieuw) {
  const res = await sbWrite('wissels?reden=eq.' + encodeURIComponent(oud), 'PATCH', { reden: nieuw });
  return (res && res._error) ? [res] : null;
}

// ─── Datalaag: Basisopstelling ───
// Speler op een positie: één upsert (pos_id is de primaire sleutel), geen DELETE + POST.
// Leeg maken: alleen verwijderen.
async function assignLineupPositie(posId, playerId) {
  if (!playerId) return await sbFetch('lineup?pos_id=eq.' + posId, 'DELETE');
  return await sbWrite('lineup?on_conflict=pos_id', 'POST', { pos_id:posId, player_id:playerId }, 3, UPSERT_HEADERS);
}
async function clearLineupRemote() {
  return await sbFetch('lineup', 'DELETE');
}

// ─── Datalaag: session_notes (sleutel → tekst) ───
// Eén verzoek dat bijwerkt of aanmaakt (note_key is de primaire sleutel). Tot
// 2026-12-21 was dit overal DELETE + POST: viel de verbinding daartussen weg,
// dan was de waarde in Supabase weg. Met herhaalpogingen en melding (sbWrite).
const UPSERT_HEADERS = { Prefer: 'return=representation,resolution=merge-duplicates' };
async function bewaarSessionNote(key, content) {
  return await sbWrite('session_notes?on_conflict=note_key', 'POST', { note_key: key, content: String(content) }, 3, UPSERT_HEADERS);
}

// ─── Datalaag: Back-up (alles exporteren) ───
// Voor de knop "Back-up downloaden" in Instellingen: elke tabel volledig ophalen,
// per 1000 rijen (de standaard bovengrens van Supabase), gesorteerd op de
// primaire sleutel zodat de pagina's niet verschuiven. Nieuwe tabel? Hier toevoegen.
const BACKUP_TABELLEN = {
  players: 'id', wedstrijden: 'id', live_wedstrijden: 'id', live_updates: 'id',
  doelpunten: 'id', kaarten: 'id', wissels: 'id', positie_wissels: 'id', formatie_wissels: 'id',
  lineup: 'pos_id', aanwezigheid: 'id', afwezigheidsperiodes: 'id',
  training_weken: 'id', training_sessies: 'id', custom_weken: 'id', custom_oef: 'id',
  categories: 'naam', custom_formaties: 'id', principes: 'id', session_notes: 'note_key',
  speler_beoordelingen: 'id', trainer_beoordelingen: 'id', trainer_profielen: 'user_id',
};
async function haalAllesVoorBackup() {
  const tabellen = {}, fouten = [];
  for (const [tabel, sleutel] of Object.entries(BACKUP_TABELLEN)) {
    const rijen = [];
    for (let offset = 0; ; offset += 1000) {
      const res = await sbFetch(tabel + '?select=*&order=' + sleutel + '.asc&limit=1000&offset=' + offset);
      if (!res || res._error) { fouten.push(tabel + ': ' + (res ? (res.message || res.status) : 'geen koppeling')); break; }
      rijen.push(...res);
      if (res.length < 1000) break;
    }
    tabellen[tabel] = rijen;
  }
  return { tabellen, fouten };
}

// ─── Datalaag: Afwezigheidsredenen ───
async function saveAbsRedenenRemote(lijst) {
  return await bewaarSessionNote('abs_redenen', JSON.stringify(lijst));
}

// ─── Datalaag: Wisselredenen ───
async function saveWisselRedenenRemote(lijst) {
  return await bewaarSessionNote('wissel_redenen', JSON.stringify(lijst));
}

// ─── Datalaag: Trainingsaantekeningen & video-URL's ───
async function saveTrainingNoteRemote(nk, val) {
  return await bewaarSessionNote(trainingNoteKey(nk), val);
}

// ─── Datalaag: Aanwezigheid ───
// Eén upsert voor alle spelers (uniek op training_key + player_id sinds
// 2026-12-21), daarna pas de regels weg van spelers die niet meer in de lijst
// staan. Voorheen: eerst alles van deze training wissen en dan per speler een
// POST — viel de verbinding halverwege weg, dan was de lijst (deels) leeg, en
// zo waren er ook 20 dubbele regels ontstaan.
async function saveAanwezigheidRemote(nk, spelers, nkData) {
  const rijen = spelers.map(p => {
    const entry = nkData[p.id] || {};
    return { id:genId(), training_key:nk, player_id:p.id, aanwezig:entry.afwezig !== true, reden:entry.reden||'' };
  });
  if (rijen.length) {
    const res = await sbWrite('aanwezigheid?on_conflict=training_key,player_id', 'POST', rijen, 3, UPSERT_HEADERS);
    if (res && res._error) return false;
  }
  const blijven = spelers.map(p => '"' + String(p.id).replace(/"/g, '') + '"').join(',');
  const res = await sbFetch('aanwezigheid?training_key=eq.' + encodeURIComponent(nk)
    + (blijven ? '&player_id=not.in.(' + encodeURIComponent(blijven) + ')' : ''), 'DELETE');
  return !(res && res._error);
}

// createOefeningQuick gebruikt bewust sbWrite (met herhaalpogingen) — anders dan
// createOefening() hierboven (plain sbFetch): dit is een bewust, al langer
// bestaand verschil in gedrag tussen de twee plekken waar een oefening ontstaat, dat
// hier niet stilzwijgend wordt gelijkgetrokken.
async function createOefeningQuick(oef) {
  return await sbWrite('custom_oef', 'POST', toSbOef(oef));
}

// ─── Datalaag: Wedstrijden ───
async function createWedstrijd(w) {
  return await sbFetch('wedstrijden', 'POST', { id:w.id, tegenstander:w.tegenstander, datum:w.datum, iso_date:w.isoDate||'', starttijd:w.starttijd||'', thuis_uit:w.thuis_uit, wed_type:w.wed_type, wed_fase:w.wed_fase, score_eigen:0, score_tegen:0, opmerkingen:'', gespeeld:false });
}
// updateWedstrijd gebruikt sbWrite (met herhaalpogingen) — het gedrag van de meeste
// opslagacties op deze pagina (score, opstelling, wedstrijdgegevens, gespeeld-status).
async function updateWedstrijd(id, velden) {
  return await sbWrite('wedstrijden?id=eq.' + id, 'PATCH', velden);
}
// Variant voor Live (start en einde): via de wachtrij, zodat het bij slecht bereik later alsnog gaat.
async function updateWedstrijdLive(id, velden, label) {
  return await sbLive('wedstrijden?id=eq.' + id, 'PATCH', velden, { label: label || 'Wedstrijd bijwerken' });
}
async function deleteWedstrijdRemote(id) {
  return await sbWrite('wedstrijden?id=eq.' + id, 'DELETE');
}

// ─── Datalaag: Live-scorebord synchronisatie ───
// Zet de publiek zichtbare basisgegevens van een wedstrijd over naar de losse, geïsoleerde
// live-tabellen — geen speler-ID's, geen beoordelingen/opmerkingen, alleen wat toch al
// bewust openbaar wordt (score, tegenstander, datum, namen uit de opstelling).
// Een lopende live-tracking (status/klok, gezet via de push-knoppen) wordt hier bewust
// nooit overschreven — deze functie raakt alleen de "rustende" gepland/ft-toestand.
// Actuele live-opstelling bijwerken op live_wedstrijden — los van
// syncLiveWedstrijd() hieronder (die status/score behandelt en alleen bij
// openen/hervatten van Live draait). Nodig na élke wissel of formatiewissel
// tijdens een lopende wedstrijd, zodat een 2e telefoon en de publieke pagina
// de actuele stand zien — zonder wedstrijden.wed_lineup/formatie aan te
// raken, want dat blijft bewust de vaste aftrap-opstelling (gebruiker
// 2026-09-13: "basisopstelling... alleen belangrijk bij aanvang, hoe dat
// gedurende de wedstrijd gaat maakt niet uit in basis"). lineup_ids is de
// machine-leesbare vorm (pos_id -> speler_id, voor het hervatten op een
// ander apparaat); opstelling blijft de al bestaande naam+positie-vorm voor
// weergave (live.html leest die al langer, ongewijzigd bewaard).
async function syncActueleLiveOpstelling(wedstrijdId, formatieId, lineup, players) {
  const opstelling = [];
  Object.entries(lineup || {}).forEach(([posId, playerId]) => {
    if (!playerId) return;
    const speler = players.find(p => p.id === playerId);
    if (speler) opstelling.push({ pos: posId.replace(/_/g, '-'), naam: speler.naam });
  });
  return await sbLive('live_wedstrijden?id=eq.' + wedstrijdId, 'PATCH', {
    formatie: formatieId || '', opstelling, lineup_ids: lineup || {},
  }, { label: 'Opstelling bijwerken' });
}
async function syncLiveWedstrijd(w, players) {
  const opstelling = [];
  if (w.wed_lineup && players) {
    Object.entries(w.wed_lineup).forEach(([posId, playerId]) => {
      if (!playerId) return;
      const speler = players.find(p => p.id === playerId);
      if (speler) opstelling.push({ pos: posId.replace(/_/g, '-'), naam: speler.naam });
    });
  }
  const bestaandArr = await sbFetch('live_wedstrijden?select=status,helft_start,minuut_offset,score_eigen,score_tegen,formatie,opstelling,lineup_ids&id=eq.' + w.id);
  const bestaand = (bestaandArr && bestaandArr[0]) || null;
  // pauze_1e/pauze_2e stonden hier niet bij (bug, gevonden 2026-09-11 tijdens
  // het multi-device-live-onderzoek): een gepauzeerde wedstrijd werd bij élke
  // aanroep van openLiveTrainer() — dus ook gewoon bij zelf hervatten op
  // hetzelfde apparaat — stilletjes teruggezet naar "gepland". Score viel
  // daarbij ook altijd terug op het verouderde, lokale wedstrijden.score_eigen
  // i.p.v. de echte live-stand te behouden (die alleen in live_wedstrijden
  // live wordt bijgehouden via pushLiveScore, niet in wedstrijden zelf).
  const liveStatussen = ['live_1e', 'pauze_1e', 'rust', 'live_2e', 'pauze_2e', 'ft'];
  const isLopend = bestaand && liveStatussen.includes(bestaand.status);
  const status = isLopend ? bestaand.status : (w.gespeeld ? 'ft' : 'gepland');
  const payload = {
    tegenstander: w.tegenstander, datum: w.datum, iso_date: w.isoDate || '',
    starttijd: w.starttijd || '', thuis_uit: w.thuis_uit, status,
    score_eigen: isLopend ? bestaand.score_eigen : (w.score_eigen || 0),
    score_tegen: isLopend ? bestaand.score_tegen : (w.score_tegen || 0),
    // formatie/opstelling niet klakkeloos overschrijven met de statische
    // w.formatie/w.wed_lineup zodra de wedstrijd al loopt — dat zijn de
    // bevroren aftrap-waarden, terwijl syncActueleLiveOpstelling() (bij een
    // wissel/formatiewissel/positiewissel) hier al de écht actuele stand in
    // lineup_ids/formatie/opstelling heeft gezet. Deze functie draait bij
    // élke openLiveTrainer(), dus zonder deze guard overschreef een simpele
    // her-opening steeds weer de actuele opstelling met de aftrap-opstelling
    // — pas zichtbaar bij de éérstvolgende hervatting, niet meteen. Gemeld
    // door gebruiker 2026-09-13: "halve team weer leeg qua spelers".
    formatie: isLopend ? (bestaand.formatie || w.formatie || '') : (w.formatie || ''),
    opstelling: isLopend && bestaand.opstelling && bestaand.opstelling.length ? bestaand.opstelling : opstelling,
    helft_start: bestaand ? bestaand.helft_start : null,
    minuut_offset: bestaand ? bestaand.minuut_offset : 0,
  };
  if (isLopend && bestaand.lineup_ids && Object.keys(bestaand.lineup_ids).length) payload.lineup_ids = bestaand.lineup_ids;
  // BELANGRIJK: nooit DELETE+POST gebruiken om te verversen — live_updates verwijst naar
  // deze rij met ON DELETE CASCADE, dus een DELETE (ook al gevolgd door een nieuwe insert)
  // veegt de hele tijdlijn van deze wedstrijd weg. Daarom hier altijd PATCH als de rij al
  // bestaat, en alleen POST (aanmaken) als hij er nog nooit was.
  if (bestaand) {
    return await sbFetch('live_wedstrijden?id=eq.' + w.id, 'PATCH', payload);
  }
  return await sbFetch('live_wedstrijden', 'POST', { id: w.id, ...payload });
}
async function deleteLiveWedstrijd(id) {
  return await sbFetch('live_wedstrijden?id=eq.' + id, 'DELETE');
}
async function pushLiveScore(id, eigen, tegen) {
  return await sbLive('live_wedstrijden?id=eq.' + id, 'PATCH', { score_eigen: eigen, score_tegen: tegen }, { label: 'Stand ' + eigen + '-' + tegen });
}

// ─── Spelers in het team op een datum (pure logica, getest in tests/spelers-op-datum-test.html) ───
// Voor "X/Y aanwezig" bij een wedstrijd/training: wie zat er op die datum in
// het team? Actief = altijd; gearchiveerd alleen als de datum "uit team"
// (status_datum) ná isoDatum ligt. Zo blijft de geschiedenis van vóór het
// archiveren staan (bug 2026-09-23) en telt een speler daarna niet meer mee
// (bug 2026-10-14: 12 okt toonde 15/18 i.p.v. 15/17).
// Ook de toevoegdatum telt: een speler die later is aangemaakt (players.
// created_at) zat vóór die dag niet in het team. De toevoegdag zelf telt wél
// mee. Zonder created_at (net lokaal toegevoegd, nog niet herladen) of zonder
// wedstrijddatum: geen ondergrens, zoals vroeger. Gemeld door gebruiker
// 2026-12-13: nieuwe speler stond op 10 wedstrijden terwijl hij er 2 speelde.
function spelerInTeamOp(p, isoDatum) {
  if (!p) return false;
  const toegevoegd = aanmaakDatumIso(p);
  if (toegevoegd && isoDatum && isoDatum < toegevoegd) return false;
  return (p.status || 'actief') !== 'gearchiveerd' || !!(p.status_datum && p.status_datum > isoDatum);
}
function spelersInTeamOp(lijst, isoDatum) {
  return lijst.filter(p => spelerInTeamOp(p, isoDatum));
}
// created_at (UTC-tijdstip) → lokale kalenderdatum 'YYYY-MM-DD', zodat een
// speler die om 00:30 Nederlandse tijd is aangemaakt niet op de dag ervoor valt.
function aanmaakDatumIso(p) {
  if (!p || !p.created_at) return '';
  const d = new Date(p.created_at);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// Afgemelde spelers die op die datum niet (meer) in het team zaten tellen ook
// niet als afwezig, anders klopt "aanwezig" niet met het totaal.
function aanwezigTeller(lijst, isoDatum, afwezigIds) {
  const inTeam = spelersInTeamOp(lijst, isoDatum);
  const afw = new Set(afwezigIds);
  return { aanwezig: inTeam.filter(p => !afw.has(p.id)).length, totaal: inTeam.length };
}

// De twee kaarten bovenaan Vandaag: de eerste twee niet-afgeronde agenda-items, ongeacht
// type (pure logica, getest in tests/vandaag-uitgelicht-test.html). Verwacht een al op
// datum gesorteerde lijst, zoals alleAgendaItems() in index.html die geeft.
function vandaagUitgelicht(items) {
  return items.filter(i => !i.afgerond).slice(0, 2);
}

// Welke formatie hoort bij een wedstrijd (pure logica, getest in
// tests/wedstrijd-formatie-test.html): de eigen formatie van de wedstrijd,
// anders de teamstandaard (fcp_formatie), anders 4-2-2-2 — en bestaat die
// (niet meer), de eerste beschikbare. Eén regel voor opstelling, Live en de
// positie-reconstructie; die liepen uiteen (gemeld 2026-10-25: posities
// ontbraken bij een wedstrijd zonder eigen formatie).
function wedstrijdFormatieId(w, standaardId, beschikbareIds) {
  const id = w.formatie || standaardId || '4222';
  return beschikbareIds.includes(id) ? id : beschikbareIds[0];
}

// Sortering van de Spelers-tabel op het wedstrijdscherm (pure logica, getest in
// tests/wedstrijd-spelers-sorteer-test.html).
function sorteerWedstrijdSpelers(rijen, modus) {
  // null = speeltijd onbekend (niet via Live vastgelegd) — onder 0 minuten.
  const min = r => r.minuten == null ? -1 : r.minuten;
  return rijen.slice().sort((a, b) =>
    (!!a.afwezig - !!b.afwezig)
    || (modus === 'minuten' ? min(b) - min(a) : 0)
    || a.naam.localeCompare(b.naam, 'nl'));
}

// Eerstvolgende verjaardag per speler (pure logica, getest in tests/verjaardagen-test.html).
// lijst: [{..., geboortedatum: 'JJJJ-MM-DD'}] → zelfde objecten + isoDate/leeftijd/dagen,
// gesorteerd op eerstvolgende. 29 feb valt in een niet-schrikkeljaar op 28 feb.
function volgendeVerjaardagen(lijst, vandaagIso) {
  const dag = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  const vandaag = dag(vandaagIso);
  const jaarNu = +vandaagIso.slice(0, 4);
  const opDatumIn = (jaar, mm, dd) => {
    const schrikkel = (jaar % 4 === 0 && jaar % 100 !== 0) || jaar % 400 === 0;
    return jaar + '-' + mm + '-' + (mm === '02' && dd === '29' && !schrikkel ? '28' : dd);
  };
  return lijst
    .filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.geboortedatum || ''))
    .map(p => {
      const [gj, mm, dd] = p.geboortedatum.split('-');
      let jaar = jaarNu;
      let iso = opDatumIn(jaar, mm, dd);
      if (dag(iso) < vandaag) iso = opDatumIn(++jaar, mm, dd);
      return Object.assign({}, p, { isoDate: iso, leeftijd: jaar - +gj, dagen: Math.round((dag(iso) - vandaag) / 864e5) });
    })
    .sort((a, b) => a.dagen - b.dagen);
}

// ─── Live-klok (pure logica, getest in tests/live-klok-test.html) ───
// Zelfde contract als live_minuut() in live.html: minuut = offsetMin + hele
// minuten sinds helftStartTs. helftStartTs is het échte startmoment van de
// lopende helft (niet teruggerekend), anders telt de offset dubbel (bug
// 2026-10-03: 2e helft toonde publiek 103' i.p.v. 63').
function liveKlokStart(offsetMin, nu) {
  return { helftStartTs: nu, offsetMin };
}
function liveKlokMinuut(klok, nu) {
  if (!klok.helftStartTs) return klok.offsetMin;
  return klok.offsetMin + Math.max(0, Math.floor((nu - klok.helftStartTs) / 60000));
}
// Pauze: helftStartTs=null zodat de publieke pagina de minuut bevriest op
// offsetMin. minuut_offset is een integer-kolom, dus de losse seconden worden
// lokaal in restMs bewaard en bij hervatten weer verrekend in helftStartTs.
function liveKlokPauzeer(klok, nu) {
  const gespeeldMs = klok.offsetMin * 60000 + (klok.restMs || 0) + (klok.helftStartTs ? Math.max(0, nu - klok.helftStartTs) : 0);
  return { helftStartTs: null, offsetMin: Math.floor(gespeeldMs / 60000), restMs: gespeeldMs % 60000 };
}
function liveKlokHervat(klok, nu) {
  return { helftStartTs: nu - (klok.restMs || 0), offsetMin: klok.offsetMin };
}
function liveKlokNaarRemote(klok) {
  return { helft_start: klok.helftStartTs ? new Date(klok.helftStartTs).toISOString() : null, minuut_offset: klok.offsetMin };
}
function liveKlokUitRemote(remote) {
  return { helftStartTs: remote.helft_start ? new Date(remote.helft_start).getTime() : null, offsetMin: remote.minuut_offset || 0 };
}

// ─── Datalaag: Live pushacties ───
// Zet de status/klok van een lopende wedstrijd op de publieke pagina. helftStartNu (ISO-string
// of null) en minuutOffset horen bij elkaar: bij start 1e helft helftStartNu=nu, offset=0; bij
// start 2e helft helftStartNu=nu (opnieuw), offset=minsPerHelft; bij pauze/rust/einde
// helftStartNu=null en offset=de bevroren minuut. Bereken deze waarden altijd via
// liveKlokNaarRemote() hierboven, niet met de hand.
async function setLiveStatus(id, status, helftStartNu, minuutOffset, scoreEigen, scoreTegen) {
  const payload = { status, helft_start: helftStartNu, minuut_offset: minuutOffset };
  if (scoreEigen !== undefined) payload.score_eigen = scoreEigen;
  if (scoreTegen !== undefined) payload.score_tegen = scoreTegen;
  const STATUS_NAAM = { live_1e: '1e helft loopt', pauze_1e: 'Pauze', rust: 'Rust', live_2e: '2e helft loopt', pauze_2e: 'Pauze', ft: 'Einde wedstrijd', gepland: 'Gepland' };
  return await sbLive('live_wedstrijden?id=eq.' + id, 'PATCH', payload, { label: 'Status: ' + (STATUS_NAAM[status] || status), minuut: minuutOffset });
}
// Naam in de wachtrij-lijst voor een live-update (zelfde emoji-prefix als index.html gebruikt).
function liveUpdateLabel(type, tekst) {
  if (type === 'start_1e') return 'Start 1e helft';
  if (type === 'start_2e') return 'Start 2e helft';
  if (type === 'rust') return 'Rust';
  if (type === 'einde') return 'Einde wedstrijd';
  const t = String(tekst || '');
  if (t.startsWith('⚽')) return 'Doelpunt';
  if (t.startsWith('🔄')) return 'Wissel';
  return 'Gedeelde notitie';
}
async function pushLiveUpdate(wedstrijdId, type, tekst, scoreEigen, scoreTegen, minuut) {
  const id = genId();
  const res = await sbLive('live_updates', 'POST', {
    id, wedstrijd_id: wedstrijdId, type, tekst: tekst || '',
    score_eigen: scoreEigen, score_tegen: scoreTegen, wedstrijd_minuut: minuut,
  }, { label: liveUpdateLabel(type, tekst) + ' (publiek)', detail: type === 'update' ? (tekst || '') : '', minuut });
  return (res && res._error) ? null : id;
}
async function intrekkenLiveUpdate(id) {
  return await sbLive('live_updates?id=eq.' + id, 'DELETE', null, { label: 'Gedeelde notitie intrekken' });
}
async function haalLiveStatus(id) {
  // score_eigen/score_tegen toegevoegd (2026-09-11) — live_wedstrijden is de
  // écht actuele bron tijdens Live (pushLiveScore schrijft elke wijziging hier
  // meteen naartoe), nodig om de stand goed over te nemen bij het hervatten
  // van een live wedstrijd op een ander apparaat, zie openLiveTrainer() in
  // index.html. formatie/lineup_ids toegevoegd (2026-09-13) — de actuele
  // opstelling/formatie tijdens de wedstrijd (bijgewerkt bij elke wissel of
  // formatiewissel), los van wedstrijden.wed_lineup/formatie die de vaste
  // aftrap-opstelling blijven.
  const res = await sbFetch('live_wedstrijden?select=status,helft_start,minuut_offset,score_eigen,score_tegen,formatie,lineup_ids&id=eq.' + id);
  return (res && res[0]) || null;
}
// Is er ergens (op welk apparaat/trainer dan ook) een wedstrijd live? Gebruikt
// voor een snelkoppeling naar Live vanaf het Vandaag-scherm in V2 (gevraagd
// door gebruiker 2026-09-11: "ik wil ergens in de app heel eenvoudig naar de
// live pagina kunnen gaan"), i.p.v. dat de trainer eerst via Agenda naar de
// juiste wedstrijd moet zoeken.
async function haalActieveLiveWedstrijd() {
  const res = await sbFetch('live_wedstrijden?select=id,tegenstander&status=in.(live_1e,pauze_1e,rust,live_2e,pauze_2e)&limit=1');
  return (res && !res._error && res[0]) || null;
}

// ─── Datalaag: Wissels (interne registratie, niet publiek) ───
// wissels bevat speler_id's, dus FK naar wedstrijden (de private tabel), niet naar
// live_wedstrijden (bewust naam-only/publiek — zie syncLiveWedstrijd hierboven).
async function registreerWissel(wedstrijdId, spelerId, moment, minuut, reden) {
  const id = genId();
  const res = await sbLive('wissels', 'POST', {
    id, wedstrijd_id: wedstrijdId, speler_id: spelerId, moment,
    wedstrijd_minuut: minuut, reden: reden || '',
  }, { label: 'Wissel (' + moment + ')', minuut });
  return (res && res._error) ? null : id;
}
// ─── Datalaag: Positiewissels (2 spelers die al op het veld staan ruilen
// van positie — geen bank, niemand gaat er echt uit). Bewust géén notitie of
// publieke vermelding (gebruiker 2026-09-13: "hoeft niet als notitie mee te
// worden gegeven"), stil vastgelegd puur voor eventuele latere analyse
// (bv. speeltijd per positie). Zelfde privé/trainer-only opzet als
// wissels hierboven. ───
async function registreerPositieWissel(wedstrijdId, spelerA, positieA, spelerB, positieB, minuut) {
  const id = genId();
  const res = await sbLive('positie_wissels', 'POST', {
    id, wedstrijd_id: wedstrijdId, speler_a: spelerA, positie_a: positieA,
    speler_b: spelerB, positie_b: positieB, wedstrijd_minuut: minuut,
  }, { label: 'Posities gewisseld', minuut });
  return (res && res._error) ? null : id;
}
// ─── Datalaag: Formatiewissels tijdens Live (ander systeem gekozen of posities
// versleept, sinds 2026-12-13). Momentopname: vanaf deze minuut geldt deze
// formatie met deze opstelling (pos-id -> speler-id) — nodig zodat
// spelerPositiesInWedstrijd() (index.html) na afloop de juiste positienaam per
// speler toont. Trainer-only, zelfde opzet als positie_wissels. ───
async function registreerFormatieWissel(wedstrijdId, formatieId, lineup, minuut) {
  const id = genId();
  const res = await sbLive('formatie_wissels', 'POST', {
    id, wedstrijd_id: wedstrijdId, formatie_id: formatieId, lineup: lineup || {}, wedstrijd_minuut: minuut,
  }, { label: 'Formatie gewijzigd', minuut });
  return (res && res._error) ? null : id;
}
async function haalAlleFormatieWissels() {
  const res = await sbFetch('formatie_wissels?select=*&order=wedstrijd_minuut.asc,created_at.asc');
  return res && !res._error ? res : [];
}

// ─── Datalaag: Afwezigheidsperiodes — door de trainer zelf ingevoerd op het
// spelerscherm (niet via het spelerformulier, dat blijft zijn eigen, aparte
// enkelvoudige vakantieveld houden — bewust niet samengevoegd, zie gebruiker
// 2026-09-08). Meerdere periodes per speler, worden live gecheckt bij het
// openen van een training/wedstrijd (zie checkPeriodeAfwezigTraining/Wedstrijd
// in index.html) i.p.v. eenmalig weggeschreven — werkt daardoor ook met
// terugwerkende kracht voor items die pas ná de registratie zijn aangemaakt.
async function haalAfwezigheidsperiodes(spelerId) {
  const res = await sbFetch('afwezigheidsperiodes?select=*&speler_id=eq.' + spelerId + '&order=van.asc');
  return res && !res._error ? res : [];
}
async function haalAlleAfwezigheidsperiodes() {
  const res = await sbFetch('afwezigheidsperiodes?select=*&order=van.asc');
  return res && !res._error ? res : [];
}
// Vakantie die de speler zelf in het spelerformulier opgaf (speler_beoordelingen.data),
// in dezelfde vorm als een afwezigheidsperiode — zodat de bestaande checks die
// gewoon meenemen. Wordt niet naar afwezigheidsperiodes weggeschreven: het
// formulier houdt zijn eigen veld (gebruiker 2026-09-08), dit leest het alleen.
// Alleen de laatste inzending per speler telt (rijen oud → nieuw, zoals
// haalAlleSpelerBeoordelingen ze levert): wie later "nee" invult, is niet meer weg.
function vakantiePeriodesUitFormulier(rijen) {
  const laatste = new Map();
  rijen.forEach(r => laatste.set(r.speler_id, r));
  return [...laatste.values()].filter(r => r.data.vakantie === 'ja' && r.data.vakantie_van && r.data.vakantie_tot).map(r =>({ speler_id: r.speler_id, van: r.data.vakantie_van, tot: r.data.vakantie_tot, reden: 'Vakantie' }));
}
// Trainer-periodes eerst: bij overlap wint hun reden (checks pakken de eerste match).
async function haalAfwezigheidsperiodesInclFormulier() {
  const [periodes, formulier] = await Promise.all([haalAlleAfwezigheidsperiodes(), haalAlleSpelerBeoordelingen()]);
  return periodes.concat(vakantiePeriodesUitFormulier(formulier));
}
async function voegAfwezigheidsperiodeToe(spelerId, van, tot, reden) {
  const id = genId();
  const res = await sbWrite('afwezigheidsperiodes', 'POST', { id, speler_id: spelerId, van, tot, reden: reden || '' });
  return (res && res._error) ? null : id;
}
async function verwijderAfwezigheidsperiode(id) {
  return await sbWrite('afwezigheidsperiodes?id=eq.' + id, 'DELETE');
}
async function haalAlleWissels() {
  const res = await sbFetch('wissels?select=*&order=wedstrijd_minuut.asc,created_at.asc');
  return res && !res._error ? res : [];
}
// Alle positiewissels (2 spelers die al op het veld staan ruilen van positie,
// zie registreerPositieWissel) — nodig om spelerPositiesInWedstrijd() (index.html)
// hiermee rekening te laten houden, anders mist die reconstructie precies dit
// soort wissel. Gemeld door gebruiker 2026-09-21.
async function haalAllePositieWissels() {
  const res = await sbFetch('positie_wissels?select=*&order=wedstrijd_minuut.asc,created_at.asc');
  return res && !res._error ? res : [];
}
// ─── Datalaag: Doelpunten (structureel, per helft — voor "Doelpunten per fase" op
// het desktop-dashboard). Los van de vrije-tekst-notities in live_updates: elke +1-tik
// tijdens Live (ltAfrondenDoelpunt*() in index.html) schrijft hier direct een eigen rij
// weg, i.p.v. alleen lokaal in liveNotities te blijven hangen tot iemand 'm apart deelt. ───
// spelerId/assistSpelerId/eigenDoelpunt toegevoegd (2026-09-13, optioneel —
// bestaande aanroepen zonder deze argumenten blijven werken) voor de
// doelpunt-pop-up in index.html: wie scoort/assist bij een eigen doelpunt,
// of welke eigen speler een eigen doelpunt (own goal) veroorzaakte bij een
// doelpunt vóór ons.
async function registreerDoelpunt(wedstrijdId, kant, helft, minuut, spelerId, assistSpelerId, eigenDoelpunt) {
  const res = await sbLive('doelpunten', 'POST', {
    id: genId(), wedstrijd_id: wedstrijdId, kant, helft, wedstrijd_minuut: minuut,
    speler_id: spelerId || null, assist_speler_id: assistSpelerId || null, eigen_doelpunt: !!eigenDoelpunt,
  }, { label: kant === 'eigen' ? 'Doelpunt voor' : 'Doelpunt tegen', minuut });
  return (res && res._error) ? null : res;
}
async function haalAlleDoelpunten() {
  const res = await sbFetch('doelpunten?select=*&order=created_at.asc');
  return res && !res._error ? res : [];
}
// ─── Datalaag: Kaarten (geel/rood, structureel) — zelfde patroon als
// Doelpunten hierboven: elke registratie tijdens Live schrijft direct een
// eigen rij weg. speler_id is hier wél verplicht (anders van geen nut voor
// Inzicht/spelersprofiel), in tegenstelling tot doelpunten waar de scorer
// ook onbekend/overgeslagen kan zijn.
async function registreerKaart(wedstrijdId, spelerId, type, helft, minuut) {
  const res = await sbLive('kaarten', 'POST', {
    id: genId(), wedstrijd_id: wedstrijdId, speler_id: spelerId, type, helft, wedstrijd_minuut: minuut,
  }, { label: 'Kaart', minuut });
  return (res && res._error) ? null : res;
}
async function haalAlleKaarten() {
  const res = await sbFetch('kaarten?select=*&order=created_at.asc');
  return res && !res._error ? res : [];
}
// Achteraf toevoegen/verwijderen van een kaart bij Wedstrijd bewerken (naast
// de live registratie hierboven) — helft is hier bewust optioneel (kolom is
// sinds de kaarten_helft_optioneel-migratie nullable): bij een correctie of
// een niet-Live ingevoerde wedstrijd weet een trainer dat vaak niet meer
// precies. Gevraagd door gebruiker 2026-09-26 (de gele kaart van een speler bij een
// al gespeelde wedstrijd kon nergens ingevoerd worden).
async function verwijderKaart(id) {
  return await sbWrite('kaarten?id=eq.' + id, 'DELETE');
}
// Eind-minuut per wedstrijd (uit live_updates, type 'einde') — nodig om de speeltijd van een
// speler die de wedstrijd op het veld heeft uitgespeeld correct af te sluiten (zie berekenSpeeltijd).
async function haalAlleEindeMomenten() {
  const res = await sbFetch('live_updates?select=wedstrijd_id,wedstrijd_minuut&type=eq.einde');
  const map = {};
  if (res && !res._error) res.forEach(r => { map[r.wedstrijd_id] = r.wedstrijd_minuut; });
  return map;
}

// Bepaalt hoeveel minuten een speler heeft gespeeld in één wedstrijd: start vanaf het eerste
// 'erin'-moment (of vanaf minuut 0 als de speler in de basisopstelling stond), tot het
// eerstvolgende 'eruit'-moment, opgeteld over alle periodes op het veld. Gebruikt dezelfde
// helft-lengte als de live-klok (incl. 2e-helft-offset) om de minuut van elk moment correct te
// duiden — die minuten liggen al vast per wissel-rij (wedstrijd_minuut), dus hier alleen optellen.
// Een open periode zonder afsluitend moment telt NIET mee (zie eindMinuut hieronder) — beter een
// gemiste minuut dan een gegokte.
function berekenSpeeltijd(wedstrijdId, spelerId, wedstrijd, wisselsVoorWedstrijd, eindMinuut) {
  const eigenWissels = (wisselsVoorWedstrijd || [])
    .filter(w => w.wedstrijd_id === wedstrijdId && w.speler_id === spelerId)
    .sort((a, b) => (a.wedstrijd_minuut||0) - (b.wedstrijd_minuut||0));
  const inBasisopstelling = wedstrijd && wedstrijd.wed_lineup &&
    Object.values(wedstrijd.wed_lineup).includes(spelerId);
  let minuten = 0;
  let veldSinds = inBasisopstelling ? 0 : null;
  eigenWissels.forEach(w => {
    if (w.moment === 'erin') { veldSinds = w.wedstrijd_minuut || 0; }
    else if (w.moment === 'eruit') {
      if (veldSinds != null) { minuten += Math.max(0, (w.wedstrijd_minuut || 0) - veldSinds); }
      veldSinds = null;
    }
  });
  if (veldSinds != null && eindMinuut != null) {
    minuten += Math.max(0, eindMinuut - veldSinds);
  }
  return minuten;
}

// ─── Spelerontwikkeling: gedeelde constanten ───
// Eén canonieke plek voor de 15 vaardigheden + 4-punts-schaal, gebruikt door zowel het
// spelerformulier als de trainersbeoordeling — voorkomt dat beide kanten uit de pas lopen.
const FORM_SKILLS = {
  techniek: ['Balcontrole','Dribbel','Passen van de bal','Schieten op doel'],
  tactiek:  ['Positiespel','Inzicht','Teamplayer'],
  fysiek:   ['Conditie','Explosieve kracht','Duel kracht'],
  mentaal:  ['Gedrag','Motivatie','Aandacht','Discipline','Omgaan met tegenslag'],
};
const SKILL_OPTIES = ['Ontwikkel punt','Voldoende','Goed','Zeer goed'];

// ─── Datalaag: Spelerontwikkeling ───
async function haalSpelerBeoordelingenGeschiedenis(spelerId) {
  const res = await sbFetch('speler_beoordelingen?select=*&speler_id=eq.' + spelerId + '&order=created_at.asc');
  return res && !res._error ? res : [];
}
async function haalTrainerBeoordelingenGeschiedenis(spelerId) {
  const res = await sbFetch('trainer_beoordelingen?select=*&speler_id=eq.' + spelerId + '&order=created_at.asc');
  return res && !res._error ? res : [];
}
async function nieuweTrainerBeoordeling(spelerId, skills, gedeeldMetSpeler) {
  return await sbFetch('trainer_beoordelingen', 'POST', {
    id: genId(), speler_id: spelerId, skills, gedeeld_met_speler: !!gedeeldMetSpeler,
  });
}
async function intrekkenTrainerBeoordeling(id) {
  return await sbFetch('trainer_beoordelingen?id=eq.' + id, 'DELETE');
}
// Alle beoordelingen van alle spelers in één keer (voor het teambrede Dashboard)
async function haalAlleTrainerBeoordelingen() {
  const res = await sbFetch('trainer_beoordelingen?select=*&order=created_at.asc');
  return res && !res._error ? res : [];
}
async function haalAlleSpelerBeoordelingen() {
  const res = await sbFetch('speler_beoordelingen?select=*&order=created_at.asc');
  return res && !res._error ? res : [];
}

// Herbruikbare foutmelding voor een mislukte Supabase-verbindingstest (het resultaat van
// sbFetch('players?limit=1&select=id')) — gebruikt door initSupabase() zelf, en door V2's
// eigen koppel-scherm (index.html/Interface V2), zodat beide dezelfde, al beproefde boodschappen
// tonen zonder de mapping op twee plekken te onderhouden.
function sbVerbindingsfout(test) {
  const s = test?.status || 0;
  return s === 0   ? '❌ Netwerkfout — controleer de URL'
       : s === 401 || s === 403 ? '❌ Ongeldige API key'
       : s === 404 ? '❌ Tabellen niet gevonden — SQL nog niet uitgevoerd?'
       : '❌ Fout ' + s + ': ' + (test?.message || '');
}

async function initSupabase(statusElId) {
  SB_URL = localStorage.getItem('sb_url') || SB_URL_DEFAULT;
  SB_KEY  = localStorage.getItem('sb_key')  || SB_KEY_DEFAULT;
  const banner  = document.getElementById('config-banner');
  const syncBar = document.getElementById('sync-bar');
  const msgEl   = document.getElementById('sync-msg');

  if (!SB_URL || !SB_KEY) {
    if (banner)  banner.style.display  = 'block';
    if (syncBar) syncBar.style.display = 'none';
    return false;
  }
  if (banner)  banner.style.display  = 'none';
  if (syncBar) { syncBar.style.display = 'flex'; syncBar.className = 'sync-bar sync-loading'; }
  if (msgEl)   msgEl.textContent = 'Verbinden...';
  const sb_url_el = document.getElementById('sb-url');
  const sb_key_el = document.getElementById('sb-key');
  if (sb_url_el) sb_url_el.value = SB_URL;
  if (sb_key_el) sb_key_el.value = SB_KEY;

  const test = await sbFetch('players?limit=1&select=id');
  if (!test || test._error) {
    if (syncBar) syncBar.className = 'sync-bar sync-err';
    supabaseReady = false;
    if (msgEl) msgEl.textContent = sbVerbindingsfout(test);
    return false;
  }
  if (syncBar) syncBar.className = 'sync-bar sync-ok';
  if (msgEl)   msgEl.textContent = '✓ Verbonden met Supabase';
  supabaseReady = true;
  return true;
}

// ─── STATE (localStorage) ───

function savePlayers(players)      { localStorage.setItem('fcp_players',      JSON.stringify(players)); }
function saveLineup(lineup)        { localStorage.setItem('fcp_lineup',       JSON.stringify(lineup)); }
function saveSessionNotes(notes)   { localStorage.setItem('fcp_snotes',       JSON.stringify(notes)); }

// Gedeelde sleutel-opbouw voor de session_notes-tabel, die als generieke opslag dient voor
// meerdere soorten data (trainingsaantekeningen, video-URL's, spelerformulieren, instellingen).
// Elke soort krijgt een eigen prefix zodat ze structureel nooit kunnen botsen — dit is de
// ENIGE plek die deze prefixen kent, zodat een nieuwe soort data hier bewust bij moet komen
// in plaats van dat iedere pagina zelf een sleutel verzint.
function trainingNoteKey(nk)  { return 'training-note:' + nk; }
function stripNoteKeyPrefix(key) {
  if (key.startsWith('training-note:')) return key.slice('training-note:'.length);
  if (key.startsWith('training-url:'))  return key.slice('training-url:'.length);
  return key;
}
function saveCustomOef(oef)        { localStorage.setItem('fcp_oef',          JSON.stringify(oef)); }
function saveCategories(cats)      { localStorage.setItem('fcp_cats',         JSON.stringify(cats)); }
function saveWedstrijden(wed)      { localStorage.setItem('fcp_wed',          JSON.stringify(wed)); }
function saveCustomWeken(weken)    { localStorage.setItem('fcp_custom_weken', JSON.stringify(weken)); }

// ─── Datalaag: Trainingsweken & -sessies (training_weken/training_sessies) ───
// Vervangt de vroegere custom_weken-singleton-blob (hele array in 1 JSON-kolom,
// DELETE+POST bij elke wijziging). Dat kostte op 9 sept een echte trainings-
// bewerking: een mislukte schrijfactie ging stil verloren, én sowieso kon de
// laatste opslag van twee rond hetzelfde moment gemaakte wijzigingen de andere
// zonder foutmelding overschrijven, omdat allebei de hele array vervingen. Nu
// per week/sessie een eigen rij met een eigen stabiel id, zoals de rest van de
// app al werkt — een wijziging aan sessie X kan nooit meer een wijziging aan
// sessie Y overschrijven, ongeacht de volgorde waarin ze binnenkomen.
function nieuwTrainingId() { return 'i' + Date.now() + Math.random().toString(36).slice(2, 8); }
// weken expliciet meegeven i.p.v. hier zelf op te halen: de aanroeper geeft
// de actuele array mee (customWeken() in index.html).
function sessieKey(weken, wi, si) {
  const wk = weken[wi];
  const id = wk && wk.sessies && wk.sessies[si] && wk.sessies[si].id;
  // Val terug op de oude positie-sleutel als er (nog) geen id bekend is — zou na
  // de migratie niet meer moeten voorkomen, puur defensief.
  return id || ('cw' + wi + '_' + si);
}
function toSbSessie(sessie, weekId, volgorde) {
  return {
    id: sessie.id || ('i' + Date.now() + Math.random().toString(36).slice(2, 6)),
    week_id: weekId, dag: sessie.dag, blokken: sessie.blokken || [], volgorde,
  };
}
async function createTrainingWeek(week) {
  const weekId = week.id || ('i' + Date.now() + Math.random().toString(36).slice(2, 6));
  const resWeek = await sbWrite('training_weken', 'POST', { id: weekId, iso_date: week.isoDate, focus: week.focus || '', week_nr: week.weekNr || null });
  if (resWeek && resWeek._error) return resWeek;
  const sessies = week.sessies || [];
  for (let i = 0; i < sessies.length; i++) {
    const res = await sbWrite('training_sessies', 'POST', toSbSessie(sessies[i], weekId, i));
    if (res && res._error) return res;
  }
  return { id: weekId };
}
async function deleteTrainingWeek(id) {
  return await sbWrite('training_weken?id=eq.' + id, 'DELETE');
}
async function createTrainingSessie(weekId, sessie, volgorde) {
  return await sbWrite('training_sessies', 'POST', toSbSessie(sessie, weekId, volgorde));
}
async function updateTrainingSessie(id, velden) {
  return await sbWrite('training_sessies?id=eq.' + id, 'PATCH', velden);
}
async function deleteTrainingSessie(id) {
  return await sbWrite('training_sessies?id=eq.' + id, 'DELETE');
}

// ─── SUPABASE LOAD ALL ───
async function loadFromSupabase() {
  const [pl, lu, sn, oe, ca, wd, pr, aanw, tw, cf, ts] = await Promise.all([
    sbFetch('players?select=*&order=created_at'),
    sbFetch('lineup?select=*'),
    sbFetch('session_notes?select=*'),
    sbFetch('custom_oef?select=*&order=created_at'),
    sbFetch('categories?select=*&order=sort_order'),
    sbFetch('wedstrijden?select=*&order=created_at'),
    sbFetch('principes?select=*&order=sort_order'),
    sbFetch('aanwezigheid?select=*'),
    sbFetch('training_weken?select=*&order=iso_date'),
    sbFetch('custom_formaties?select=*&order=sort_order'),
    sbFetch('training_sessies?select=*&order=volgorde'),
  ]);
  const result = {};
  if (pl && !pl._error) { result.players = pl; savePlayers(pl); }
  if (lu && !lu._error) {
    const lineup = {};
    lu.forEach(r => { lineup[r.pos_id] = r.player_id; });
    result.lineup = lineup; saveLineup(lineup);
  }
  if (sn && !sn._error) {
    const notes = {};
    // 'training-note:' en 'training-url:' zijn een opslag-detail (voorkomt botsing met
    // andere soorten data in dezelfde tabel) — de rest van de app blijft gewoon de kale
    // sleutel ('cw0_1') gebruiken, dus hier strippen we de prefix meteen bij het inlezen.
    sn.forEach(r => { notes[stripNoteKeyPrefix(r.note_key)] = r.content; });
    result.sessionNotes = notes; saveSessionNotes(notes);
    // absRedenen laden als die in session_notes staan
    if (notes['abs_redenen']) {
      try {
        const redenen = JSON.parse(notes['abs_redenen']);
        if (Array.isArray(redenen)) { result.absRedenen = redenen; localStorage.setItem('fcp_abs_redenen', JSON.stringify(redenen)); }
      } catch(e) {}
    }
    if (notes['wissel_redenen']) {
      try {
        const redenen = JSON.parse(notes['wissel_redenen']);
        if (Array.isArray(redenen)) { result.wisselRedenen = redenen; localStorage.setItem('fcp_wissel_redenen', JSON.stringify(redenen)); }
      } catch(e) {}
    }
    if (notes['team_config']) {
      try {
        const cfg = JSON.parse(notes['team_config']);
        if (cfg && cfg.naam) { result.teamConfig = cfg; localStorage.setItem('fcp_team_config', JSON.stringify(cfg)); }
      } catch(e) {}
    }
    if (notes['spelvorm']) {
      const sv = parseInt(notes['spelvorm'], 10);
      if (sv) { result.spelvorm = sv; localStorage.setItem('fcp_spelvorm', String(sv)); }
    }
    if (notes['actieve_formatie']) {
      result.formatie = notes['actieve_formatie']; localStorage.setItem('fcp_formatie', notes['actieve_formatie']);
    }
    if (notes['fallback_formatie']) {
      result.formatieFallback = notes['fallback_formatie']; localStorage.setItem('fcp_formatie_fallback', notes['fallback_formatie']);
    }
  }
  if (oe && !oe._error) {
    const oef = oe.map(o => ({
      ...o,
      desc: o.desc || o.beschrijving || '',
      stappen: o.stappen || [],
      pr: [],
      formaties: Array.isArray(o.formaties) ? o.formaties : (typeof o.formaties === 'string' && o.formaties ? JSON.parse(o.formaties) : []),
    }));
    result.customOef = oef; saveCustomOef(oef);
  }
  if (ca && !ca._error && ca.length) {
    const cats = ca.map(c => c.naam);
    result.categories = cats; saveCategories(cats);
  }
  if (wd && !wd._error) {
    const wedstrijden = wd.map(w => ({
      ...w,
      isoDate:    w.iso_date || w.isoDate || '',
      ratings:    typeof w.ratings === 'string' ? JSON.parse(w.ratings || '{}') : (w.ratings || {}),
      motm:       w.motm || null,
      gespeeld:   w.gespeeld || false,
      afwezig:    typeof w.afwezig === 'string' ? JSON.parse(w.afwezig || '[]') : (w.afwezig || []),
      aanwezig:   typeof w.aanwezig === 'string' ? JSON.parse(w.aanwezig || '[]') : (w.aanwezig || []),
      wed_lineup: typeof w.wed_lineup === 'string' ? JSON.parse(w.wed_lineup || '{}') : (w.wed_lineup || {}),
    }));
    result.wedstrijden = wedstrijden; saveWedstrijden(wedstrijden);
  }
  if (pr && !pr._error && pr.length) { result.principes = pr; }
  if (aanw && !aanw._error) {
    const aanwObj = {};
    // Drempel was 20 tekens — te krap sinds sessie-id's nu stabiele id's zijn
    // (nieuwTrainingId() ~20 tekens, de migratie-generated uuid's tot 36 tekens)
    // i.p.v. de oude, korte cw{wi}_{si}-notatie. Opgehoogd naar 40; de eigenlijke
    // corruptiesignalen ("[object Object]"/beginnend met "{") blijven de
    // daadwerkelijke check.
    aanw.filter(r => r.training_key && r.training_key !== '[object Object]' && r.training_key.length < 40).forEach(r => {
      if (!aanwObj[r.training_key]) aanwObj[r.training_key] = {};
      // Ondersteuning voor oud formaat (boolean) en nieuw formaat ({afwezig, reden})
      if (typeof r.aanwezig === 'boolean') {
        aanwObj[r.training_key][r.player_id] = { afwezig: !r.aanwezig, reden: r.reden || '' };
      } else {
        aanwObj[r.training_key][r.player_id] = r.aanwezig;
      }
    });
    result.aanwezigheid = aanwObj;
    // Opschonen - verwijder corrupte keys (te lang of object Object)
    Object.keys(aanwObj).forEach(k => {
      if (k.length > 40 || k.includes('[object') || k.startsWith('{')) delete aanwObj[k];
    });
    localStorage.setItem('fcp_aanw', JSON.stringify(aanwObj));
  }
  // training_weken/training_sessies zijn per-rij (elk met een eigen stabiel id) i.p.v. de
  // vroegere custom_weken-singleton-blob — hier client-side weer samengevoegd tot exact
  // dezelfde geneste vorm die de rest van de app altijd al las, nu wél met een echt id per
  // week/sessie i.p.v. alleen een array-positie.
  if (tw && !tw._error && ts && !ts._error) {
    const weken = tw.map(w => ({
      id: w.id, isoDate: w.iso_date, focus: w.focus || '', weekNr: w.week_nr,
      sessies: ts.filter(s => s.week_id === w.id).sort((a, b) => a.volgorde - b.volgorde)
        .map(s => ({ id: s.id, dag: s.dag, blokken: s.blokken || [] })),
    }));
    result.customWeken = weken; saveCustomWeken(weken);
  }
  if (cf && !cf._error) {
    const eigenFormaties = cf.map(f => ({
      ...f,
      posities: typeof f.posities === 'string' ? JSON.parse(f.posities || '[]') : (f.posities || []),
    }));
    result.customFormaties = eigenFormaties;
    saveCustomFormatiesLijst(eigenFormaties);
    FORMATIES = loadFormaties();
  }
  return result;
}

// ─── DEFAULT PRINCIPES ───
const DEFAULT_PRINCIPES = [
  { id:'p1', code:'P1', naam:'Ruimte voor bezit',
    beschrijving:'Balbezit is een middel, niet het doel. FCP circuleert geduldig totdat de verdediging beweegt en er echte ruimte ontstaat.',
    voorbeeld:'Zes passes breed om de verdediging te laten schuiven, daarna plots diep op de vrijgekomen speler.',
    kleur_bg:'#0a1e10', kleur_border:'#1a5030', kleur_text:'#70e890' },
  { id:'p2', code:'P2', naam:'Smalle kanalen AM-ers',
    beschrijving:'De AM-ers spelen centraal in smalle verticale kanalen. Ze trekken naar binnen om ruimte te creëren voor de backs.',
    voorbeeld:'AM ontvangt in het centrum, draait en speelt direct diep op ST of kaatst terug op VM.',
    kleur_bg:'#160e28', kleur_border:'#3a2060', kleur_text:'#a080f8' },
  { id:'p3', code:'P3', naam:'Derde-man back',
    beschrijving:'De back is de derde man in een combinatie. Back speelt op VM, AM trekt naar binnen, back maakt de diepterun.',
    voorbeeld:'Rechtsback past op VM. AM trekt centraal. VM speelt diep op de doorgelopen back.',
    kleur_bg:'#241400', kleur_border:'#603010', kleur_text:'#f0a040' },
  { id:'p4', code:'P4', naam:'Counterpressing reflex',
    beschrijving:'Direct na balverlies wordt collectief druk gezet binnen 3-5 seconden. Een reflex die getraind wordt.',
    voorbeeld:'AM verliest bal, naastgelegen spelers sluiten direct af. Groepsbeweging, geen individuele actie.',
    kleur_bg:'#240010', kleur_border:'#601030', kleur_text:'#f04070' },
  { id:'p5', code:'P5', naam:'VM-ers meebewegen omhoog',
    beschrijving:'De dubbele VM fungeert niet als statisch schild. Als het veld veroverd is, schuift de VM mee omhoog.',
    voorbeeld:'Na opbouw via backs schuift VM mee omhoog als derde pasoptie voor de AM.',
    kleur_bg:'#001828', kleur_border:'#104060', kleur_text:'#40a8f0' },
  { id:'p6', code:'P6', naam:'Simpel + direct',
    beschrijving:'Technische complexiteit is nooit het doel. 1 of 2 touch, driehoekjes vormen, doorlopen na de pas.',
    voorbeeld:'Ontvangen, aannemen, doorspelen, doorlopen. De eenvoudigste oplossing is bijna altijd de juiste.',
    kleur_bg:'#101800', kleur_border:'#304010', kleur_text:'#a8e040' },
];

// ─── FORMATIES LIBRARY ───
// Standaard formaties - uitbreidbaar via instellingen
// Labels uniform getrokken naar 6 Nederlandse rollen (Keeper/CV/VV/MID/AM/
// AANV, met -L/-C/-R/-CL/-CR waar nodig) — voorheen verzon elke formatie
// z'n eigen vocabulaire (VM/DM/CM/LW/RW/CF/LAM/CAM/RAM naast het Nederlandse
// DEF/MID/AANV van de kleinere spelvormen), waardoor "Passende positie
// eerst" (openOpstSlotKiezer, index.html) bij kleinere spelvormen nooit iets
// vond en bij 11-tegen-11 alleen bij toevallig gelijke labels. `id` blijft
// ongewijzigd (die zit al in opgeslagen wed_lineup-data), alleen `label`
// (het zichtbare pil-tekstje + waar spelers hun voorkeurspositie op taggen)
// is aangepast. Afgestemd met gebruiker 2026-09-14.
const FORMATIES_BUILTIN = {
  '4222': { label:'4-2-2-2', spelvorm:11, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'LB',   label:'VV-L',  role:'back',   x:14, y:72},
    {id:'CB_L', label:'CV-L',  role:'cb',     x:36, y:75},
    {id:'CB_R', label:'CV-R',  role:'cb',     x:64, y:75},
    {id:'RB',   label:'VV-R',  role:'back',   x:86, y:72},
    {id:'VM_L', label:'MID-L', role:'dm',     x:36, y:53},
    {id:'VM_R', label:'MID-R', role:'dm',     x:64, y:53},
    {id:'AM_L', label:'AM-L',  role:'am',     x:24, y:36},
    {id:'AM_R', label:'AM-R',  role:'am',     x:76, y:36},
    {id:'ST_L', label:'AANV-L',role:'st',     x:14, y:16},
    {id:'ST_R', label:'AANV-R',role:'st',     x:86, y:16},
  ]},
  '14231': { label:'4-2-3-1', spelvorm:11, pos:[
    {id:'GK',  label:'GK',    role:'keeper', x:50, y:88},
    {id:'LB',  label:'VV-L',  role:'back',   x:14, y:72},
    {id:'CB_L',label:'CV-L',  role:'cb',     x:36, y:75},
    {id:'CB_R',label:'CV-R',  role:'cb',     x:64, y:75},
    {id:'RB',  label:'VV-R',  role:'back',   x:86, y:72},
    {id:'DM_L',label:'MID-L', role:'dm',     x:38, y:57},
    {id:'DM_R',label:'MID-R', role:'dm',     x:62, y:57},
    {id:'LAM', label:'AM-L',  role:'am',     x:18, y:38},
    {id:'CAM', label:'AM-C',  role:'am',     x:50, y:38},
    {id:'RAM', label:'AM-R',  role:'am',     x:82, y:38},
    {id:'CF',  label:'AANV-C',  role:'st',     x:50, y:16},
  ]},
  '433a': { label:'4-3-3 (punt achter)', spelvorm:11, pos:[
    {id:'GK',  label:'GK',    role:'keeper', x:50, y:88},
    {id:'LB',  label:'VV-L',  role:'back',   x:14, y:72},
    {id:'CB_L',label:'CV-L',  role:'cb',     x:36, y:75},
    {id:'CB_R',label:'CV-R',  role:'cb',     x:64, y:75},
    {id:'RB',  label:'VV-R',  role:'back',   x:86, y:72},
    {id:'CM_L',label:'MID-L', role:'dm',     x:22, y:52},
    {id:'CM_C',label:'MID-C', role:'dm',     x:50, y:60},
    {id:'CM_R',label:'MID-R', role:'dm',     x:78, y:52},
    {id:'LW',  label:'AM-L',  role:'am',     x:14, y:28},
    {id:'ST',  label:'AANV-C',  role:'st',     x:50, y:16},
    {id:'RW',  label:'AM-R',  role:'am',     x:86, y:28},
  ]},
  '352': { label:'3-5-2 (punt voor)', spelvorm:11, pos:[
    {id:'GK',  label:'GK',    role:'keeper', x:50, y:88},
    {id:'CB_L',label:'CV-L',  role:'cb',     x:26, y:75},
    {id:'CB_C',label:'CV-C',  role:'cb',     x:50, y:78},
    {id:'CB_R',label:'CV-R',  role:'cb',     x:74, y:75},
    {id:'LWB', label:'VV-L',  role:'back',   x:10, y:55},
    {id:'CM_L',label:'MID-L', role:'dm',     x:32, y:55},
    {id:'CM_C',label:'MID-C', role:'dm',     x:50, y:60},
    {id:'CM_R',label:'MID-R', role:'dm',     x:68, y:55},
    {id:'RWB', label:'VV-R',  role:'back',   x:90, y:55},
    {id:'ST_L',label:'AANV-L',role:'st',     x:36, y:22},
    {id:'ST_R',label:'AANV-R',role:'st',     x:64, y:22},
  ]},
  '13421': { label:'3-4-2-1', spelvorm:11, pos:[
    {id:'GK',  label:'GK',     role:'keeper', x:50, y:88},
    {id:'CB_L',label:'CV-L',   role:'cb',     x:26, y:75},
    {id:'CB_C',label:'CV-C',   role:'cb',     x:50, y:78},
    {id:'CB_R',label:'CV-R',   role:'cb',     x:74, y:75},
    {id:'LM',  label:'MID-L',  role:'dm',     x:10, y:57},
    {id:'CM_L',label:'MID-CL', role:'dm',     x:36, y:60},
    {id:'CM_R',label:'MID-CR', role:'dm',     x:64, y:60},
    {id:'RM',  label:'MID-R',  role:'dm',     x:90, y:57},
    {id:'AM_L',label:'AM-L',   role:'am',     x:36, y:38},
    {id:'AM_R',label:'AM-R',   role:'am',     x:64, y:38},
    {id:'CF',  label:'AANV-C',   role:'st',     x:50, y:16},
  ]},
  '442v': { label:'4-4-2 vlak', spelvorm:11, pos:[
    {id:'GK',  label:'GK',     role:'keeper', x:50, y:88},
    {id:'LB',  label:'VV-L',   role:'back',   x:14, y:72},
    {id:'CB_L',label:'CV-L',   role:'cb',     x:36, y:75},
    {id:'CB_R',label:'CV-R',   role:'cb',     x:64, y:75},
    {id:'RB',  label:'VV-R',   role:'back',   x:86, y:72},
    {id:'LM',  label:'MID-L',  role:'dm',     x:14, y:52},
    {id:'CM_L',label:'MID-CL', role:'dm',     x:38, y:55},
    {id:'CM_R',label:'MID-CR', role:'dm',     x:62, y:55},
    {id:'RM',  label:'MID-R',  role:'dm',     x:86, y:52},
    {id:'ST_L',label:'AANV-L', role:'st',     x:36, y:20},
    {id:'ST_R',label:'AANV-R', role:'st',     x:64, y:20},
  ]},
  '442r': { label:'4-4-2 ruit', spelvorm:11, pos:[
    {id:'GK',  label:'GK',    role:'keeper', x:50, y:88},
    {id:'LB',  label:'VV-L',  role:'back',   x:14, y:72},
    {id:'CB_L',label:'CV-L',  role:'cb',     x:36, y:75},
    {id:'CB_R',label:'CV-R',  role:'cb',     x:64, y:75},
    {id:'RB',  label:'VV-R',  role:'back',   x:86, y:72},
    {id:'LM',  label:'MID-L', role:'dm',     x:14, y:52},
    {id:'CM_A',label:'AM-C',  role:'am',     x:50, y:40},
    {id:'CM_V',label:'MID-C', role:'dm',     x:50, y:60},
    {id:'RM',  label:'MID-R', role:'dm',     x:86, y:52},
    {id:'ST_L',label:'AANV-L',role:'st',     x:36, y:20},
    {id:'ST_R',label:'AANV-R',role:'st',     x:64, y:20},
  ]},
  '532': { label:'5-3-2', spelvorm:11, pos:[
    {id:'GK',  label:'GK',    role:'keeper', x:50, y:88},
    {id:'LWB', label:'VV-L',  role:'back',   x:8,  y:68},
    {id:'CB_L',label:'CV-L',  role:'cb',     x:28, y:75},
    {id:'CB_C',label:'CV-C',  role:'cb',     x:50, y:78},
    {id:'CB_R',label:'CV-R',  role:'cb',     x:72, y:75},
    {id:'RWB', label:'VV-R',  role:'back',   x:92, y:68},
    {id:'CM_L',label:'MID-L', role:'dm',     x:28, y:52},
    {id:'CM_C',label:'MID-C', role:'dm',     x:50, y:55},
    {id:'CM_R',label:'MID-R', role:'dm',     x:72, y:52},
    {id:'ST_L',label:'AANV-L',role:'st',     x:36, y:22},
    {id:'ST_R',label:'AANV-R',role:'st',     x:64, y:22},
  ]},
  '433b': { label:'4-3-3 (punt voor)', spelvorm:11, pos:[
    {id:'GK',  label:'GK',    role:'keeper', x:50, y:88},
    {id:'LB',  label:'VV-L',  role:'back',   x:14, y:72},
    {id:'CB_L',label:'CV-L',  role:'cb',     x:36, y:75},
    {id:'CB_R',label:'CV-R',  role:'cb',     x:64, y:75},
    {id:'RB',  label:'VV-R',  role:'back',   x:86, y:72},
    {id:'CM_L',label:'MID-L', role:'dm',     x:36, y:55},
    {id:'CM_C',label:'AM-C',  role:'am',     x:50, y:45},
    {id:'CM_R',label:'MID-R', role:'dm',     x:64, y:55},
    {id:'LW',  label:'AM-L',  role:'am',     x:14, y:28},
    {id:'ST',  label:'AANV-C',  role:'st',     x:50, y:16},
    {id:'RW',  label:'AM-R',  role:'am',     x:86, y:28},
  ]},

  // ─── Kleinere spelvormen (4/6/7/8/9-tegen-9) ───
  // x/y-percentages in dezelfde coördinatenstijl als de 11-tegen-11-systemen
  // hierboven (x=50 midden, y=88 bij eigen doel, y=16 bij doel tegenstander).
  // MID/AANV-labels stonden hier al Nederlands en zijn ongewijzigd; alleen
  // DEF(-L/-C/-R) is naar VV/CV getrokken zodat het met de grote formaties
  // matcht.
  'sv4_22': { label:'2-2', spelvorm:4, pos:[
    {id:'ACHT_L',label:'VV-L',  role:'back', x:30, y:65},
    {id:'ACHT_R',label:'VV-R',  role:'back', x:70, y:65},
    {id:'VOOR_L',label:'AANV-L',role:'st',   x:30, y:30},
    {id:'VOOR_R',label:'AANV-R',role:'st',   x:70, y:30},
  ]},

  'sv6_212': { label:'2-1-2', spelvorm:6, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:30, y:68},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:70, y:68},
    {id:'MID',  label:'MID-C',   role:'dm',     x:50, y:48},
    {id:'AANV_L',label:'AANV-L',role:'st',    x:32, y:22},
    {id:'AANV_R',label:'AANV-R',role:'st',    x:68, y:22},
  ]},
  'sv6_131': { label:'1-3-1', spelvorm:6, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF',  label:'CV-C',    role:'cb',     x:50, y:68},
    {id:'MID_L',label:'MID-L', role:'dm',     x:25, y:45},
    {id:'MID_C',label:'MID-C', role:'dm',     x:50, y:48},
    {id:'MID_R',label:'MID-R', role:'dm',     x:75, y:45},
    {id:'AANV', label:'AANV-C',  role:'st',     x:50, y:20},
  ]},
  'sv6_221': { label:'2-2-1', spelvorm:6, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:30, y:68},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:70, y:68},
    {id:'MID_L',label:'MID-L', role:'dm',     x:30, y:42},
    {id:'MID_R',label:'MID-R', role:'dm',     x:70, y:42},
    {id:'AANV', label:'AANV-C',  role:'st',     x:50, y:18},
  ]},

  'sv7_321': { label:'3-2-1', spelvorm:7, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:25, y:68},
    {id:'DEF_C',label:'CV-C',    role:'cb',     x:50, y:72},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:75, y:68},
    {id:'MID_L',label:'MID-L', role:'dm',     x:32, y:44},
    {id:'MID_R',label:'MID-R', role:'dm',     x:68, y:44},
    {id:'AANV', label:'AANV-C',  role:'st',     x:50, y:18},
  ]},
  'sv7_231': { label:'2-3-1', spelvorm:7, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:32, y:68},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:68, y:68},
    {id:'MID_L',label:'MID-L', role:'dm',     x:20, y:46},
    {id:'MID_C',label:'MID-C', role:'dm',     x:50, y:48},
    {id:'MID_R',label:'MID-R', role:'dm',     x:80, y:46},
    {id:'AANV', label:'AANV-C',  role:'st',     x:50, y:18},
  ]},
  'sv7_222': { label:'2-2-2', spelvorm:7, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:32, y:68},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:68, y:68},
    {id:'MID_L',label:'MID-L', role:'dm',     x:30, y:44},
    {id:'MID_R',label:'MID-R', role:'dm',     x:70, y:44},
    {id:'AANV_L',label:'AANV-L',role:'st',    x:35, y:18},
    {id:'AANV_R',label:'AANV-R',role:'st',    x:65, y:18},
  ]},

  'sv8_331': { label:'3-3-1', spelvorm:8, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:22, y:70},
    {id:'DEF_C',label:'CV-C',    role:'cb',     x:50, y:74},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:78, y:70},
    {id:'MID_L',label:'MID-L', role:'dm',     x:22, y:46},
    {id:'MID_C',label:'MID-C', role:'dm',     x:50, y:48},
    {id:'MID_R',label:'MID-R', role:'dm',     x:78, y:46},
    {id:'AANV', label:'AANV-C',  role:'st',     x:50, y:18},
  ]},
  'sv8_232': { label:'2-3-2', spelvorm:8, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:30, y:70},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:70, y:70},
    {id:'MID_L',label:'MID-L', role:'dm',     x:20, y:46},
    {id:'MID_C',label:'MID-C', role:'dm',     x:50, y:48},
    {id:'MID_R',label:'MID-R', role:'dm',     x:80, y:46},
    {id:'AANV_L',label:'AANV-L',role:'st',    x:35, y:18},
    {id:'AANV_R',label:'AANV-R',role:'st',    x:65, y:18},
  ]},
  'sv8_322': { label:'3-2-2', spelvorm:8, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:22, y:70},
    {id:'DEF_C',label:'CV-C',    role:'cb',     x:50, y:74},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:78, y:70},
    {id:'MID_L',label:'MID-L', role:'dm',     x:32, y:44},
    {id:'MID_R',label:'MID-R', role:'dm',     x:68, y:44},
    {id:'AANV_L',label:'AANV-L',role:'st',    x:35, y:18},
    {id:'AANV_R',label:'AANV-R',role:'st',    x:65, y:18},
  ]},

  'sv9_332': { label:'3-3-2', spelvorm:9, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:22, y:72},
    {id:'DEF_C',label:'CV-C',    role:'cb',     x:50, y:76},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:78, y:72},
    {id:'MID_L',label:'MID-L', role:'dm',     x:22, y:48},
    {id:'MID_C',label:'MID-C', role:'dm',     x:50, y:50},
    {id:'MID_R',label:'MID-R', role:'dm',     x:78, y:48},
    {id:'AANV_L',label:'AANV-L',role:'st',    x:35, y:18},
    {id:'AANV_R',label:'AANV-R',role:'st',    x:65, y:18},
  ]},
  'sv9_341': { label:'3-4-1', spelvorm:9, pos:[
    {id:'GK',    label:'GK',     role:'keeper', x:50, y:88},
    {id:'DEF_L', label:'VV-L',   role:'back',   x:22, y:72},
    {id:'DEF_C', label:'CV-C',     role:'cb',     x:50, y:76},
    {id:'DEF_R', label:'VV-R',   role:'back',   x:78, y:72},
    {id:'MID_L', label:'MID-L',  role:'dm',     x:15, y:46},
    {id:'MID_CL',label:'MID-CL', role:'dm',     x:40, y:48},
    {id:'MID_CR',label:'MID-CR', role:'dm',     x:60, y:48},
    {id:'MID_R', label:'MID-R',  role:'dm',     x:85, y:46},
    {id:'AANV',  label:'AANV-C',   role:'st',     x:50, y:18},
  ]},
  'sv9_233': { label:'2-3-3', spelvorm:9, pos:[
    {id:'GK',   label:'GK',    role:'keeper', x:50, y:88},
    {id:'DEF_L',label:'VV-L',  role:'back',   x:32, y:70},
    {id:'DEF_R',label:'VV-R',  role:'back',   x:68, y:70},
    {id:'MID_L',label:'MID-L', role:'dm',     x:22, y:46},
    {id:'MID_C',label:'MID-C', role:'dm',     x:50, y:48},
    {id:'MID_R',label:'MID-R', role:'dm',     x:78, y:46},
    {id:'AANV_L',label:'AANV-L',role:'st',    x:25, y:18},
    {id:'AANV_C',label:'AANV-C',role:'st',    x:50, y:15},
    {id:'AANV_R',label:'AANV-R',role:'st',    x:75, y:18},
  ]},
};

// ─── Datalaag: Zelfgemaakte (sleepbare) formaties ───
// Zelfde patroon als custom_oef: lokale array-cache (fcp_custom_formaties) +
// Supabase-tabel custom_formaties, samengevoegd getoond met de vaste FORMATIES_BUILTIN.
function loadCustomFormaties() {
  return JSON.parse(localStorage.getItem('fcp_custom_formaties') || '[]');
}
function saveCustomFormatiesLijst(lijst) {
  localStorage.setItem('fcp_custom_formaties', JSON.stringify(lijst));
}
function toSbFormatie(f) {
  // sort_order alleen meesturen als expliciet gezet (nieuw aangemaakt of herschikt) —
  // JSON.stringify laat een undefined-property weg, dus een gewone bewerk-save laat
  // de bestaande volgorde in Supabase onaangeroerd.
  return { id:f.id, titel:f.titel, spelvorm:f.spelvorm, posities:f.posities || [], sort_order:f.sortOrder, wedstrijd_id:f.wedstrijd_id || null };
}
async function createFormatie(f) {
  return await sbFetch('custom_formaties', 'POST', toSbFormatie(f));
}
async function updateFormatieSortOrder(id, sortOrder) {
  return await sbWrite('custom_formaties?id=eq.' + id, 'PATCH', { sort_order: sortOrder });
}
async function updateFormatie(id, f) {
  return await sbFetch('custom_formaties?id=eq.' + id, 'PATCH', toSbFormatie(f));
}
async function deleteFormatieRemote(id) {
  return await sbWrite('custom_formaties?id=eq.' + id, 'DELETE');
}
// Rol per positie wordt bij het slepen bewaard als grove indeling
// (verdediger/midden/aanval/keeper — zie openFormatieEditor() in index.html) en hier vertaald
// naar dezelfde role-waarden als de vaste systemen, zodat eigen
// systemen overal hetzelfde werken. .label wordt niet apart
// opgeslagen (staat niet in de tabel) maar afgeleid uit .id, precies zoals de
// editor dat id al koos (bv. "DEF_L" -> "DEF-L").
const ROL_NAAR_ROLE = { verdediger:'back', midden:'dm', aanval:'st', keeper:'keeper' };
function normaliseerCustomFormatie(f) {
  // label: opgeslagen naam als die er is (wedstrijd-eigen systeem na slepen
  // tijdens Live houdt de oude id maar krijgt een nieuwe naam), anders van de id.
  const pos = (f.posities || []).map(p => ({
    id: p.id, label: p.label || p.id.replace(/_/g, '-'), role: ROL_NAAR_ROLE[p.rol] || 'dm', x: p.x, y: p.y,
  }));
  return { label: f.titel, spelvorm: f.spelvorm, pos, eigen: true, wedstrijdId: f.wedstrijd_id || null };
}
// ─── Positienamen per linie (pure logica, getest in tests/live-formatie-slepen-test.html) ───
// Eén regel voor de formatie-editor én posities verslepen tijdens Live: de
// hoogte (y, logisch staand, 100 = eigen doel) bepaalt de linie, en binnen een
// linie de volgorde van links naar rechts de zij-aanduiding. Zo wordt een
// verdediger die naar de middenlinie wordt gesleept ook echt "MID-…" — eis van
// de gebruiker 2026-12-13 (4-3-3 → 3-4-3: die speler is dan middenvelder).
function formatieLinieVan(y) { if (y > 60) return 'achter'; if (y >= 35) return 'midden'; return 'voor'; }
function formatieZijSuffix(i, totaal) { if (totaal <= 1) return ''; if (totaal === 2) return i === 0 ? 'L' : 'R'; if (totaal === 3) return ['L','C','R'][i]; if (totaal === 4) return ['L','CL','CR','R'][i]; if (totaal === 5) return ['L','CL','C','CR','R'][i]; return String(i + 1); }
// Geeft een kopie terug met .label per positie; id/x/y blijven ongemoeid.
function formatieLabelsVoorPosities(posities) {
  const lijst = (Array.isArray(posities) ? posities : []).filter(Boolean).map(p => ({ ...p }));
  const prefix = { achter: 'DEF', midden: 'MID', voor: 'AANV' };
  const linies = { achter: [], midden: [], voor: [] };
  lijst.forEach(p => { if (p.id === 'GK') { p.label = 'GK'; return; } linies[formatieLinieVan(p.y)].push(p); });
  Object.entries(linies).forEach(([linie, l]) => {
    l.sort((a, b) => a.x - b.x);
    l.forEach((p, i) => { const z = formatieZijSuffix(i, l.length); p.label = prefix[linie] + (z ? '-' + z : ''); });
  });
  return lijst;
}
// Namen na slepen tijdens Live (review 2026-12-13): een linie houdt haar
// bestaande namen (ook ingebouwde als VV-L/AM-L) zolang precies dezelfde
// posities erin staan in dezelfde links-rechts-volgorde. Alleen een linie
// waarin iemand bij- of wegging of de volgorde omdraaide, krijgt nieuwe namen
// volgens formatieLabelsVoorPosities — zo verandert niet ieders naam stil.
function formatieLabelsNaSlepen(origineel, nieuw) {
  const orig = (Array.isArray(origineel) ? origineel : []).filter(Boolean);
  const lijst = (Array.isArray(nieuw) ? nieuw : []).filter(Boolean).map(p => ({ ...p }));
  const volledig = formatieLabelsVoorPosities(lijst);
  const origVan = Object.fromEntries(orig.map(p => [p.id, p]));
  const volgorde = (posities, yVan, xVan) => {
    const per = { achter: [], midden: [], voor: [] };
    posities.forEach(p => { if (p.id !== 'GK') per[formatieLinieVan(yVan(p))].push(p); });
    Object.values(per).forEach(l => l.sort((a, b) => xVan(a) - xVan(b)));
    return Object.fromEntries(Object.entries(per).map(([k, l]) => [k, l.map(p => p.id).join('|')]));
  };
  const nu = volgorde(lijst, p => p.y, p => p.x);
  const toen = volgorde(orig, p => p.y, p => p.x);
  return lijst.map((p, i) => {
    if (p.id === 'GK') return { ...p, label: 'GK' };
    const linie = formatieLinieVan(p.y);
    const o = origVan[p.id];
    const ongewijzigd = nu[linie] === toen[linie] && o && o.label;
    return { ...p, label: ongewijzigd ? o.label : volledig[i].label };
  });
}
// Rol (keeper/verdediger/midden/aanval) uit een positienaam — zelfde herkenning
// als de rolkleur op het veld (fieldRoleClassV2 in index.html gebruikt dit).
function rolVanPositieLabel(label) {
  if (label === 'GK') return 'keeper';
  if (/^(LB|RB|CB|LWB|RWB|DEF|ACHT|CV|VV)/.test(label || '')) return 'verdediger';
  if (/^(ST|CF|LW|RW|AANV|VOOR)/.test(label || '')) return 'aanval';
  return 'midden';
}
function formatieTitelVoorPosities(posities) {
  const t = { achter: 0, midden: 0, voor: 0 };
  (Array.isArray(posities) ? posities : []).forEach(p => { if (p && p.id !== 'GK') t[formatieLinieVan(p.y)]++; });
  return [t.achter, t.midden, t.voor].filter(n => n > 0).join('-') || '—';
}
// Systeem dat alleen voor één wedstrijd geldt (custom_formaties.wedstrijd_id):
// zelfde vorm als een eigen systeem uit de editor, plus de positienaam per
// positie omdat de id (= sleutel in de opstelling) bewust gelijk blijft.
function maakWedstrijdFormatie(posities, wedstrijdId, id) {
  // Meegegeven namen (formatieLabelsNaSlepen) houden; anders zelf berekenen.
  const invoer = (Array.isArray(posities) ? posities : []).filter(Boolean);
  const metLabels = invoer.length && invoer.every(p => p.label) ? invoer : formatieLabelsVoorPosities(invoer);
  return {
    id, titel: formatieTitelVoorPosities(metLabels) + ' (deze wedstrijd)', spelvorm: metLabels.length,
    posities: metLabels.map(p => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y), rol: rolVanPositieLabel(p.label), label: p.label })), // rol volgt de naam, zoals de rolkleur
    wedstrijd_id: wedstrijdId,
  };
}
// Voor keuzelijsten: zonder wedstrijd-eigen systemen. Opzoeken op id gaat
// gewoon via het volledige object (alleFormatiesV2 / FORMATIES).
function kiesbareFormaties(alle) {
  const uit = {};
  Object.entries(alle || {}).forEach(([k, f]) => { if (!f || !f.wedstrijdId) uit[k] = f; });
  return uit;
}
// Laad gebruikersformaties uit localStorage
function loadFormaties() {
  const eigen = {};
  loadCustomFormaties().forEach(f => { eigen[f.id] = normaliseerCustomFormatie(f); });
  return { ...FORMATIES_BUILTIN, ...eigen };
}
// Filtert een formaties-object op spelvorm. Formaties zonder spelvorm-veld
// (bv. oudere eigen formaties) worden als 11-tegen-11 behandeld, zodat
// bestaande gebruikers niets merken totdat ze zelf een spelvorm kiezen.
function formatiesVoorSpelvorm(alle, spelvorm) {
  const sv = spelvorm || 11;
  const gefilterd = {};
  // Wedstrijd-eigen systemen (posities verslepen tijdens Live) horen in geen
  // enkele keuzelijst — alle aanroepers hiervan zijn keuzes, geen opzoekingen.
  Object.entries(kiesbareFormaties(alle)).forEach(([key, f]) => {
    if ((f.spelvorm || 11) === sv) gefilterd[key] = f;
  });
  return gefilterd;
}

// Backwards compat - FORMATIES verwijst nu naar de geladen set
let FORMATIES = loadFormaties();

// ─── TEAM INSTELLINGEN ───
function loadTeamInstellingen() {
  return JSON.parse(localStorage.getItem('fcp_team_config') || '{"naam":"","subtitel":"","trainer":""}');
}
function saveTeamInstellingen(config) {
  localStorage.setItem('fcp_team_config', JSON.stringify(config));
  // Sync naar Supabase via session_notes
  if (typeof supabaseReady !== 'undefined' && supabaseReady) {
    bewaarSessionNote('team_config', JSON.stringify(config));
  }
}

// ─── SPELVORM ───
function loadSpelvorm() {
  return parseInt(localStorage.getItem('fcp_spelvorm'), 10) || 11;
}
function saveSpelvorm(spelvorm) {
  const sv = parseInt(spelvorm, 10) || 11;
  localStorage.setItem('fcp_spelvorm', String(sv));
  // Sync naar Supabase via session_notes, zelfde patroon als team_config
  if (typeof supabaseReady !== 'undefined' && supabaseReady) {
    bewaarSessionNote('spelvorm', String(sv));
  }
  return sv;
}

// Welke opstelling (custom_formaties/FORMATIES_BUILTIN-id) als team-basis geldt.
// Was tot 2026-09-11 alleen lokaal (fcp_formatie) — anders dan de opstelling
// zelf (tabel lineup) en de systemen (custom_formaties), die al wel gesynchroniseerd
// waren. Gebruiker meldde dat dit per apparaat/trainer uit elkaar kon lopen.
// Zelfde session_notes-patroon als saveSpelvorm() hierboven.
function saveFormatie(id) {
  localStorage.setItem('fcp_formatie', id);
  if (typeof supabaseReady !== 'undefined' && supabaseReady) {
    bewaarSessionNote('actieve_formatie', id);
  }
  return id;
}

// Fallback-formatie — team-brede tweede formatie naast de hoofdformatie
// hierboven, zodat er tijdens Live in 1 tik tussen die twee gewisseld kan
// worden zonder de volledige lijst te hoeven doorlopen. Zelfde
// session_notes-patroon als saveFormatie().
function saveFormatieFallback(id) {
  localStorage.setItem('fcp_formatie_fallback', id);
  if (typeof supabaseReady !== 'undefined' && supabaseReady) {
    bewaarSessionNote('fallback_formatie', id);
  }
  return id;
}

// Hoofd- en fallback-formatie in 1 tik omwisselen — gevraagd door gebruiker
// 2026-09-15, vanuit Team/opstelling. Gewoon de twee ids omdraaien via de
// bestaande save-functies (zelfde sync naar session_notes), geen aparte
// code-path nodig.
function wisselHoofdEnFallback() {
  const hoofd = localStorage.getItem('fcp_formatie') || '';
  const fallback = localStorage.getItem('fcp_formatie_fallback') || '';
  if (!hoofd || !fallback) return;
  saveFormatie(fallback);
  saveFormatieFallback(hoofd);
  if (typeof renderTeamOpstelling === 'function') renderTeamOpstelling();
}

// ─── UTILITIES ───
function genId() { return 'i' + Date.now() + Math.random().toString(36).slice(2, 6); }

function safeEncode(str) {
  try { return btoa(unescape(encodeURIComponent(str))); }
  catch(e) { return btoa(str.replace(/[^-]/g, '?')); }
}
function safeDecode(str) {
  try { return decodeURIComponent(escape(atob(str))); }
  catch(e) { return atob(str); }
}

function showToast(msg, duurMs = 2200) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._hideTimer);
  t._hideTimer = setTimeout(() => {
    t.classList.remove('show');
    // Een openstaande "nieuwe versie"-melding mag niet door een gewone melding verdwijnen.
    if (t._updateMelding) setTimeout(toonUpdateMelding, 300);
  }, duurMs);
}

// Blijvende melding met knop zodra een nieuwe versie van de app klaarstaat (zie de
// service-worker-registratie onderaan). Bewust geen automatisch herladen: dat zou
// bijvoorbeeld een lopende Live-wedstrijd of een half ingevuld formulier onderbreken.
function toonUpdateMelding() {
  const t = document.getElementById('toast');
  if (!t || !t.classList.contains('app-toast')) return; // alleen in de trainersapp
  clearTimeout(t._hideTimer);
  t._updateMelding = true;
  t.innerHTML = '<span>Er is een nieuwe versie van de app.</span>'
    + '<button type="button" class="btn btn--primary btn--sm">Vernieuwen</button>';
  t.querySelector('button').onclick = () => location.reload();
  t.classList.add('show');
}

function formatDatumShort(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const mnd = ['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'];
  return d.getDate() + ' ' + mnd[d.getMonth()];
}

// ─── LANDSCAPE RESPONSIVE ───
function isLandscape() {
  // Touch-apparaat check: telefoon/tablet heeft coarse pointer, laptop niet
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  return isTouch && window.innerWidth > window.innerHeight;
}

function applyLandscape() {
  const ls = isLandscape();
  document.body.classList.toggle('is-landscape', ls);
  const nav = document.querySelector('.nav');
  if (nav) nav.classList.toggle('nav-landscape', ls);
}

// ─── Auth-functies (login/refresh/uitloggen) — raw fetch naar Supabase's
// eigen Auth-REST-API, zelfde stijl als sbFetch, geen supabase-js SDK nodig. ───
function saveAuthSession(session) {
  AUTH_ACCESS_TOKEN = session.access_token;
  AUTH_REFRESH_TOKEN = session.refresh_token;
  AUTH_EXPIRES_AT = Math.floor(Date.now() / 1000) + (session.expires_in || 3600);
  localStorage.setItem('sb_access_token', AUTH_ACCESS_TOKEN);
  localStorage.setItem('sb_refresh_token', AUTH_REFRESH_TOKEN);
  localStorage.setItem('sb_expires_at', String(AUTH_EXPIRES_AT));
}
function clearAuthSession() {
  AUTH_ACCESS_TOKEN = ''; AUTH_REFRESH_TOKEN = ''; AUTH_EXPIRES_AT = 0;
  localStorage.removeItem('sb_access_token');
  localStorage.removeItem('sb_refresh_token');
  localStorage.removeItem('sb_expires_at');
}
async function signIn(email, wachtwoord) {
  if (!SB_URL || !SB_KEY) return { _error: true, message: 'Geen Supabase-koppeling ingesteld.' };
  try {
    const r = await fetch(SB_URL + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: wachtwoord }),
    });
    let j;
    try { j = await r.json(); } catch (e) { return { _error: true, message: 'Kan geen verbinding maken — controleer de Project URL.' }; }
    if (!r.ok) return { _error: true, message: j.error_description || j.msg || 'Inloggen mislukt' };
    saveAuthSession(j);
    return { ok: true };
  } catch (e) { return { _error: true, message: 'Kan geen verbinding maken — controleer de Project URL.' }; }
}
async function refreshAuthSession() {
  if (!SB_URL || !SB_KEY || !AUTH_REFRESH_TOKEN) return false;
  try {
    const r = await fetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: AUTH_REFRESH_TOKEN }),
    });
    if (!r.ok) { clearAuthSession(); return false; }
    const j = await r.json();
    saveAuthSession(j);
    return true;
  } catch (e) { return false; }
}
function signOut() {
  clearAuthSession();
  location.reload();
}

// ─── Trainer-profielen (invite-only accounts) — trainer_profielen is de enige
// bron van waarheid voor "wie mag erin"; RLS checkt dit zelf ook (self-
// referentiële policy), dit is puur voor de UI (lijst tonen, rol bepalen). ───
let HUIDIGE_GEBRUIKER = null;
async function haalHuidigeGebruiker() {
  if (HUIDIGE_GEBRUIKER) return HUIDIGE_GEBRUIKER;
  if (!SB_URL || !AUTH_ACCESS_TOKEN) return null;
  try {
    const r = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + await huidigeAuthToken() } });
    if (!r.ok) return null;
    const j = await r.json();
    HUIDIGE_GEBRUIKER = { id: j.id, email: j.email };
    return HUIDIGE_GEBRUIKER;
  } catch(e) { return null; }
}
async function haalTrainerProfielen() {
  const res = await sbFetch('trainer_profielen?select=*&order=created_at.asc');
  return res && !res._error ? res : [];
}
// Elke actieve trainer mag beheren (uitnodigen/intrekken) — bewust geen
// hoofdtrainer-onderscheid, zelfde regel als de Edge Function en RLS hanteren.
async function magTrainersBeheren() {
  const mij = await haalHuidigeGebruiker();
  if (!mij) return false;
  const lijst = await haalTrainerProfielen();
  const eigen = lijst.find(t => t.user_id === mij.id);
  return !!(eigen && eigen.status === 'actief');
}
// Roept de invite-trainer Edge Function aan (service_role-key blijft server-side,
// nooit in clientcode) — die checkt zelf nogmaals dat de aanroeper een actieve
// trainer is.
async function nodigTrainerUit(naam, email) {
  try {
    const r = await fetch(SB_URL + '/functions/v1/invite-trainer', {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: 'Bearer ' + await huidigeAuthToken(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ naam, email }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { _error: true, message: j.error || ('Fout ' + r.status) };
    return { ok: true };
  } catch(e) { return { _error: true, message: e.message }; }
}
async function trekTrainerIn(userId) {
  return await sbWrite('trainer_profielen?user_id=eq.' + userId, 'PATCH', { status: 'ingetrokken' });
}

// Na een klik op een uitnodigings- of wachtwoord-reset-link stuurt Supabase
// door naar de Site URL met de sessie in het URL-fragment (#access_token=...
// &type=invite). Zonder dit werd dat genegeerd: Supabase had de gebruiker al
// "ingelogd", maar de app wist van niets en toonde gewoon het normale
// inlogscherm — precies het gat dat op 2026-09-04/05 (wachtwoord-reset) en
// 2026-09-06 (invite) tegen de lamp liep, ook nadat de Site URL al gefixt was.
function verwerkAuthHashIndienAanwezig() {
  if (!location.hash || location.hash.length < 2) return false;
  const params = new URLSearchParams(location.hash.slice(1));
  const type = params.get('type');
  const accessToken = params.get('access_token');
  if (!accessToken || (type !== 'invite' && type !== 'recovery')) return false;
  saveAuthSession({
    access_token: accessToken,
    refresh_token: params.get('refresh_token') || '',
    expires_in: parseInt(params.get('expires_in'), 10) || 3600,
  });
  // Fragment meteen weghalen — anders blijft het token in de adresbalk staan
  // (zichtbaar, en zou bij een herlaad opnieuw als "net binnengekomen" gelden).
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}
window.addEventListener('DOMContentLoaded', () => {
  applyLandscape();
});
window.addEventListener('resize', () => {
  applyLandscape();
});
window.addEventListener('orientationchange', () => { setTimeout(applyLandscape, 150); });
if (typeof screen !== 'undefined' && screen.orientation) {
  screen.orientation.addEventListener('change', () => { setTimeout(applyLandscape, 150); });
}

// Service worker registreren vanaf elke pagina (niet alleen Start), zodat de PWA ook goed werkt
// als iemand voor het eerst op een andere pagina binnenkomt (bv. via een bookmark of gedeelde link).
if ('serviceWorker' in navigator) {
  // Had deze pagina al een service worker? Dan betekent een wissel van controller dat er
  // een nieuwe versie is geactiveerd (sw.js doet skipWaiting + clients.claim). Bij de
  // allereerste installatie is er geen oude versie, dus dan geen melding.
  const hadAlServiceWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadAlServiceWorker) toonUpdateMelding();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/fcp16-2/sw.js')
      .then(reg => {
        // Een PWA blijft op een telefoon vaak dagen open staan; de browser kijkt dan
        // zelden naar een nieuwe sw.js. Daarom opnieuw kijken als de app weer in beeld komt.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(e => console.log('SW registratie mislukt:', e));
  });
}
