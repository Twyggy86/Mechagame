const assert = require('assert');
const { launch, st, click, sleep } = require('./drive.cjs');

const mobile = process.argv[2] === 'mobile';
const label = mobile ? 'mobile' : 'desktop';

(async () => {
  const { browser, page, errs } = await launch(mobile);
  const log = (...a) => console.log(label, ...a);
  const S = () => st(page);
  try {
    await click(page, '#facing');
    let s = await S();
    const tgt = (s.facing + 1) % 6;
    const ap = await page.evaluate(i => window.__proto.arrowScreen(i), tgt);
    if (mobile) await page.touchscreen.tap(ap.x, ap.y); else await page.mouse.click(ap.x, ap.y);
    await sleep(100);
    s = await S();
    assert.equal(s.spent, 0, 'preview does not spend BP');
    assert.equal(s.facing, (tgt + 5) % 6, 'preview does not turn yet');
    if (mobile) await page.touchscreen.tap(ap.x, ap.y); else await page.mouse.click(ap.x, ap.y);
    await sleep(100);
    for (let i = 0; i < 80; i++) { if (!(await S()).busy) break; await sleep(80); }
    s = await S();
    assert.equal(s.facing, tgt);
    assert.equal(s.spent, 1, 'BP spent only on confirm');
    log('TWO CLICK ok', JSON.stringify({ spent: s.spent, facing: s.facing }));

    await page.reload(); await page.waitForFunction(() => window.__proto); await sleep(600);
    await click(page, '#shut');
    await click(page, '#next');
    s = await S();
    assert.equal(s.lockedMode, null, 'lock reset on new turn while shut');
    await click(page, '#restart');
    s = await S();
    assert.equal(s.lockedMode, null);
    assert.equal(s.spent, 2);
    assert.equal(s.buttons.jump, true);
    await click(page, '[data-mode=run]');
    s = await S();
    assert.equal(s.mode, 'run', 'run allowed after restart');
    log('RESTART ok', JSON.stringify({ mode: s.mode, spent: s.spent, lock: s.lockedMode }));

    assert.deepEqual(errs, []);
    log('PASS', JSON.stringify(errs));
  } catch (e) {
    console.error('FAIL', label, e.stack, JSON.stringify(errs));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
