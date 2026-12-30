# Mechagame

3D izometrická tahová příběhová Mecha-strategie pro mobilní zařízení. Tato verze je webový prototyp v Three.js: pohyb mechů po hexové mapě, teplo, uklouznutí, pády a vypnutí při přehřátí. Chůze má houpání trupu, kulhání při poškozené noze a zatáčky po oblouku.

## Jak hru otevřít

Na GitHub Pages: [https://twyggy86.github.io/Mechagame/](https://twyggy86.github.io/Mechagame/)

Lokálně stačí statický server z kořene repozitáře (moduly se z `file://` nenačtou):

```bash
python3 -m http.server 8080
```

Pak otevři [http://127.0.0.1:8080/](http://127.0.0.1:8080/).

Three.js 0.188.0 je v repozitáři (`vendor/three/`), hra funguje i bez CDN. Není potřeba žádný build krok.

## Animační laboratoř

Laboratoř je na [https://twyggy86.github.io/Mechagame/anim-lab.html](https://twyggy86.github.io/Mechagame/anim-lab.html) a ve hře v Nastavení pod odkazem Animační laboratoř. Lokálně ji otevřeš na `http://127.0.0.1:8080/anim-lab.html`.

Vyber klip a mecha TomCat nebo TinyCat. Přehrávání, smyčka, krokování snímků a rychlost 0,1× až 2× jsou v panelu. Posuvníky mění stejný objekt `ANIM` v `js/data/anim-config.js`, který čte i hra. Klíče kulhání a chůze jdou posunout v čase. Grafy dole ukazují výšku pánve, náklon, předklon a výšku chodidel.

Režim Přechody přehraje klip A, tlačítkem Přepnout přejde na klip B a graf ukáže okamžik přechodu. Délka prolnutí je `ANIM.shared.transition.blendTime`, výjimky jsou v `pairs`. Každý přechod mezi klipy jde přes společnou vrstvu v `js/anim/mixer.js`.

Klip Uklouznutí má vlastní ovládání: vstupní stav (chůze, běh, couvání, úkrok, zatáčka, doskok, kulhání, stoj), skluzová noha L/P, rychlost, směr skluzu, výsledek uklouznutí nebo pád a terén. Parametry skluzu jsou v `ANIM.shared.slip` a v polích `slipTempo`, `slipDrop`, `slipShake`, `slipStagger` a `slipFlail` u TomCata a TinyCata.

**Kopírovat nastavení** dá JSON do schránky. Celý export má tvar `{ "version": 1, "anim": { "heavy": ..., "light": ..., "shared": ..., "keys": { "limp": [...], "walk": [...] } } }`. Klíče jsou v exportu jen jednou, v `keys`. Se zapnutou volbou Jen změněné hodnoty je tvar `{ "version": 1, "changed": { "shared.limpRollDeg": 12 } }`. **Vložit nastavení** načte takový JSON zpět. Ladění se ukládá do prohlížeče, **Obnovit výchozí** ho smaže. Hotové hodnoty pošli jako ten JSON.

## Testy

Headless testy jsou v `tests/`. Potřebují běžící statický server, viz [tests/README.md](tests/README.md).

## Struktura souborů

```
index.html                      stránka, HUD a import mapa pro Three.js
anim-lab.html                   animační laboratoř
.nojekyll                       GitHub Pages servíruje soubory beze změny
css/style.css                   vzhled HUD a rozložení pro mobil i desktop
js/main.js                      smyčka, start scény a testovací API na window
js/data/rules.js                laditelná čísla: BP, teplo, chlazení, rizika, přesnost, měřítko a rychlost mecha
js/data/mechs.js                parametry těžkého a lehkého mecha
js/data/maps/test.js            terén, výšky, testovací hexy a startovní pozice
js/core/hex.js                  hexová matematika a směry
js/core/world.js                mapa v paměti, výška povrchu, testovací hexy
js/core/state.js                stav partie
js/core/runtime.js              sdílený běhový stav scény a animací
js/rules/movement.js            ceny pohybu, hledání cesty, zámek režimu, natočení
js/rules/heat.js                teplo, chlazení, vypnutí
js/rules/falls.js               riziko, uklouznutí, pád, vstávání
js/models/parts.js              skládání dílů modelu
js/models/legs.js               dvoukostičková IK ptačí nohy
js/models/heavy.js              model těžkého mecha
js/models/light.js              model lehkého mecha
js/models/index.js              reexport modelů
js/data/anim-config.js          živé animační parametry ANIM, společné pro hru i laboratoř
js/anim/clips/                  jeden soubor na klip: idle, walk, run, back, strafe, turn-in-place, arc-turn, limp, slip, fall, shutdown, jump
js/anim/clips/registry.js       registr klipů, ze kterého čte hra i laboratoř
js/anim/slip/index.js           veřejné API uklouznutí: startSlip, updateSlip a klip pro registr
js/anim/slip/entry.js           čte vstupní stav a skládá SlipContext (hybnost, noha, terén)
js/anim/slip/phases.js          ztráta rovnováhy, zachycení, návrat a pokračování do pádu
js/anim/slip/poses.js           klíčové pózy ve skluzové soustavě
js/anim/slip/terrain.js         násobitel skluzu a částice podle terénu
js/anim/slip/fall.js            pád na terén a vstávání
js/anim/mixer.js                výběr klipu, vrstvení dechu, houpání, paží a efektů
js/anim/steps/planner.js        plán kroků po křivce trasy, včetně závěrečného dokroku
js/render/footprints.js         náhled stop, oblouk skoku a dopadové stopy
js/anim/feet.js                 pokládání chodidel a přešlapování
js/anim/twist.js                plynulé natočení trupu
js/anim/queue.js                jen řazení klipů v čase
js/anim/pose.js                 nanesení hotové pózy na model
js/anim/smoke.js                kouř při vypnutí a prach při pádu
js/render/scene.js              renderer, světla, kamera jako objekt scény
js/render/camera.js             izometrická kamera, posun, zoom, otočení kolem mecha, výběr hexu
js/render/map.js                vykreslení hexů a dekorací
js/render/mech.js               nasazení modelu a trysek
js/render/labels.js             popisky testovacích hexů
js/render/overlays.js           dosah, trasa, riziko a šipky natočení
js/ui/hud.js                    horní lišta, info panel a tlačítka
js/ui/actions.js                potvrzení trasy, nový tah, natočení
js/ui/input.js                  myš, dotyk, klávesnice a ovládací prvky
vendor/three/three.module.js    Three.js 0.188.0, modulární build
vendor/three/three.core.js      jádro Three.js, které modulární build načítá
vendor/three/addons/utils/BufferGeometryUtils.js   slučování geometrií modelů
vendor/three/LICENSE            licence Three.js (MIT)
tests/drive.cjs                 společné ovládání headless Chrome
tests/test-walkrun.cjs          test chůze, běhu, pádů a HUD
tests/test-shutdown-fix.cjs     test tepla, vypnutí a znovuzapnutí
tests/README.md                 jak testy spustit
```
