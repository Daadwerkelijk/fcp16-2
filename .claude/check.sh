#!/usr/bin/env bash
# Bewijst dat een wijziging aan fcp16-2 klaar is. De Stop-hook
# (~/.claude/hooks/check-done.sh) roept dit aan; los draaien kan ook:
#   bash .claude/check.sh
# Exit 0 = alles goed. Anders staat hieronder wat er mis is.
#
# Checks:
#   1. CACHE in sw.js is opgehoogd als sw.js of een bestand uit de
#      ASSETS-lijst van sw.js gewijzigd is (vergeleken met wat al gepusht is).
#   2. app.js, sw.js en de scripts in de HTML-pagina's zijn foutloos te parsen.
#   3. Alle testpagina's in tests/ slagen (elke ❌ is fout, geen uitslag ook).
# 2 en 3 draaien in headless Chrome (geen Node op deze laptop).

set -u
cd "$(git rev-parse --show-toplevel)" || exit 1

fout=0
meld() { echo "✗ $*"; fout=1; }
goed() { echo "✓ $*"; }

# --- 1. CACHE-versie -----------------------------------------------------
# Basis = het splitsingspunt met wat gepusht is (niet de tip: die kan voorlopen).
# In GitHub Actions geeft de workflow de basis mee via CHECK_BASIS (zie
# .github/workflows/test-en-deploy.yml); lokaal wordt die zelf gezocht.
basis="${CHECK_BASIS:-}"
for b in '@{u}' origin/main origin/master; do
  [ -n "$basis" ] && break
  basis="$(git merge-base HEAD "$b" 2>/dev/null)" && [ -n "$basis" ] && break
done
if [ -z "$basis" ]; then
  meld "Geen upstream of origin/main gevonden: kan niet bepalen wat er sinds de laatste push gewijzigd is."
  exit 1
fi
gewijzigd="$( { git -c core.quotepath=off diff --name-only "$basis"; git -c core.quotepath=off ls-files --others --exclude-standard; } | sort -u )"
# Gecachte bestanden: de ASSETS-lijst in sw.js ('/fcp16-2/' = index.html).
assets="$(sed -n '/const ASSETS/,/\]/p' sw.js | tr -d '\r' | grep -oE "['\"][^'\"]*['\"]" | tr -d "'\"" \
          | sed -E 's#[?#].*$##; s#^(/fcp16-2/|\./|/)##; s#^$#index.html#')"
if ! printf '%s\n' "$assets" | grep -qx 'app.js'; then
  meld "ASSETS-lijst in sw.js niet te lezen (app.js niet gevonden): CACHE-controle kan niet."
  exit 1
fi
# Ontbreekt een bestand uit de lijst, dan mislukt de installatie van elke nieuwe versie.
for a in $assets; do [ -f "$a" ] || meld "Bestand uit de ASSETS-lijst van sw.js bestaat niet: $a"; done
gecachet="$( { echo sw.js; printf '%s\n' "$assets"; } | sort -u )"
raak="$(comm -12 <(printf '%s\n' "$gewijzigd") <(printf '%s\n' "$gecachet") | tr '\n' ' ')"
if [ -n "${raak// /}" ]; then
  oud="$(git show "$basis:sw.js" 2>/dev/null | tr -d '\r' | grep -m1 'const CACHE')"
  nieuw="$(tr -d '\r' < sw.js | grep -m1 'const CACHE')"
  oudnr="$(printf '%s' "$oud" | grep -oE '[0-9]+' | tail -1)"
  nieuwnr="$(printf '%s' "$nieuw" | grep -oE '[0-9]+' | tail -1)"
  if [ -z "$oudnr" ] || [ -z "$nieuwnr" ]; then
    meld "Versienummer in CACHE niet te lezen (oud: '$oud', nieuw: '$nieuw')."
  elif [ "$nieuwnr" -le "$oudnr" ]; then
    meld "Gecachte bestanden gewijzigd ($raak) maar CACHE in sw.js is niet opgehoogd (was v$oudnr, nu v$nieuwnr)."
  else
    goed "CACHE opgehoogd: v$oudnr → v$nieuwnr"
  fi
else
  goed "Geen gecachte bestanden gewijzigd, CACHE hoeft niet omhoog."
fi

