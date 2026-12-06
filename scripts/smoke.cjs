// Headless smoke test: serves the production build, walks every screen, runs a
// few practice questions end to end and fails on any console error.
// Requires puppeteer-core and a Chrome binary: CHROME_PATH=... npm run smoke
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const DIST = path.join(__dirname, '..', 'dist');
const SHOTS = path.join(__dirname, '..', 'ui-shots');
const PORT = 8123;

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);

  // Mirror the deployed shape of the mentor function with no key configured,
  // so the client's offline path is what gets tested here.
  if (urlPath === '/api/mentor') {
    res.writeHead(req.method === 'GET' ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify(
        req.method === 'GET'
          ? { configured: false, model: null }
          : { error: 'not_configured', message: 'Set GEMINI_API_KEY in the Vercel project environment variables.' },
      ),
    );
    return;
  }

  const file = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(DIST)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function answerOne(page) {
  await page.evaluate(() => { window.location.hash = '#/dashboard'; });
  await sleep(350);
  await page.evaluate(() => { window.location.hash = '#/practice'; });
  await sleep(500);
  await page.waitForSelector('.list-row', { timeout: 8000 });
  await page.click('.list-row');
  await page.waitForSelector('.q-stem', { timeout: 8000 });

  await page.evaluate(() => {
    const opt = document.querySelector('.option-card');
    if (opt) { opt.click(); return; }
    const field = document.querySelector('.card input[type=text], .card textarea');
    if (field) {
      const proto = field.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, '2');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await sleep(150);
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.card .btn.primary')];
    const save = buttons.find((b) => /save answer/i.test(b.innerText));
    if (save) save.click();
  });
  await sleep(300);
  // mandatory mistake tag when the answer was wrong
  await page.evaluate(() => {
    const tag = document.querySelector('.hint-panel .chip');
    if (tag && /gap|error|pressure|formula/i.test(tag.innerText)) tag.click();
  });
  await sleep(150);
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.card .btn.primary')];
    const next = buttons.find((b) => /save & next|finish/i.test(b.innerText));
    if (next && !next.disabled) next.click();
  });
  await sleep(500);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await new Promise((resolve) => server.listen(PORT, resolve));

  const errors = [];
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 860 });
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('Reviews due today'), { timeout: 20000 });

  const report = {};
  report.dashboard = (await page.evaluate(() => document.body.innerText)).slice(0, 120).replace(/\s+/g, ' ');

  // syllabus: pick a chapter, set a confidence, change a status
  await page.evaluate(() => { window.location.hash = '#/syllabus'; });
  await page.waitForSelector('.chapter-row', { timeout: 8000 });
  await page.click('.chapter-row');
  await sleep(300);
  await page.evaluate(() => {
    const dots = document.querySelectorAll('.topic-row .dot');
    if (dots[3]) dots[3].click();
  });
  await sleep(400);
  report.syllabusTopics = await page.$$eval('.topic-row', (els) => els.length);

  // practice: three questions
  for (let i = 0; i < 3; i++) await answerOne(page);

  // practice run screenshot with hint open
  await page.evaluate(() => { window.location.hash = '#/dashboard'; });
  await sleep(300);
  await page.evaluate(() => { window.location.hash = '#/practice'; });
  await sleep(500);
  await page.waitForSelector('.list-row', { timeout: 8000 });
  await page.click('.list-row');
  await page.waitForSelector('.q-stem', { timeout: 8000 });
  await page.evaluate(() => {
    const opt = document.querySelector('.option-card');
    if (opt) opt.click();
    const hint = [...document.querySelectorAll('.btn')].find((b) => /hint/i.test(b.innerText));
    if (hint) hint.click();
  });
  await sleep(500);
  report.practiceHasMath = await page.$$eval('.katex', (els) => els.length);
  report.paletteButtons = await page.$$eval('.palette-btn', (els) => els.length);
  await page.screenshot({ path: path.join(SHOTS, 'practice-run.png') });

  // summary
  await page.evaluate(() => {
    const submit = [...document.querySelectorAll('.rail .btn')].find((b) => /submit/i.test(b.innerText));
    if (submit) submit.click();
  });
  await sleep(600);
  report.summaryVisible = await page.evaluate(() => document.body.innerText.includes('Session summary'));

  for (const route of ['dashboard', 'syllabus', 'swot', 'mentor', 'settings']) {
    await page.evaluate((r) => { window.location.hash = `#/${r}`; }, route);
    await sleep(700);
    await page.screenshot({ path: path.join(SHOTS, `${route}.png`) });
  }

  // mentor must report the offline path when the function has no key
  await page.evaluate(() => { window.location.hash = '#/mentor'; });
  await sleep(700);
  report.mentorChip = await page.evaluate(() => {
    const chips = [...document.querySelectorAll('.page-head .chip')].map((c) => c.innerText.trim());
    return chips[0] ?? null;
  });

  // study mode: setup, then a live block
  await page.evaluate(() => { window.location.hash = '#/focus'; });
  await sleep(600);
  await page.screenshot({ path: path.join(SHOTS, 'focus-setup.png') });
  await page.evaluate(() => {
    const start = [...document.querySelectorAll('.btn.primary')].find((b) => /start .*block/i.test(b.innerText));
    if (start) start.click();
  });
  await page.waitForSelector('.focus-clock', { timeout: 8000 });
  await sleep(1400);
  report.focusClock = await page.$eval('.focus-clock', (el) => el.innerText);
  report.focusHasCancel = await page.$$eval('.focus-stage button', (els) =>
    els.map((e) => e.innerText.toLowerCase()).filter((t) => t.includes('cancel')),
  );
  await page.screenshot({ path: path.join(SHOTS, 'focus-active.png') });

  // persistence
  await page.evaluate(() => { window.location.hash = '#/dashboard'; });
  await sleep(300);
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('Reviews due today'), { timeout: 15000 });
  await page.evaluate(() => { window.location.hash = '#/syllabus'; });
  await page.waitForSelector('.chapter-row', { timeout: 8000 });
  await page.click('.chapter-row');
  await sleep(400);
  report.persistedConfidence = await page.$$eval('.topic-row .dot.on', (els) => els.length);

  console.log(JSON.stringify({ report, errors }, null, 2));
  await browser.close();
  server.close();
  process.exit(errors.length ? 1 : 0);
})().catch((err) => {
  console.error('SMOKE FAILED', err.message);
  server.close();
  process.exit(2);
});
