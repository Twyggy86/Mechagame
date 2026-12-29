# Testy

Headless Chrome testy prototypu. Moduly se nenačtou z `file://`, proto nejdřív spusť lokální statický server z kořene repozitáře.

```bash
python3 -m http.server 8080
```

V druhém terminálu:

```bash
cd tests
npm install
node test-walkrun.cjs
node test-walkrun.cjs mobile
node test-shutdown-fix.cjs
node test-shutdown-fix.cjs mobile
node test-reactor-turn.cjs
node test-reactor-turn.cjs mobile
node test-anim-polish.cjs
node test-anim-polish.cjs mobile
node test-fix-batch.cjs
node test-fix-batch.cjs mobile
node test-limp.cjs
node test-limp.cjs mobile
```

Výchozí URL je `http://127.0.0.1:8080/`. Jinou adresu nastavíš přes `MECH_URL`. Testy hledají Chrome nebo Chromium v obvyklých cestách (`/usr/bin/google-chrome`, `/usr/local/bin/google-chrome`, …).

`test-shutdown-fix.cjs` před kontrolou tepla při běhu přejde na severní planinu: ze startu (0, 2) vede jediný krok s cenou 1 na testovací hex uklouznutí (1, 2).
