import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const SCREENSHOT_DIR = path.resolve('test-results', 'screenshots');

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error(`Preview server did not start at ${url} within ${timeoutMs}ms`);
}

async function main() {
  const viteBin = path.resolve('node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { stdio: 'pipe' }
  );

  let browser;
  try {
    await waitForServer(BASE_URL);
    const launchArgs = [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist'
    ];
    try {
      browser = await chromium.launch({ headless: true, args: launchArgs });
    } catch {
      try {
        browser = await chromium.launch({ headless: true, channel: 'msedge', args: launchArgs });
      } catch {
        browser = await chromium.launch({ headless: true, channel: 'chrome', args: launchArgs });
      }
    }

    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(`PAGEERROR: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`CONSOLE_ERROR: ${msg.text()}`);
      }
    });
    page.on('requestfailed', (req) => {
      errors.push(`REQUEST_FAILED: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        errors.push(`HTTP_${res.status()}: ${res.url()}`);
      }
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '00_hub.png') });

    const dioramas = await page.evaluate(() => window.__DIORAMA_LAB__.listDioramas());
    if (!Array.isArray(dioramas) || dioramas.length === 0) {
      throw new Error('No dioramas registered on window.__DIORAMA_LAB__');
    }
    console.log(`Discovered ${dioramas.length} diorama(s): ${dioramas.map((d) => d.id).join(', ')}`);

    for (const d of dioramas) {
      await page.evaluate((id) => window.__DIORAMA_LAB__.openDiorama(id), d.id);
      await wait(900);

      // Verify WebGL canvas renders non-uniform pixels (not all black / blank)
      const pixelStats = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        if (!canvas) return { ok: false, reason: 'missing canvas' };
        const tmp = document.createElement('canvas');
        tmp.width = 64;
        tmp.height = 36;
        const ctx = tmp.getContext('2d');
        ctx.drawImage(canvas, 0, 0, 64, 36);
        const data = ctx.getImageData(0, 0, 64, 36).data;
        let minLum = 255;
        let maxLum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (lum < minLum) minLum = lum;
          if (lum > maxLum) maxLum = lum;
        }
        return { ok: maxLum - minLum > 8, minLum: Math.round(minLum), maxLum: Math.round(maxLum) };
      });

      if (!pixelStats.ok) {
        throw new Error(`Diorama ${d.id} rendered a blank/flat canvas: ${JSON.stringify(pixelStats)}`);
      }

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${d.id}_fp.png`) });

      // Trigger all registered interactables and verify orbit view too
      const interactables = await page.evaluate(() => window.__DIORAMA_LAB__.listInteractables());
      for (const item of interactables) {
        await page.evaluate((id) => window.__DIORAMA_LAB__.triggerInteractable(id), item.id);
        await wait(120);
      }

      await page.evaluate(() => window.__DIORAMA_LAB__.setCameraMode('orbit'));
      await wait(450);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${d.id}_orbit.png`) });

      const snap = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot());
      const bpAudit = await page.evaluate(() => window.__DIORAMA_LAB__.auditBlueprint());
      const bpJson = await page.evaluate(() => window.__DIORAMA_LAB__.exportBlueprint());
      if (!bpAudit || !bpAudit.passed) {
        throw new Error(`Diorama ${d.id} missing or failed blueprint audit: ${JSON.stringify(bpAudit)}`);
      }
      if (!bpJson) {
        throw new Error(`Diorama ${d.id} missing blueprint JSON export`);
      }
      const parsedBp = JSON.parse(bpJson);
      if (!Array.isArray(parsedBp.placements) || parsedBp.placements.length < 3) {
        throw new Error(`Diorama ${d.id} exported hollow blueprint with ${parsedBp.placements?.length ?? 0} placements`);
      }
      console.log(
        `PASS ${d.id} | luminance ${pixelStats.minLum}-${pixelStats.maxLum} | blueprint=${bpAudit.matchedGodotKitCount}/${bpAudit.totalPlacements} kit | state=${JSON.stringify(snap.dioramaState)}`
      );
    }

    if (errors.length > 0) {
      throw new Error(`Browser smoke detected errors:\n${errors.join('\n')}`);
    }
    console.log('ALL BROWSER SMOKE CHECKS PASSED!');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
