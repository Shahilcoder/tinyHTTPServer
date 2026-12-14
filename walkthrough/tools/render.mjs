// Renders episodes to output/epNN.mp4 by pressing Render in the Motion Canvas editor, headless.
// usage: node tools/render.mjs [NN ...]      (no arguments = every episode in src/projects/)
// Uses each project's .meta render settings (1080p, 30 fps, ffmpeg + audio).
// Browser: $CHROME_PATH, else the first Chrome/Chromium/Brave/Edge found.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const H = path.resolve(import.meta.dirname, '..');
const PORT = 5190;
const BROWSERS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
];

const fail = msg => { console.error(`render: ${msg}`); process.exit(1); };

const all = fs.readdirSync(path.join(H, 'src/projects')).filter(f => /^ep\d\d\.ts$/.test(f)).map(f => f.slice(2, 4)).sort();
const eps = process.argv.slice(2).map(a => a.padStart(2, '0'));
for (const e of eps) if (!all.includes(e)) fail(`no project src/projects/ep${e}.ts`);
const todo = eps.length ? eps : all;

// Fail before starting anything if an episode can't render.
for (const e of todo) {
  if (!fs.existsSync(path.join(H, `audio/ep${e}.wav`))) fail(`missing audio/ep${e}.wav — run: make audio EP=${e}`);
  const meta = JSON.parse(fs.readFileSync(path.join(H, `src/projects/ep${e}.meta`), 'utf8'));
  if (meta.rendering?.exporter?.name !== '@motion-canvas/ffmpeg') fail(`src/projects/ep${e}.meta: exporter is not @motion-canvas/ffmpeg`);
}
const browserPath = BROWSERS.find(p => p && fs.existsSync(p));
if (!browserPath) fail('no Chromium-based browser found; set CHROME_PATH');

const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], {cwd: H, stdio: ['ignore', 'pipe', 'pipe']});
let viteLog = '';
vite.stdout.on('data', d => (viteLog += d));
vite.stderr.on('data', d => (viteLog += d));
const cleanup = () => vite.kill();
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; ; i++) {
  if (vite.exitCode !== null) fail(`vite exited:\n${viteLog}`);
  if (await fetch(`http://localhost:${PORT}/`).then(r => r.ok, () => false)) break;
  if (i > 60) fail(`vite did not start:\n${viteLog}`);
  await sleep(500);
}

const browser = await puppeteer.launch({executablePath: browserPath, headless: true});
const buttonLabel = page => page.evaluate(() =>
  [...document.querySelectorAll('button')].map(b => b.textContent.trim()).find(t => /^(render|abort)$/i.test(t)));

try {
  for (const e of todo) {
    const out = path.join(H, `output/ep${e}.mp4`);
    fs.rmSync(out, {force: true});
    const page = await browser.newPage();
    await page.setViewport({width: 1600, height: 1000});
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    // Cold start: vite optimises dependencies on first load, which can take a while.
    await page.goto(`http://localhost:${PORT}/src/projects/ep${e}`, {waitUntil: 'networkidle0', timeout: 180e3});
    const render = await page.waitForSelector('::-p-xpath(//button[normalize-space(.)="RENDER" or normalize-space(.)="Render"])', {timeout: 60e3})
      .catch(() => { throw new Error(`ep${e}: Render button not found${errors.length ? `\n${errors.join('\n')}` : ''}`); });

    const t0 = Date.now();
    await render.click();
    process.stdout.write(`ep${e}: rendering`);
    while (true) {
      await sleep(5000);
      if (errors.length) throw new Error(`ep${e}: ${errors.join('\n')}`);
      const label = await buttonLabel(page);
      const secs = Math.round((Date.now() - t0) / 1000);
      if (secs % 60 < 5) process.stdout.write(` ${secs}s`);
      if (/^render$/i.test(label ?? '') && secs > 10) break; // button flips back when the export ends
    }
    if (!fs.existsSync(out) || fs.statSync(out).size === 0) throw new Error(`ep${e}: render finished but ${out} is missing`);
    console.log(` → output/ep${e}.mp4 (${(fs.statSync(out).size / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - t0) / 1000)}s)`);
    await page.close();
  }
} catch (err) {
  console.log();
  fail(`${err.message}${vite.exitCode !== null ? `\nvite exited (${vite.exitCode}):\n${viteLog}` : ''}`);
} finally {
  await browser.close();
}