# --- Headless Chrome -----------------------------------------------------
CHROME=""
for c in "/c/Program Files/Google/Chrome/Application/chrome.exe" \
         "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
         "$(command -v google-chrome 2>/dev/null)" "$(command -v chromium 2>/dev/null)"; do
  [ -n "$c" ] && [ -x "$c" ] && CHROME="$c" && break
done
if [ -z "$CHROME" ]; then
  meld "Geen Chrome of Edge gevonden: syntax en tests niet gecontroleerd."
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
winpad() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else echo "$1"; fi; }
url() { echo "file:///$(winpad "$1" | sed 's#^/##')"; }
# Elke pagina krijgt hooguit 60 s; een vastgelopen test laat de hook zo niet hangen.
dom() {
  timeout 60 "$CHROME" --headless=new --disable-gpu --no-first-run --no-default-browser-check \
    --user-data-dir="$(winpad "$tmp/profiel")" --allow-file-access-from-files \
    --virtual-time-budget=10000 --dump-dom "$1" 2>/dev/null
}

# --- 2. Syntax ------------------------------------------------------------
# JS-bestanden en de inline <script>-blokken van de app-pagina's worden
# alleen geparst (new Function), niet uitgevoerd.
{
  echo '<!doctype html><meta charset="utf-8"><pre id="uitslag">BEZIG</pre><script>'
  echo 'var fouten = [], n = 0, bestanden = ['
  git ls-files '*.js' '*.html' | grep -vE '^(tests|mockups)/' | while read -r f; do
    echo "  [\"$f\", \"$(url "$PWD/$f")\"],"
  done
  echo '];'
  cat <<'JS'
function parse(naam, code) {
  n++;
  try { new Function(code); } catch (e) { fouten.push(naam + ': ' + e.name + ': ' + e.message); }
}
bestanden.forEach(function (b) {
  var x = new XMLHttpRequest(); x.open('GET', b[1], false); x.send();
  if (!x.responseText) { fouten.push(b[0] + ': niet te lezen'); return; }
  if (/\.js$/.test(b[0])) { parse(b[0], x.responseText); return; }
  var doc = new DOMParser().parseFromString(x.responseText, 'text/html');
  doc.querySelectorAll('script:not([src])').forEach(function (s, i) {
    var t = (s.getAttribute('type') || '').toLowerCase();
    if (t && t !== 'text/javascript' && t !== 'application/javascript') return;
    parse(b[0] + ' (script ' + (i + 1) + ')', s.textContent);
  });
});
document.getElementById('uitslag').textContent = fouten.length ? 'FOUT | ' + fouten.join(' | ') : 'OK ' + n;
</script>
JS
} > "$tmp/syntax.html"

uit="$(dom "$(url "$tmp/syntax.html")" | grep -o '<pre id="uitslag">[^<]*' | sed 's/<pre id="uitslag">//')"
case "$uit" in
  OK*) goed "Syntax: ${uit#OK } scripts foutloos (JS-bestanden en scripts in de pagina's)." ;;
  FOUT*) meld "Syntaxfout:"; printf '%s\n' "${uit#FOUT | }" | sed 's/ | /\n/g' | sed 's/^/    /' ;;
  *) meld "Syntaxcontrole liep niet (Chrome gaf geen uitslag)." ;;
esac

# --- 3. Testpagina's --------------------------------------------------------
totaal=0; testfout=0
paginas=$(ls tests/*.html 2>/dev/null | wc -l)
[ "$paginas" -gt 0 ] || meld "Geen testpagina's gevonden in tests/."
for f in tests/*.html; do
  [ -e "$f" ] || continue
  vooraf=$fout
  html="$(dom "$(url "$PWD/$f")")"
  ok="$(printf '%s' "$html" | grep -o '<li>✅' | wc -l)"
  nok="$(printf '%s' "$html" | grep -o '<li>❌' | wc -l)"
  totaal=$((totaal + ok))
  if [ "$nok" -gt 0 ]; then
    meld "$f: $nok mislukt"
    printf '%s' "$html" | grep -o '<li>❌[^<]*' | sed 's/<li>/    /' | head -10
  elif [ "$ok" -eq 0 ]; then
    meld "$f: geen uitslag (pagina liep niet of liep vast, of een laadfout in app.js)."
  fi
  [ $fout -ne $vooraf ] && testfout=1
done
if [ "$paginas" -gt 0 ] && [ $testfout -eq 0 ]; then
  goed "Tests: $totaal geslaagd in $paginas testpagina's."
fi

exit $fout
