const puppeteer = require('puppeteer-core');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function chromePath() {
  const fs = require('fs');
  for (const p of ['/usr/bin/google-chrome', '/usr/local/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chrome/Chromium not found');
}

function pageUrl() {
  return process.env.MECH_URL || 'http://127.0.0.1:8080/';
}

async function launch(mobile) {
  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: 'new',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('error ' + m.text()); });
  if (mobile) await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  else await page.setViewport({ width: 1200, height: 800 });
  await page.goto(pageUrl(), { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => window.__proto);
  await sleep(700);
  return { browser, page, errs };
}

async function st(page) {
  return page.evaluate(() => ({
    ...window.__proto.state(),
    log: window.__proto.S.log,
  }));
}

async function idle(page) {
  for (let i = 0; i < 600; i++) {
    if (!(await st(page)).busy) return;
    await sleep(100);
  }
  throw new Error('animation timeout');
}

async function clickRaw(page, sel) {
  const mobile = page.viewport().isMobile;
  if (mobile) await page.tap(sel); else await page.click(sel);
  await sleep(120);
}

async function reveal(page, sel) {
  const hidden = await page.evaluate(sel => {
    const el = document.querySelector(sel);
    if (!el) return true;
    if (el.closest('[hidden]')) return true;
    const r = el.getBoundingClientRect();
    return r.width < 2 || r.height < 2;
  }, sel);
  if (!hidden) return;
  if (sel.includes('data-mode') || sel === '#hold') await clickRaw(page, '#modeBtn');
  else if (sel === '#scale' || sel === '#speed' || sel.includes('data-kind') || sel.includes('data-limp')) await clickRaw(page, '#gearBtn');
}

async function click(page, sel) {
  await reveal(page, sel);
  await clickRaw(page, sel);
}

async function surface(page, q, r) {
  return page.evaluate((q, r) => {
    const p = window.__proto.screenOf(q, r);
    const el = document.elementFromPoint(p.x, p.y);
    return { x: Math.round(p.x), y: Math.round(p.y), element: el ? (el.id || el.tagName) : null };
  }, q, r);
}

async function tapPoint(page, p) {
  const v = page.viewport();
  if (p.x < 0 || p.y < 0 || p.x >= v.width || p.y >= v.height) return false;
  if (v.isMobile) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  await sleep(100);
  return true;
}

async function bringIntoView(page, q, r) {
  const mobile = page.viewport().isMobile;
  for (let i = 0; i < 8; i++) {
    const v = page.viewport();
    const target = { x: v.width * 0.5, y: mobile ? v.height * 0.43 : v.height * 0.45 };
    const s = await surface(page, q, r);
    if (s.element === 'c' && s.x > 15 && s.x < v.width - 15 && s.y > 15 && s.y < v.height - 15) return;
    let start;
    const starts = [];
    for (const fy of [0.4, 0.35, 0.45, 0.5, 0.3]) for (const fx of [0.5, 0.35, 0.65, 0.2, 0.8]) starts.push({ x: v.width * fx, y: v.height * fy });
    for (const p of starts) {
      const ok = await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.id === 'c', p);
      if (ok) { start = p; break; }
    }
    if (!start) throw new Error('no drag start');
    const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
    const end = {
      x: clamp(start.x + target.x - s.x, 10, v.width - 10),
      y: clamp(start.y + target.y - s.y, 120, mobile ? 540 : v.height - 180),
    };
    if (mobile) {
      const t = await page.touchscreen.touchStart(start.x, start.y);
      for (let j = 1; j <= 5; j++) await t.move(start.x + (end.x - start.x) * j / 5, start.y + (end.y - start.y) * j / 5);
      await t.end();
    } else {
      await page.mouse.move(start.x, start.y); await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 5 }); await page.mouse.up();
    }
    await sleep(200);
  }
  throw new Error('could not bring hex into view ' + q + ',' + r);
}

async function moveTo(page, q, r) {
  await bringIntoView(page, q, r);
  const base = await page.evaluate((q, r) => window.__proto.screenOf(q, r), q, r);
  const offsets = [[0, 0], [0, 12], [12, 0], [-12, 0], [0, -12], [0, 22], [20, 10], [-20, -10], [0, -22]];
  for (const [ox, oy] of offsets) {
    const p = { x: base.x + ox, y: base.y + oy };
    if (!(await page.evaluate(p => document.elementFromPoint(p.x, p.y)?.id === 'c', p))) continue;
    let s = await st(page);
    if (s.preview && s.preview.q === q && s.preview.r === r) break;
    await tapPoint(page, p);
    await idle(page);
    s = await st(page);
    if (s.preview && s.preview.q === q && s.preview.r === r) break;
  }
  let s = await st(page);
  if (!(s.preview && s.preview.q === q && s.preview.r === r)) {
    throw new Error('preview ' + q + ',' + r + ' ' + JSON.stringify({ preview: s.preview, pos: s.pos, mode: s.mode }));
  }
  await click(page, '#go');
  await idle(page);
  return st(page);
}

module.exports = { launch, st, idle, click, moveTo, sleep, pageUrl, chromePath, bringIntoView, tapPoint, surface };
