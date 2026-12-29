const puppeteer = require('puppeteer-core');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromePath, pageUrl, sleep } = require('./drive.cjs');

const mobile = process.argv[2] === 'mobile';
const label = mobile ? 'mobile' : 'desktop';
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await puppeteer.launch({ executablePath: chromePath(), headless: 'new', args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const errs = [];
  try {
    const page = await browser.newPage();
    page.on('pageerror', e => errs.push('pageerror ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('error ' + m.text()); });
    if (mobile) await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    else await page.setViewport({ width: 1200, height: 800 });
    const url = pageUrl();
    const st = async () => page.evaluate(() => ({
      ...window.__proto.state(),
      log: window.__proto.S.log,
      facingMode: window.__proto.S.facingMode,
      warn: document.getElementById('heatwarn').textContent,
      info: document.getElementById('info').innerText,
      mp: document.getElementById('mp').textContent,
    }));
    const idle = async () => {
      for (let i = 0; i < 600; i++) { if (!(await st()).busy) return; await sleep(100); }
      throw new Error('animation timeout');
    };
    const btn = async sel => {
      const hidden = await page.evaluate(sel => {
        const el = document.querySelector(sel);
        if (!el) return true;
        if (el.closest('[hidden]')) return true;
        const r = el.getBoundingClientRect();
        return r.width < 2 || r.height < 2;
      }, sel);
      if (hidden && (sel.includes('data-mode') || sel === '#hold')) {
        if (mobile) await page.tap('#modeBtn'); else await page.click('#modeBtn');
        await sleep(80);
      }
      if (hidden && (sel.includes('data-kind') || sel.includes('data-limp'))) {
        if (mobile) await page.tap('#gearBtn'); else await page.click('#gearBtn');
        await sleep(80);
      }
      if (mobile) await page.tap(sel); else await page.click(sel);
      await sleep(120);
    };
    const load = async () => { await page.goto(url, { waitUntil: 'networkidle0' }); await page.reload(); await page.waitForFunction(() => window.__proto); await sleep(800); };
    const xy = async (q, r) => page.evaluate((q, r) => window.__proto.screenOf(q, r), q, r);
    const tapPoint = async p => {
      if (p.x < 0 || p.y < 0 || p.x >= page.viewport().width || p.y >= page.viewport().height) return false;
      if (mobile) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
      await sleep(100); return true;
    };
    const surface = async (q, r) => page.evaluate((q, r) => {
      const p = window.__proto.screenOf(q, r);
      const el = document.elementFromPoint(p.x, p.y);
      return { x: Math.round(p.x), y: Math.round(p.y), element: el ? (el.id || el.tagName) : null };
    }, q, r);
    async function bringIntoView(q, r) {
      for (let i = 0; i < 8; i++) {
        const v = page.viewport();
        const target = { x: v.width * 0.5, y: mobile ? v.height * 0.43 : v.height * 0.45 };
        const s = await surface(q, r);
        if (s.element === 'c' && s.x > 15 && s.x < v.width - 15 && s.y > 15 && s.y < v.height - 15) {
          return;
        }
        let start;
        const starts = [];
        for (const fy of [0.4, 0.35, 0.45, 0.5, 0.3]) for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) starts.push({x: v.width*fx, y:v.height*fy});
        for (const p of starts) {
          const ok = await page.evaluate(p => document.elementFromPoint(p.x,p.y)?.id === 'c', p);
          if (ok) { start = p; break; }
        }
        if (!start) throw new Error('no drag start');
        const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
        const end = {
          x: clamp(start.x + target.x - s.x, 10, v.width - 10),
          y: clamp(start.y + target.y - s.y, 120, mobile ? 540 : v.height - 180)
        };
        if (mobile) {
          const t = await page.touchscreen.touchStart(start.x, start.y);
          for (let j=1;j<=5;j++) await t.move(start.x+(end.x-start.x)*j/5, start.y+(end.y-start.y)*j/5);
          await t.end();
        } else {
          await page.mouse.move(start.x,start.y); await page.mouse.down();
          await page.mouse.move(end.x,end.y,{steps:5}); await page.mouse.up();
        }
        await sleep(200);
      }
      throw new Error('could not bring hex into view ' + q + ',' + r);
    }
    async function move(q, r, mode) {
      let s = await st();
      if (mode && s.mode !== mode) await btn('[data-mode=' + mode + ']');
      await bringIntoView(q, r);
      const base = await xy(q, r);
      const offsets = [[0,0],[0,12],[12,0],[-12,0],[0,-12],[0,22],[20,10],[-20,-10],[0,-22]];
      for (const [ox, oy] of offsets) {
        const p = {x: base.x+ox, y:base.y+oy};
        if (!(await page.evaluate(p => document.elementFromPoint(p.x,p.y)?.id === 'c', p))) continue;
        s = await st();
        if (s.preview && s.preview.q === q && s.preview.r === r) break;
        await tapPoint(p);
        await idle();
        s = await st();
        if (s.preview && s.preview.q === q && s.preview.r === r) break;
      }
      s = await st();
      assert.deepStrictEqual(s.preview, {q,r}, 'preview ' + q + ',' + r + ' ' + JSON.stringify(s));
      await btn('#go');
      await idle();
      s = await st();
      assert.deepStrictEqual(s.pos, {q,r}, 'arrived ' + q + ',' + r);
      return s;
    }

    await load();
    await btn('[data-mode=run]');
    const d = await surface(-3,5);
    if (mobile) {
      await tapPoint(d);
      const s = await st();
      console.log('DIAG', label, JSON.stringify({target:'-3,5', surface:d, preview:s.preview, info:s.info, terrain: await page.evaluate(() => window.__proto.H(-3,5))}));
    }

    // Walk around the slip/fall test hexes to the northern plain cluster, then start a fresh turn.
    // From (0,2) every cost-1 neighbour is a test hex, so the heat route cannot start there.
    async function stageAwayFromTestHexes() {
      await load();
      await page.evaluate(() => window.__proto.setRoll(99));
      const hops = [[0, 1], [0, 0], [1, -1], [2, -2], [3, -3]];
      for (const [q, r] of hops) {
        let s = await st();
        if (s.remaining <= 0) await btn('#next');
        s = await move(q, r, 'walk');
        assert.strictEqual(s.fallen, false, 'staging must not fall');
      }
      await btn('#next');
      const s = await st();
      assert.deepStrictEqual(s.pos, { q: 3, r: -3 });
      assert.strictEqual(s.heat, 0);
    }

    async function heatScenario(split) {
      await stageAwayFromTestHexes();
      await btn('[data-mode=run]');
      const route = await page.evaluate(() => {
        const P = window.__proto;
        const dirs = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];
        const start = P.S.pos;
        const blocked = (q, r) => (q === 1 && r === 2) || (q === 1 && r === 1);
        function dfs(path) {
          if (path.length === 7) return path;
          const a = path[path.length-1];
          for (const [dq,dr] of dirs) {
            const b = P.H(a.q+dq,a.r+dr);
            if (!b || blocked(b.q, b.r) || path.some(h => h.q===b.q && h.r===b.r)) continue;
            if (P.stepCost(P.H(a.q,a.r),b) !== 1) continue;
            const dest = P.reach().get(b.q+','+b.r);
            if (!dest || dest.cost !== path.length) continue;
            const res = dfs([...path,{q:b.q,r:b.r}]);
            if (res) return res;
          }
          return null;
        }
        return dfs([{q:start.q,r:start.r}]);
      });
      assert(route && route.length === 7, 'six-step unit-cost route away from test hexes');

      let s;
      let count=0;
      const routeUsed=[];
      if (!split) {
        const dest = route[route.length - 1];
        routeUsed.push(route.map(h => h.q + ',' + h.r).join(' '));
        s = await move(dest.q, dest.r, 'run'); count++;
      } else {
        const pair = await page.evaluate(() => {
          const P = window.__proto;
          return P.reachableList().filter(x => x.cost === 1).map(x => x.k.split(',').map(Number))
            .find(([q,r]) => !(q === 1 && r === 2) && !(q === 1 && r === 1) && P.stepCost(P.H(q,r), P.H(P.S.pos.q, P.S.pos.r)) === 1);
        });
        assert(pair,'adjacent plain hex');
        const origin = (await st()).pos;
        for (let i = 0; i < 6; i++) {
          const h = i % 2 === 0 ? { q: pair[0], r: pair[1] } : origin;
          const before = await st();
          s = await move(h.q, h.r, 'run'); count++;
          routeUsed.push(h.q + ',' + h.r);
          assert.strictEqual(s.spent - before.spent, 1);
          assert.strictEqual(s.heat - before.heat, 4);
        }
      }
      console.log('HEAT', label, split ? 'six single steps' : 'single run', JSON.stringify({ route: routeUsed.join(' '), moves: count, spent: s.spent, heat: s.heat }));
      assert.strictEqual(s.spent, 6); assert.strictEqual(s.heat, 24);
      return s;
    }
    const single = await heatScenario(false);
    const split = await heatScenario(true);
    assert.strictEqual(single.heat, split.heat);

    async function assertDown(stage) {
      const a = await st();
      assert.strictEqual(a.shutdown, true, stage);
      assert.strictEqual(a.reachCount, 0, stage);
      assert.strictEqual(a.arrowsVisible, false, stage);
      assert(a.shutPose > 0.95, stage + ' crouch ' + a.shutPose);
      assert(a.puffs > 0, stage + ' smoke');
      await btn('#camC'); await sleep(200);
      const neighbors = [[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
      let tapped = false;
      for (const [dq,dr] of neighbors) {
        const q = a.pos.q + dq, r = a.pos.r + dr;
        if (!(await page.evaluate((q,r) => !!window.__proto.H(q,r), q, r))) continue;
        const p = await surface(q, r);
        if (p.element === 'c') {
          await tapPoint(p); await sleep(150); await tapPoint(p);
          tapped = true; break;
        }
      }
      assert(tapped, 'could tap during shutdown');
      await page.evaluate(() => {
        const P = window.__proto;
        for (const mode of ['walk','run','jump']) {
          document.querySelector('[data-mode=' + mode + ']').dispatchEvent(new MouseEvent('click', { bubbles: true }));
          P.S.mode = mode;
          const n = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]].map(([q,r]) => P.H(P.S.pos.q+q, P.S.pos.r+r)).find(h => h && P.stepCost(P.H(P.S.pos.q, P.S.pos.r), h) < Infinity);
          P.S.preview = n;
          document.getElementById('go').dispatchEvent(new MouseEvent('click', { bubbles: true }));
          document.getElementById('wp').dispatchEvent(new MouseEvent('click', { bubbles: true }));
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        }
        P.S.preview = null;
        P.S.mode = 'jump';
        for (const id of ['facing','tl','tr','tc','cancel']) document.getElementById(id).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await sleep(150);
      const b = await st();
      assert.deepStrictEqual(b.pos, a.pos, stage);
      assert.strictEqual(b.spent, a.spent, stage);
      assert.strictEqual(b.heat, a.heat, stage);
      assert.strictEqual(b.facing, a.facing, stage);
      assert.strictEqual(b.twist, a.twist, stage);
      assert.strictEqual(b.facingMode, false, stage);
      assert.strictEqual(b.arrowsVisible, false, stage);
      assert.strictEqual(b.busy, false, stage);
      console.log('DOWN', label, stage, JSON.stringify({ kind: b.kind, turn: b.turn, heat: b.heat, shutdown: b.shutdown, shutNext: b.shutNext, pose: +b.shutPose.toFixed(2), puffs: b.puffs, mp: b.mp, warn: b.warn, info: b.info }));
    }

    await load();
    let s = await st();
    await page.evaluate(() => window.__proto.setRoll(99));
    // Jump between two plain hexes and stay off the slip/fall test tiles at (1,2) and (1,1).
    await move(2, 2, 'jump');
    for (let guard = 0; !(await st()).shutdown && guard < 30; guard++) {
      s = await st();
      const candidates = await page.evaluate(() => {
        const P = window.__proto;
        return P.reachableList().filter(x => {
          const [q,r] = x.k.split(',').map(Number);
          const h = P.H(q,r);
          return h.t === 'plain' && !(q === 1 && r === 2) && !(q === 1 && r === 1);
        }).sort((a,b) => b.cost - a.cost);
      });
      if (s.remaining <= 0 || !candidates.length) {
        await btn('#next'); s = await st(); continue;
      }
      const preferred = candidates.find(c => c.k === '0,2') || candidates.find(c => c.k === '2,2') || candidates[0];
      const [q,r] = preferred.k.split(',').map(Number);
      s = await move(q, r, 'jump');
      console.log('JUMP', label, JSON.stringify({ turn: s.turn, pos: s.pos, heat: s.heat, shutdown: s.shutdown }));
    }
    s = await st();
    assert.strictEqual(s.heat, 100); assert.strictEqual(s.shutdown, true);
    const overheatTurn = s.turn;
    await sleep(3200);
    await btn('[data-kind=light]'); await sleep(500);
    await btn('#gearBtn');
    await assertDown('immediate shutdown, light');
    await btn('#next'); await sleep(700);
    s = await st();
    assert.strictEqual(s.turn, overheatTurn + 1);
    assert.strictEqual(s.heat, 80);
    assert.strictEqual(s.shutdown, true);
    assert(/tento tah vynechá/.test(s.log));
    await assertDown('skipped turn, light');
    await btn('[data-kind=heavy]'); await sleep(500);
    await btn('#gearBtn');
    await assertDown('skipped turn, heavy');
    await btn('#camC'); await sleep(200);
    await page.screenshot({ path: path.join(OUT, 'shutdown-fix-' + label + '.png') });

    await btn('#next');
    s = await st();
    assert.strictEqual(s.turn, overheatTurn + 2);
    assert.strictEqual(s.heat, 60);
    assert.strictEqual(s.shutdown, false);
    assert(s.reachCount > 0);
    const samples = [];
    for (let i = 0; i < 8; i++) { samples.push(+(await st()).shutPose.toFixed(2)); await sleep(120); }
    await sleep(4500);
    s = await st();
    assert.strictEqual(s.shutPose, 0);
    assert.strictEqual(s.puffs, 0);
    console.log('RECOVER', label, JSON.stringify({ turn: s.turn, heat: s.heat, shutdown: s.shutdown, pose: s.shutPose, puffs: s.puffs, samples, log: s.log }));
    assert(samples.some(v => v > 0 && v < 1), 'smooth recovery');

    const next = await page.evaluate(() => window.__proto.reachableList().sort((a,b) => a.cost - b.cost)[0]);
    const [nq, nr] = next.k.split(',').map(Number);
    s = await move(nq, nr, 'walk');
    await btn('#tr');
    assert((await st()).twist > 0);
    console.log('MOVED AFTER RECOVERY', label, JSON.stringify((await st()).pos));

    await load();
    await btn('[data-mode=jump]');
    await page.evaluate(() => { window.__proto.S.heat = 90; });
    s = await move(0, 1, 'jump');
    assert.strictEqual(s.heat, 100); assert(s.shutdown);
    await btn('#next'); s = await st();
    assert.strictEqual(s.heat, 70); assert(s.shutdown);
    console.log('WATER', label, JSON.stringify({ heat: s.heat, shutdown: s.shutdown, log: s.log }));
    await page.evaluate(() => { window.__proto.S.heat = 130; });
    await btn('#next'); s = await st();
    assert.strictEqual(s.heat, 100); assert(s.shutdown);
    console.log('STILL 100', label, JSON.stringify({ heat: s.heat, shutdown: s.shutdown, log: s.log }));
    await btn('#next'); s = await st();
    assert.strictEqual(s.heat, 70); assert.strictEqual(s.shutdown, false);
    assert.deepStrictEqual(errs, []);
    console.log('PASS', label, 'ERRORS', JSON.stringify(errs));
  } catch (e) {
    console.error('FAIL', label, e.stack, 'ERRORS', JSON.stringify(errs));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
