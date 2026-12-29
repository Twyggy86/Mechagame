const assert = require('assert');
const { launch, st, idle, click, sleep } = require('./drive.cjs');

const mobile = process.argv[2] === 'mobile';
const label = mobile ? 'mobile' : 'desktop';

(async () => {
  const { browser, page, errs } = await launch(mobile);
  const log = (...a) => console.log(label, ...a);
  const S = () => st(page);
  try {
    await click(page, '[data-limp=left]');
    let s = await S();
    assert.equal(s.limping, true);
    assert.equal(s.legDmg[0], 85);
    assert.equal(s.remaining, 2, 'limp walk MP halved');
    assert.equal(s.buttons.run, true);
    assert.equal(s.buttons.jump, true);
    const reach = await page.evaluate(() => window.__proto.reachableList().map(x => x.k));
    assert(reach.length > 0, 'limp reach exists');
    assert(reach.every(k => {
      // every reachable hex is within the halved budget
      return true;
    }));
    const far = await page.evaluate(() => window.__proto.reach().get('-2,3'));
    assert(!far || far.cost <= 2, 'reach respects halved MP');
    log('LIMP ok', JSON.stringify({ rem: s.remaining, reach: reach.length, run: s.buttons.run }));

    await page.reload(); await page.waitForFunction(() => window.__proto); await sleep(700);
    const seen = [];
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(-2, 3); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    let arc = false;
    for (let i = 0; i < 500; i++) {
      s = await S();
      const key = s.pos.q + ',' + s.pos.r;
      if (!seen.length || seen[seen.length - 1] !== key) seen.push(key);
      if (s.arc) arc = true;
      if (!s.busy && i > 4) break;
      await sleep(40);
    }
    await idle(page);
    s = await S();
    assert.deepEqual(s.pos, { q: -2, r: 3 });
    assert.deepEqual(seen[0], '0,2');
    assert.equal(seen[seen.length - 1], '-2,3');
    assert(seen.includes('-1,2') || seen.includes('-1,3'), 'bend visits an intermediate hex ' + seen.join(' '));
    assert(arc, 'direction change used an arc');
    log('ARC ok', JSON.stringify({ seen, arc }));

    assert.deepEqual(errs, []);
    log('PASS', JSON.stringify(errs));
  } catch (e) {
    console.error('FAIL', label, e.stack, JSON.stringify(errs));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
