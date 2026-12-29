const assert = require('assert');
const { launch, st, sleep } = require('./drive.cjs');

const mobile = process.argv[2] === 'mobile';
const label = mobile ? 'mobile' : 'desktop';
const DEG = Math.PI / 180;

(async () => {
  const { browser, page, errs } = await launch(mobile);
  const log = (...a) => console.log(label, ...a);
  try {
    await page.evaluate(() => document.querySelector('[data-limp=left]').click());
    let s = await st(page);
    assert.equal(s.limping, true);
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(0, 3); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    const samples = await page.evaluate(async () => {
      const out = [];
      const start = performance.now();
      while (performance.now() - start < 16000) {
        const cur = window.__proto.state();
        if (cur.animType === 'step') {
          out.push({
            phase: cur.limpPhase,
            drag: cur.limpDrag,
            roll: cur.torsoRoll,
            dmgY: cur.feet[0].p[1],
            sparks: cur.sparks,
          });
        }
        if (!cur.busy && out.length > 8) break;
        await new Promise(r => setTimeout(r, 30));
      }
      return out;
    });
    assert(samples.length > 8, 'limp walk produced frames');
    const drag = samples.filter(x => x.drag);
    assert(drag.length > 3, 'drag phase observed');
    for (const f of drag) assert(Math.abs(f.dmgY - 0.27) < 0.04, 'damaged foot stays on the ground during drag ' + f.dmgY);
    const peak = Math.max(...samples.map(x => x.roll));
    assert(peak > 8 * DEG && peak < 12 * DEG, 'roll peaks near 10 deg toward the damaged left leg, got ' + peak);
    assert(Math.min(...samples.map(x => x.roll)) > -2 * DEG, 'left limp does not roll the other way');
    assert(Math.max(...samples.map(x => x.sparks)) > 0, 'knee sparks spawned');
    log('LIMP CYCLE ok', JSON.stringify({ frames: samples.length, peak: +peak.toFixed(3), drag: drag.length }));
    assert.deepEqual(errs, []);
    log('PASS', JSON.stringify(errs));
  } catch (e) {
    console.error('FAIL', label, e.stack, JSON.stringify(errs));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
