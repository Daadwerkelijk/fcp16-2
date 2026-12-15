# Geschiedenis

Waarom iets zo gegroeid is. Niet nodig voor dagelijks werk.

## Verwijderde klassieke interface (2026-09-18)

De klassieke interface is definitief verwijderd: `index-classic.html`,
`opstelling.html`, `selectie.html`, `trainen.html`, `wedstrijden.html`,
`team.html`, `oefeningen.html`, `instellingen.html`, `schema.html`,
`formatie-editor.html`, `handleiding.html` en `style.css`. Ook de
bijbehorende klassiek-only functies in `app.js` (`ROL_STIJL`,
`getRolBadges`, `fieldRoleClass`, `sortedPlayers`,
`vindHuidigeToewijzing`, `splitSpelersVoorPositie`) zijn verwijderd, na
controle dat er geen enkele aanroep meer naar over was.

Er is geen actief rollback-plan meer naar deze oude schil. Voor
historische referentie staat de branch `backup-voor-v2-2026-09-06` nog
op GitHub (kosteloos om te bewaren) met de laatste stand van vóór de
omwisseling naar Interface V2; deze wordt niet actief onderhouden.
