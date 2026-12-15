---
name: design-check
description: Gebruik dit bij elke visuele/UI-wijziging of nieuw scherm — 
  nieuwe componenten, kleuren, lay-outs, of aanpassingen aan bestaande 
  schermen.
---

Bij elke visuele wijziging:

1. Kleuren — nooit hardgecodeerde hex-waarden. Altijd de variabelen uit
   ui-v2.css gebruiken (var(--ink), var(--surface), var(--line), etc.).
   --accent betekent uitsluitend actie; uitslagen en betekenis gebruiken
   --win, --neutral en --loss. Controleer dat het resultaat in beide
   thema's (licht en donker; "systeem" kiest een van de twee) goed leesbaar
   is en dat elementen met een andere betekenis niet samenvallen.
2. Hergebruik bestaande componenten uit ui-v2.css (bijv. .sheet voor
   pop-ups, .btn voor acties, .chip en .seg-opt voor keuzes, .tag voor
   labels) in plaats van een nieuw, eigen patroon te verzinnen.
3. Unieke class-namen — check dat een nieuwe CSS-klasse niet toevallig 
   dezelfde naam heeft als een bestaande klasse elders in de app met een 
   andere betekenis (dit heeft al eerder een bug veroorzaakt).
4. Responsief op alle apparaten — test portrait én landscape, en 
   minstens telefoon, tablet en desktop (grenzen: responsive-layer.css). Met name volledige zichtbaarheid 
   van het veld/opstelling zonder scrollen is een bekend aandachtspunt.
5. Test met een echte browsertest en screenshots vóór het als "klaar" 
   wordt gemeld.
