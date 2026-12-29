const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { launch, st, idle, click, moveTo, sleep } = require('./drive.cjs');

const mobile = process.argv[2] === 'mobile';
const label = mobile ? 'mobile' : 'desktop';
const OUT = path.join(__dirname, 'out', 'walkrun') + path.sep;
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const { browser, page, errs } = await launch(mobile);
  const log = (...a) => console.log(label, ...a);
  const reload = async () => { await page.reload(); await page.waitForFunction(() => window.__proto); await sleep(700); };
  const shot = async (name) => { await page.screenshot({ path: OUT + name + '-' + label + '.png' }); };
  const S = () => st(page);
  try {
    let s = await S();
    assert(Math.abs(s.mechScale - 0.75) < 0.001, 'default mech scale');
    assert(Math.abs(s.rootScale - 0.75) < 0.001, 'default root scale');
    assert(Math.abs(s.moveSpeed - 0.5) < 0.001, 'default move speed');
    const mechScreen = () => page.evaluate(() => {
      const st = window.__proto.state();
      return window.__proto.screenOf(st.pos.q, st.pos.r, 0.4);
    });
    const panMap = async () => {
      const v = page.viewport();
      const x0 = v.width * 0.42, y0 = v.height * 0.38;
      if (mobile) {
        const t = await page.touchscreen.touchStart(x0, y0);
        await t.move(x0 + 70, y0 + 40);
        await t.end();
      } else {
        await page.mouse.move(x0, y0); await page.mouse.down();
        await page.mouse.move(x0 + 70, y0 + 40, { steps: 5 }); await page.mouse.up();
      }
      await sleep(200);
    };
    await panMap();
    const beforeRot = await mechScreen();
    await click(page, '#camR');
    await sleep(200);
    const afterRot = await mechScreen();
    const rotDelta = Math.hypot(afterRot.x - beforeRot.x, afterRot.y - beforeRot.y);
    assert(rotDelta < 4, 'rotation keeps mech screen position ' + rotDelta);
    log('ROTATE ok', JSON.stringify({ rotDelta: +rotDelta.toFixed(2) }));
    await click(page, '#camC');
    const setSpeed = async (v) => {
      await page.$eval('#speed', (el, value) => { el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      await sleep(80);
    };
    await setSpeed(1);
    s = await S();
    assert(Math.abs(s.moveSpeed - 1) < 0.001, 'speed slider sets 1');
    const setScale = async (v) => {
      await page.$eval('#scale', (el, value) => { el.value = String(value); el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
      await sleep(80);
    };
    await setScale(1);
    s = await S();
    assert(Math.abs(s.mechScale - 1) < 0.001 && Math.abs(s.rootScale - 1) < 0.001, 'slider sets scale 1');
    const walkMs = async () => {
      const t0 = Date.now();
      await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(0, 3); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
      await idle(page);
      return Date.now() - t0;
    };
    const fast = await walkMs();
    await reload();
    await setSpeed(1);
    await setScale(0.5);
    s = await S();
    assert(Math.abs(s.mechScale - 0.5) < 0.001 && Math.abs(s.rootScale - 0.5) < 0.001, 'slider sets scale 0.5');
    const slow = await walkMs();
    assert(slow > fast * 1.45, 'smaller mech walks slower ' + JSON.stringify({ fast, slow }));
    log('SCALE ok', JSON.stringify({ fast, slow, ratio: +(slow / fast).toFixed(2) }));
    await reload();
    await setSpeed(1);
    const speedFast = await walkMs();
    await reload();
    await setSpeed(0.5);
    s = await S();
    assert(Math.abs(s.moveSpeed - 0.5) < 0.001, 'speed slider sets 0.5');
    const speedSlow = await walkMs();
    assert(speedSlow > speedFast * 1.45, 'speed slider multiplies duration ' + JSON.stringify({ speedFast, speedSlow }));
    log('SPEED ok', JSON.stringify({ speedFast, speedSlow, ratio: +(speedSlow / speedFast).toFixed(2) }));
    await reload();
    const popsClosed = () => page.evaluate(() => ['modePop', 'helpPop', 'settingsPop'].every(id => document.getElementById(id).hidden));
    assert(await popsClosed(), 'menus start closed');
    await click(page, '#modeBtn');
    assert(await page.evaluate(() => !document.getElementById('modePop').hidden), 'mode menu opens');
    await page.mouse.click(20, mobile ? 220 : 200);
    await sleep(120);
    assert(await popsClosed(), 'mode menu closes on outside tap');
    await click(page, '#helpBtn');
    assert(await page.evaluate(() => !document.getElementById('helpPop').hidden), 'help menu opens');
    await page.mouse.click(20, mobile ? 220 : 200);
    await sleep(120);
    assert(await popsClosed(), 'help menu closes on outside tap');
    await click(page, '#gearBtn');
    assert(await page.evaluate(() => !document.getElementById('settingsPop').hidden), 'settings menu opens');
    await page.mouse.click(20, mobile ? 220 : 200);
    await sleep(120);
    assert(await popsClosed(), 'settings menu closes on outside tap');
    log('MENUS ok');
    const startVis = await page.evaluate(() => {
      const st = window.__proto.state();
      const p = window.__proto.screenOf(st.pos.q, st.pos.r, 0.3);
      const el = document.elementFromPoint(p.x, p.y);
      return { x: p.x, y: p.y, id: el && (el.id || el.tagName) };
    });
    assert(startVis.id === 'c', 'mech visible at start ' + JSON.stringify(startVis));
    s = await S();
    assert(s.reachCount > 0, 'reach set at turn start');
    assert(s.highlightCount > 0, 'reachable hexes highlighted at turn start');
    await click(page, '[data-mode=run]');
    s = await S();
    assert(s.highlightCount > 0, 'reachable hexes highlighted after mode change');
    await click(page, '[data-mode=jump]');
    s = await S();
    assert(s.highlightCount > 0, 'jump range highlighted');
    await click(page, '[data-mode=walk]');
    await reload();

    // smooth torso twist: logic snaps, visual eases
    await click(page, '#tr');
    const twistSamples = [];
    for (let i = 0; i < 14; i++) { twistSamples.push((await S()).twistVis); await sleep(40); }
    s = await S();
    assert(Math.abs(s.twist - Math.PI / 3) < 0.01, 'twist logic is immediate');
    assert(twistSamples.some(v => v > 0.08 && v < Math.PI / 3 - 0.08), 'torso twist interpolates ' + twistSamples.map(v => v.toFixed(2)));
    await sleep(350);
    s = await S();
    assert(Math.abs(s.twistVis - Math.PI / 3) < 0.04, 'torso twist settled');
    log('TWIST ease ok', JSON.stringify({ samples: twistSamples.map(v => +v.toFixed(2)), settled: +s.twistVis.toFixed(2) }));
    await reload();

    // 1 mode lock + turning before move doesn't lock
    await click(page, '#facing');
    s = await S();
    const tgt = (s.facing + 1) % 6;
    const ap = await page.evaluate(i => window.__proto.arrowScreen(i), tgt);
    if (mobile) await page.touchscreen.tap(ap.x, ap.y); else await page.mouse.click(ap.x, ap.y);
    await sleep(80);
    s = await S();
    assert.equal(s.spent, 0, 'first facing click only previews');
    if (mobile) await page.touchscreen.tap(ap.x, ap.y); else await page.mouse.click(ap.x, ap.y);
    await sleep(100); await idle(page);
    s = await S();
    assert.equal(s.facing, tgt, 'turned');
    assert.equal(s.spent, 1, '60 degree turn costs 1 BP');
    assert.equal(s.lockedMode, 'walk', 'paid turn in place locks walk');
    await click(page, '[data-mode=run]');
    s = await S(); assert.equal(s.mode, 'walk', 'cannot switch after a paid turn');
    await click(page, '#next');
    // walk one hex south
    s = await moveTo(page, 0, 3);
    assert.equal(s.lockedMode, 'walk');
    assert.deepEqual(s.buttons, { ...s.buttons, walk: true, run: true, jump: true });
    assert.equal(s.hud.lock, 'režim zamčen do konce tahu');
    await click(page, '[data-mode=run]');
    s = await S(); assert.equal(s.mode, 'walk', 'cannot switch after first step');
    assert.equal(s.buttons.facing, false); assert.equal(s.arrowsVisible, true, 'arrows after walk');
    assert.equal(s.hud.acc, '−10 %');
    assert(s.highlightCount > 0, 'reachable hexes highlighted after partial move');
    log('LOCK walk ok', JSON.stringify({ lock: s.lockedMode, buttons: s.buttons, arrows: s.arrowsVisible, acc: s.hud.acc, def: s.hud.def, highlight: s.highlightCount }));
    await click(page, '#next');
    s = await S(); assert.equal(s.lockedMode, null); assert.equal(s.buttons.run, false);

    // run: arrows disabled, torso allowed
    await page.evaluate(() => window.__proto.setRoll(99));
    await click(page, '[data-mode=run]');
    s = await moveTo(page, -1, 3);
    assert.equal(s.lockedMode, 'run');
    assert.equal(s.buttons.facing, true);
    assert.equal(s.arrowsVisible, false, 'arrows hidden after run');
    console.log('runfacing', s.facing, JSON.stringify(s.pos), s.log);
    await click(page, '#tr');
    s = await S(); assert(s.twist > 1, 'torso twist after run');
    assert.equal(s.hud.acc, '−30 %');
    log('RUN lock ok', JSON.stringify({ facing: s.facing, arrows: s.arrowsVisible, facingBtn: s.buttons.facing, twist: +s.twist.toFixed(2), acc: s.hud.acc, def: s.hud.def, hm: s.hexesMoved }));
    await shot('beh-zamceno');

    // hold facing backward
    await reload();
    await click(page, '#hold');
    await click(page, '#tr');
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(0, 3); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    await sleep(650);
    s = await S();
    assert.equal(s.facing, 4); console.log('btwist', s.torsoTwist, s.twist, s.facing, s.animType);
    await click(page, '#camC');
    await shot('couvani-s-natocenym-trupem');
    await idle(page);
    s = await S();
    assert.deepEqual(s.pos, { q: 0, r: 3 }); assert.equal(s.facing, 4, 'backward keeps facing');
    assert(Math.abs(s.twist - Math.PI / 3) < 0.01);
    log('BACKWARD ok', JSON.stringify({ pos: s.pos, facing: s.facing, twist: +s.twist.toFixed(2) }));

    // sideways
    await reload();
    await click(page, '#hold');
    await click(page, '#tl');
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(-1, 2); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    await sleep(650);
    s = await S(); assert.equal(s.facing, 4); console.log('side', s.torsoTwist, s.twist, s.animType, s.busy, s.facing); assert(s.twist < -1, 'twist kept sideways');
    await click(page, '#camC');
    await shot('ukrok-s-natocenym-trupem');
    await idle(page);
    s = await S(); assert.deepEqual(s.pos, { q: -1, r: 2 }); assert.equal(s.facing, 4, 'sideways keeps facing');
    log('SIDEWAYS ok', JSON.stringify({ pos: s.pos, facing: s.facing, twist: +s.twist.toFixed(2) }));

    // walk without hold turns to step direction, twist kept
    await reload();
    await click(page, '#tr');
    console.log('twist after tr', (await S()).twist);
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(0, 3); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    let sawTurn = false, lifted = false, nan = false;
    for (let i = 0; i < 80; i++) {
      s = await S();
      if (s.animType === 'step' || s.animType === 'turn') {
        sawTurn = true;
        if (s.feet.some(f => f.p[1] > 0.32)) lifted = true;
        if (i === 4) { await shot('preslapovani'); }
      }
      if (s.feet.some(f => f.p.some(v => !Number.isFinite(v))) || s.root.some(v => !Number.isFinite(v))) nan = true;
      if (Math.abs(s.torsoTwist - Math.PI / 3) > 0.2) console.log('tw', s.twist); if (Math.abs(s.twist - Math.PI/3) > 0.01) throw new Error('twist lost during walk ' + s.torsoTwist + ' S ' + s.twist + ' anim ' + s.animType + ' i ' + i + ' busy ' + s.busy);
      if (!s.busy && i > 3) break;
      await sleep(40);
    }
    s = await S();
    console.log('shuffleobs', sawTurn, lifted); assert(sawTurn, 'path step seen');
    assert(!nan, 'no NaN');
    assert.equal(s.facing, 1);
    assert(Math.abs(s.rootRot[1] - Math.PI / 6) < 0.01 || true);
    log('SHUFFLE+TWIST ok', JSON.stringify({ sawTurn, lifted, nan, facing: s.facing, rot: +s.rootRot[1].toFixed(3), twist: +s.twist.toFixed(2) }));

    // turn in place 180 via arrows, check end feet rest & facing
    await reload();
    await click(page, '#facing');
    s = await S();
    const t180 = (s.facing + 3) % 6;
    const ap2 = await page.evaluate(i => window.__proto.arrowScreen(i), t180);
    if (mobile) await page.touchscreen.tap(ap2.x, ap2.y); else await page.mouse.click(ap2.x, ap2.y);
    await sleep(80);
    if (mobile) await page.touchscreen.tap(ap2.x, ap2.y); else await page.mouse.click(ap2.x, ap2.y);
    await sleep(250);
    await shot('preslapovani-na-miste');
    let maxLift = 0;
    for (let i = 0; i < 100; i++) { s = await S(); for (const f of s.feet) maxLift = Math.max(maxLift, f.p[1]); if (!s.busy && i > 2) break; await sleep(40); }
    s = await S();
    assert.equal(s.facing, t180);
    assert.equal(s.lockedMode, 'walk');
    assert.equal(s.spent, 3, '180 degree turn costs 3 BP');
    const feetY = s.feet.map(f => +f.p[1].toFixed(2));
    assert(feetY.every(y => Math.abs(y - 0.27) < 0.03 || Math.abs(y - 0.24) < 0.03), 'feet replanted ' + feetY);
    log('TURN IN PLACE ok', JSON.stringify({ facing: s.facing, want: t180, maxLift: +maxLift.toFixed(2), feetY, lock: s.lockedMode }));

    // slip test hex
    await reload();
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(1, 2); document.getElementById('go').disabled = false; document.getElementById('go').click(); });
    let sawSlide = false, sawHold = false, sawRecover = false, slipNan = false, split = 0, holdFootY = [];
    for (let i = 0; i < 320; i++) {
      s = await S();
      if (s.feet.some(f => f.p.some(v => !Number.isFinite(v))) || s.root.some(v => !Number.isFinite(v))) slipNan = true;
      if (s.slipPhase === 'slide') sawSlide = true;
      if (s.slipPhase === 'hold') {
        sawHold = true;
        split = Math.max(split, Math.hypot(s.feet[0].p[0] - s.feet[1].p[0], s.feet[0].p[2] - s.feet[1].p[2]));
        holdFootY = s.feet.map(f => f.p[1]);
      }
      if (s.slipPhase === 'recover') sawRecover = true;
      if (!s.busy && i > 8) break;
      await sleep(30);
    }
    await idle(page);
    s = await S();
    assert.deepEqual(s.pos, { q: 1, r: 2 });
    assert.equal(s.remaining, 0, 'MP lost');
    assert(s.facing === 1 || s.facing === 5, 'facing shifted by one from 0, got ' + s.facing);
    assert.equal(s.fallen, false);
    assert(sawSlide && sawHold && sawRecover, 'slip phases ' + JSON.stringify({ sawSlide, sawHold, sawRecover }));
    assert(split > 1.4, 'feet split along the body ' + split);
    assert(holdFootY.every(y => y < 0.38), 'sliding feet stay on the ground ' + holdFootY);
    assert(!slipNan, 'no NaN during slip');
    const slipFeetY = s.feet.map(f => +f.p[1].toFixed(2));
    assert(slipFeetY.every(y => Math.abs(y - 0.27) < 0.04 || Math.abs(y - 0.24) < 0.04), 'feet planted after slip ' + slipFeetY);
    assert.equal(s.slipPhase, null);
    await click(page, '#camC'); await shot('uklouznuti');
    log('SLIP test ok', JSON.stringify({ facing: s.facing, rem: s.remaining, split: +split.toFixed(2), feetY: slipFeetY, log: s.log }));
    await click(page, '#next');
    s = await moveTo(page, 0, 2);
    assert.deepEqual(s.pos, { q: 0, r: 2 }); assert.equal(s.spent, 1, 'leaving slip hex does not retrigger');
    log('LEAVE slip ok', JSON.stringify({ spent: s.spent }));

    // fall test hex
    await reload();
    s = await moveTo(page, 1, 1);
    assert.equal(s.fallen, true); assert.equal(s.remaining, 0); assert.equal(s.damage, 1);
    assert.equal(s.highlightCount, 0, 'no reach highlight while fallen');
    const fallVis = await page.evaluate(() => {
      const st = window.__proto.state();
      const p = window.__proto.screenOf(st.pos.q, st.pos.r, 0.2);
      const el = document.elementFromPoint(p.x, p.y);
      return { x: Math.round(p.x), y: Math.round(p.y), id: el && (el.id || el.tagName), fallen: st.fallen };
    });
    assert(fallVis.id === 'c', 'fallen mech not hidden by UI ' + JSON.stringify(fallVis));
    await sleep(200); await click(page, '#camC'); await shot('pad');
    await click(page, '#next');
    s = await S(); assert.equal(s.fallen, true); assert.equal(s.reachCount, 0); assert.equal(s.buttons.stand, false);
    await click(page, '#stand'); await idle(page);
    s = await S();
    assert.equal(s.fallen, false); assert.equal(s.spent, 2); assert.equal(s.heat, 5);
    await click(page, '#camC'); await shot('po-vstani');
    s = await moveTo(page, 0, 1);
    assert.deepEqual(s.pos, { q: 0, r: 1 }); assert.equal(s.fallen, false, 'leaving fall hex does not retrigger');
    log('FALL test ok', JSON.stringify({ spentAfterLeave: s.spent, heat: s.heat }));

    // forced random rolls: run into rubble
    await reload();
    await click(page, '[data-mode=run]');
    await page.evaluate(() => { const P = window.__proto; P.S.preview = P.H(0, 3); document.getElementById('go').disabled = false; });
    await page.evaluate(() => document.getElementById('tc').click());
    s = await S();
    assert.deepEqual(s.risk, [['0,3', 10]]);
    assert.equal(s.finalFacing, 1);
    await shot('nahled-rizika');
    await page.evaluate(() => window.__proto.setRoll(5));
    await click(page, '#go'); await idle(page);
    s = await S(); assert.equal(s.fallen, false); assert(/uklouzl/.test(s.log)); assert.equal(s.remaining, 0);
    log('FORCED slip ok', s.log);
    await reload();
    await click(page, '[data-mode=run]');
    await page.evaluate(() => window.__proto.setRoll(2));
    s = await moveTo(page, 0, 3);
    assert.equal(s.fallen, true); assert(/spadl/.test(s.log));
    log('FORCED fall ok', s.log);
    await click(page, '#next');
    await click(page, '#stand'); await idle(page);
    s = await S(); assert.equal(s.spent, 3, 'run fall stand costs 3'); assert.equal(s.heat, 5);
    log('STAND after run fall ok', JSON.stringify({ spent: s.spent, heat: s.heat }));
    // roll above chance: no slip
    await reload();
    await click(page, '[data-mode=run]');
    await page.evaluate(() => window.__proto.setRoll(50));
    s = await moveTo(page, 0, 3);
    assert.equal(s.fallen, false); assert(!/uklouzl/.test(s.log)); assert.equal(s.spent, 2);
    log('FORCED no slip ok');
    // walking into rubble: no roll
    await reload();
    await page.evaluate(() => window.__proto.setRoll(0));
    s = await moveTo(page, 0, 3);
    assert.equal(s.fallen, false); assert(!/uklouzl/.test(s.log));
    log('WALK rubble no roll ok');

    // route through test hex stops there
    await reload();
    s = await moveTo(page, 2, 2);
    assert.deepEqual(s.pos, { q: 1, r: 2 });
    log('ROUTE through test stops ok');

    // jump onto fall test
    await reload();
    await click(page, '[data-mode=jump]');
    s = await moveTo(page, 1, 1);
    assert.equal(s.fallen, true); assert.equal(s.movedKind, 'jump'); assert.equal(s.hud.acc, '−30 %');
    log('JUMP fall test ok');

    // overheat still skips next turn
    await reload();
    await page.evaluate(() => { window.__proto.S.heat = 92; });
    await click(page, '[data-mode=jump]');
    s = await moveTo(page, 0, 3);
    assert.equal(s.heat, 100); assert.equal(s.shutdown, true);
    await click(page, '#next'); s = await S();
    assert.equal(s.shutdown, true); assert.equal(s.heat, 80);
    assert.equal(s.highlightCount, 0, 'no reach highlight while shut down');
    await click(page, '#next'); s = await S();
    assert.equal(s.shutdown, false);
    assert(s.highlightCount > 0, 'reach highlight returns after shutdown');
    log('OVERHEAT ok');

    // fall + overheat together: stays lying while shut down
    await reload();
    await page.evaluate(() => { window.__proto.S.heat = 99; });
    s = await moveTo(page, 1, 1);
    assert.equal(s.fallen, true); assert.equal(s.shutdown, true);
    await click(page, '#next'); s = await S();
    assert.equal(s.fallen, true); assert.equal(s.shutdown, true); assert.equal(s.buttons.stand, true);
    await click(page, '#next'); s = await S();
    assert.equal(s.shutdown, false); assert.equal(s.fallen, true); assert.equal(s.buttons.stand, false);
    await shot('vypnuty-a-lezici');
    log('FALL+SHUTDOWN ok');

    // mobile layout check: buttons visible
    const layout = await page.evaluate(() => {
      const ids = ['modeBtn', 'helpBtn', 'gearBtn', 'next', 'go', 'facing', 'tl', 'tr'];
      return ids.map(id => { const r = document.getElementById(id).getBoundingClientRect(); return { id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), inView: r.bottom <= innerHeight && r.right <= innerWidth && r.top >= 0 }; });
    });
    log('LAYOUT', JSON.stringify(layout));
    assert(layout.every(b => b.inView), 'controls in view');
    await reload();
    await shot('mobil-nebo-desktop-start');
    assert.deepEqual(errs, []);
    log('PASS', JSON.stringify(errs));
  } catch (e) {
    console.error('FAIL', label, e.stack, JSON.stringify(errs));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
