// Headless smoke test: serves the production build and drives it with Chromium.
// Fails loudly on any console error or unhandled page exception.
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const DIST = path.join(__dirname, '..', 'dist');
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
  let file = path.join(DIST, urlPath === '/' ? 'index.html' : urlPath);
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

(async () => {
  await new Promise((resolve) => server.listen(PORT, resolve));
  const errors = [];
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/chromium',
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 980 });
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('Today'), { timeout: 20000 });

  const report = {};
  const text = () => page.evaluate(() => document.body.innerText);

  report.dashboard = (await text()).slice(0, 160).replace(/\s+/g, ' ');
  report.dueCount = await page.$eval('.nav-badge', (el) => el.textContent).catch(() => null);

  // Syllabus: set a status and a confidence on the first micro-topic.
  await page.evaluate(() => { window.location.hash = '#/syllabus'; });
  await page.waitForFunction(() => document.body.innerText.includes('Syllabus tracker'));
  await page.click('.tree-subject-head');
  await page.waitForSelector('.tree-chapter-head');
  await page.click('.tree-chapter-head');
  await page.waitForSelector('.tree-topic');
  await page.select('.tree-topic select', 'revised');
  await page.click('.tree-topic .conf-dot:nth-child(4)');
  await new Promise((r) => setTimeout(r, 400));
  report.syllabusRows = await page.$$eval('.tree-topic', (els) => els.length);

  // Practice: run one demo question end to end.
  await page.evaluate(() => { window.location.hash = '#/practice'; });
  await page.waitForFunction(() => document.body.innerText.includes('Practice'));
  await page.click('.mode-card');
  await page.waitForSelector('.q-stem');
  report.questionStem = (await page.$eval('.q-stem', (el) => el.innerText)).slice(0, 120).replace(/\s+/g, ' ');
  report.hasKaTeX = await page.$$eval('.katex', (els) => els.length);
  await page.click('.option');
  await page.click('.btn.primary');
  await page.waitForSelector('.reveal');
  await page.click('.reveal .btn');
  await new Promise((r) => setTimeout(r, 200));
  report.socraticLevel1 = (await page.$eval('.reveal', (el) => el.innerText)).slice(0, 120).replace(/\s+/g, ' ');

  // SWOT board
  await page.evaluate(() => { window.location.hash = '#/swot'; });
  await page.waitForFunction(() => document.body.innerText.includes('SWOT board'));
  report.swotQuads = await page.$$eval('.quad', (els) => els.length);

  // Study Mode: start a block, confirm the timer runs and there is no cancel.
  await page.evaluate(() => { window.location.hash = '#/focus'; });
  await page.waitForFunction(() => document.body.innerText.includes('Study Mode'));
  await page.click('.btn.primary.block');
  await page.waitForSelector('.focus-clock');
  await new Promise((r) => setTimeout(r, 1600));
  report.focusClock = await page.$eval('.focus-clock', (el) => el.innerText);
  report.focusHasCancel = await page.$$eval('.focus-stage button', (els) =>
    els.map((e) => e.innerText.toLowerCase()).filter((t) => t.includes('cancel') || t === 'stop'),
  );
  await page.click('.btn.danger');
  await new Promise((r) => setTimeout(r, 300));
  report.emergencyText = (await page.$eval('.focus-stage', (el) => el.innerText)).match(/Emergency exit unlocks in[^\n]*/)?.[0] ?? null;
  await page.screenshot({ path: path.join(__dirname, '..', 'shot-focus.png') });

  // Mentor + Settings
  await page.evaluate(() => { window.location.hash = '#/mentor'; });
  await page.waitForFunction(() => document.body.innerText.includes('Mentor'), { timeout: 8000 });
  report.mentorPrompts = await page.$$eval('.swot-item', (els) => els.length);

  await page.evaluate(() => { window.location.hash = '#/settings'; });
  await page.waitForFunction(() => document.body.innerText.includes('Settings'));
  report.settingsBank = (await page.evaluate(() => document.body.innerText)).match(/Total\s*\n?(\d+)/)?.[1] ?? null;

  // Persistence: reload and confirm the status change survived.
  await page.evaluate(() => { window.location.hash = '#/dashboard'; });
  await new Promise((r) => setTimeout(r, 200));
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.body.innerText.includes('Today'));
  await page.evaluate(() => { window.location.hash = '#/syllabus'; });
  await page.waitForFunction(() => document.body.innerText.includes('Syllabus tracker'));
  await page.click('.tree-subject-head');
  await page.waitForSelector('.tree-chapter-head');
  await page.click('.tree-chapter-head');
  await page.waitForSelector('.tree-topic');
  report.persistedStatus = await page.$eval('.tree-topic select', (el) => el.value);

  await page.screenshot({ path: path.join(__dirname, '..', 'shot-syllabus.png') });

  // Screenshots of every route for visual review.
  for (const route of ['dashboard', 'practice', 'swot', 'mentor', 'settings']) {
    await page.evaluate((r) => { window.location.hash = `#/${r}`; }, route);
    await new Promise((res) => setTimeout(res, 700));
    await page.screenshot({ path: path.join(__dirname, '..', `shot-${route}.png`) });
  }
  await page.evaluate(() => { window.location.hash = '#/dashboard'; });
  await new Promise((r) => setTimeout(r, 500));
  await page.screenshot({ path: path.join(__dirname, '..', 'shot-dashboard.png') });

  console.log(JSON.stringify({ report, errors }, null, 2));
  await browser.close();
  server.close();
  process.exit(errors.length ? 1 : 0);
})().catch((err) => {
  console.error('SMOKE FAILED', err);
  server.close();
  process.exit(2);
});
