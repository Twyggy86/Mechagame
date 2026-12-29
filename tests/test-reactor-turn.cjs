const assert = require('assert');
const { launch, st, idle, click, sleep } = require('./drive.cjs');

const mobile = process.argv[2] === 'mobile';
const label = mobile ? 'mobile' : 'desktop';

(async () => {
  const { browser, page, errs } = await launch(mobile);
  const log = (...a) => console.log(label, ...a);
  const S = () => st(page);
  const reload = async () => { await page.reload(); await page.waitForFunction(() => window.__proto); await sleep(700); };
  try {
    let s = await S();
    assert(s.outlineCount > 0, 'reach outline present');
    assert(s.stripeCount >= 2, 'test hexes are striped');
    log('OUTLINE ok', JSON.stringify({ outline: s.outlineCount, stripes: s.stripeCount, reach: s.reachCount }));

    // manual shutdown cycle
    await page.evaluate(() => { window.__proto.S.heat = 70; });
    await click(page, '#shut');
    s = await S();
    assert.equal(s.shutdown, true);
    assert.equal(s.manualShut, true);
    assert.equal(s.shutNext, false);
    await page.evaluate(() => document.getElementById('restart').click());
    s = await S();
    assert.equal(s.manualShut, true, 'restart waits until the next turn');
    await sleep(400);
    s = await S();
    assert.equal(s.puffs, 0, 'manual shutdown has no smoke');
    assert(s.shutPose > 0.4, 'manual shutdown uses the crouch pose');
    await click(page, '#next');
    s = await S();
    assert.equal(s.heat, 25, 'manual cooling is 45, 70-45');
    assert.equal(s.manualShut, true);
    assert.equal(s.shutdown, true);
    await click(page, '#stayoff');
    await click(page, '#next');
    s = await S();
    assert.equal(s.heat, 0, 'staying off cools another 45');
    assert.equal(s.manualShut, true);
    await click(page, '#restart');
    s = await S();
    assert.equal(s.shutdown, false);
    assert.equal(s.manualShut, false);
    assert.equal(s.spent, 2, 'restart costs 2 BP');
    assert.equal(s.lockedMode, null, 'restart does not lock the mode');
    assert.equal(s.buttons.jump, true, 'jump disabled after restart');
    assert.equal(s.hud.acc, '−10 %');
    log('MANUAL shutdown ok', JSON.stringify({ heat: s.heat, spent: s.spent, acc: s.hud.acc }));

    // forced 100 % still wins
    await reload();
    await page.evaluate(() => { window.__proto.S.heat = 100; window.__proto.S.shutdown = true; window.__proto.S.shutNext = true; window.__proto.S.manualShut = true; });
    await click(page, '#next');
    s = await S();
    assert.equal(s.manualShut, false, 'forced shutdown clears manual');
    assert.equal(s.shutdown, true);
    assert.equal(s.heat, 80, 'forced cooling stays 20');
    log('FORCED wins ok', JSON.stringify({ heat: s.heat, shutdown: s.shutdown }));

    // backward retreat 2 hexes keeps facing for 2 BP
    await reload();
    await page.evaluate(() => {
      const P = window.__proto;
      P.S.pos = { q: 3, r: -3 };
      P.S.facing = 1; // JV; backward is SZ toward (3,-4) and (3,-5)
      P.S.holdFacing = true;
      P.S.mode = 'walk';
    });
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(3, -5); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    await idle(page);
    s = await S();
    assert.deepEqual(s.pos, { q: 3, r: -5 });
    assert.equal(s.facing, 1, 'backward keeps facing');
    assert.equal(s.spent, 2, 'two plain hexes cost 2 BP');
    log('BACKWARD 2 ok', JSON.stringify({ pos: s.pos, facing: s.facing, spent: s.spent }));

    // forward onto water costs 2, plus 180° costs 3, total 5, refused with 4 BP
    await reload();
    await page.evaluate(() => {
      const P = window.__proto;
      P.S.preview = P.H(0, 1);
      P.S.endFacing = (P.S.facing + 3) % 6;
      P.S.facingMode = true;
    });
    s = await page.evaluate(() => {
      document.getElementById('go').disabled = false;
      const before = window.__proto.state();
      document.getElementById('go').click();
      return { before, after: window.__proto.state() };
    });
    assert.deepEqual(s.after.pos, { q: 0, r: 2 }, '5 BP route refused');
    assert.equal(s.after.busy, false);
    log('REFUSE 5 ok');

    // path with a bend costs only terrain
    await reload();
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(-2, 3); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    await idle(page);
    s = await S();
    assert.deepEqual(s.pos, { q: -2, r: 3 });
    assert.equal(s.spent, 4, 'bend costs terrain only');
    assert.equal(s.hexesMoved, 2);
    log('BEND ok', JSON.stringify({ spent: s.spent, facing: s.facing }));

    assert.deepEqual(errs, []);
    log('PASS', JSON.stringify(errs));
  } catch (e) {
    console.error('FAIL', label, e.stack, JSON.stringify(errs));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
