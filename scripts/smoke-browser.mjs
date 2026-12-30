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

    // Accessibility & keyboard/single-pointer HUD verification
    await page.evaluate(() => window.__DIORAMA_LAB__.openDiorama('d02_mirror_saltlake'));
    await wait(600);

    // 1. Notes dialog focusable scroll region & suppressed V shortcut while modal open
    await page.click('#btn-notes');
    await wait(200);
    const notesCheck = await page.evaluate(() => {
      const dialog = document.querySelector('dialog');
      const body = document.querySelector('#notes-dialog-body');
      body?.focus();
      return {
        isOpen: Boolean(dialog?.open),
        tabIndex: body?.getAttribute('tabindex'),
        role: body?.getAttribute('role'),
        ariaLabel: body?.getAttribute('aria-label'),
        activeId: document.activeElement?.id ?? null
      };
    });
    if (!notesCheck.isOpen || notesCheck.tabIndex !== '0' || notesCheck.activeId !== 'notes-dialog-body') {
      throw new Error(`Notes dialog accessibility check failed: ${JSON.stringify(notesCheck)}`);
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'a11y_notes_dialog.png') });

    const modeBeforeDialogV = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraMode);
    await page.keyboard.press('KeyV');
    await wait(120);
    const modeAfterDialogV = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraMode);
    if (modeBeforeDialogV !== modeAfterDialogV) {
      throw new Error(`KeyV shortcut fired while Notes dialog was open (${modeBeforeDialogV} -> ${modeAfterDialogV})`);
    }
    await page.keyboard.press('Escape');
    await wait(150);
    const dialogClosed = await page.evaluate(() => !document.querySelector('dialog')?.open);
    if (!dialogClosed) {
      throw new Error('Notes dialog failed to close on Escape');
    }

    // 2. Suppressed V shortcut while #diorama-switcher <select> has focus
    await page.focus('#diorama-switcher');
    const modeBeforeSelectV = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraMode);
    await page.keyboard.press('KeyV');
    await wait(120);
    const modeAfterSelectV = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraMode);
    if (modeBeforeSelectV !== modeAfterSelectV) {
      throw new Error(`KeyV shortcut fired while #diorama-switcher was focused (${modeBeforeSelectV} -> ${modeAfterSelectV})`);
    }
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));

    // 3. #btn-shortcuts toggle disables and re-enables single-character shortcuts
    const initialShortcutsPressed = await page.getAttribute('#btn-shortcuts', 'aria-pressed');
    if (initialShortcutsPressed !== 'true') {
      throw new Error(`Expected #btn-shortcuts aria-pressed="true", got ${initialShortcutsPressed}`);
    }
    await page.click('#btn-shortcuts');
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    const disabledShortcutsPressed = await page.getAttribute('#btn-shortcuts', 'aria-pressed');
    if (disabledShortcutsPressed !== 'false') {
      throw new Error(`Expected #btn-shortcuts aria-pressed="false" after toggle, got ${disabledShortcutsPressed}`);
    }
    await page.keyboard.press('KeyV');
    await wait(120);
    const modeWhileShortcutsOff = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraMode);
    if (modeWhileShortcutsOff !== 'first-person') {
      throw new Error(`KeyV changed cameraMode to ${modeWhileShortcutsOff} while shortcuts were disabled`);
    }
    await page.click('#btn-shortcuts');
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));

    // 4. #btn-photo enters and exits photo mode with aria-pressed, and #btn-shutter captures
    if ((await page.getAttribute('#btn-photo', 'aria-pressed')) !== 'false') {
      throw new Error('Expected #btn-photo aria-pressed="false" initially');
    }
    if (await page.isVisible('#btn-shutter')) {
      throw new Error('Expected #btn-shutter to be hidden outside photo mode');
    }
    await page.click('#btn-photo');
    await wait(150);
    const inPhotoState = await page.evaluate(() => ({
      mode: window.__DIORAMA_LAB__.getStateSnapshot().cameraMode,
      pressed: document.querySelector('#btn-photo')?.getAttribute('aria-pressed'),
      shutterHidden: document.querySelector('#btn-shutter')?.classList.contains('hidden')
    }));
    if (inPhotoState.mode !== 'photo' || inPhotoState.pressed !== 'true' || inPhotoState.shutterHidden) {
      throw new Error(`Entering photo mode via #btn-photo failed: ${JSON.stringify(inPhotoState)}`);
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'a11y_photo_mode.png') });

    // Click shutter button and ensure photo mode stays active and flash/toast reacts
    await page.click('#btn-shutter');
    await wait(150);
    const afterShutterMode = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraMode);
    if (afterShutterMode !== 'photo') {
      throw new Error(`Expected #btn-shutter to keep photo mode active, got ${afterShutterMode}`);
    }

    // Click #btn-photo again to exit photo mode
    await page.click('#btn-photo');
    await wait(150);
    const afterExitState = await page.evaluate(() => ({
      mode: window.__DIORAMA_LAB__.getStateSnapshot().cameraMode,
      pressed: document.querySelector('#btn-photo')?.getAttribute('aria-pressed'),
      shutterHidden: document.querySelector('#btn-shutter')?.classList.contains('hidden')
    }));
    if (afterExitState.mode !== 'first-person' || afterExitState.pressed !== 'false' || !afterExitState.shutterHidden) {
      throw new Error(`Exiting photo mode via #btn-photo failed: ${JSON.stringify(afterExitState)}`);
    }

    // Verify Escape also exits photo mode
    await page.click('#btn-photo');
    await wait(120);
    await page.keyboard.press('Escape');
    await wait(150);
    const afterEscMode = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraMode);
    if (afterEscMode !== 'first-person') {
      throw new Error(`Expected Escape to exit photo mode, got ${afterEscMode}`);
    }

    // 5. #btn-mute aria-pressed toggle
    await page.click('#btn-mute');
    if ((await page.getAttribute('#btn-mute', 'aria-pressed')) !== 'false') {
      throw new Error('Expected #btn-mute aria-pressed="false" when muted');
    }
    await page.click('#btn-mute');
    if ((await page.getAttribute('#btn-mute', 'aria-pressed')) !== 'true') {
      throw new Error('Expected #btn-mute aria-pressed="true" when unmuted');
    }

    // 6. Camera pad rotation in first-person + orbit zoom buttons
    const zoomHiddenInFp = await page.evaluate(() =>
      document.querySelector('#camera-zoom-group')?.classList.contains('hidden')
    );
    if (!zoomHiddenInFp) {
      throw new Error('Expected orbit zoom buttons to be hidden outside orbit mode');
    }
    const lookBeforePad = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraLook);
    await page.click('#btn-cam-left');
    await page.click('#btn-cam-up');
    await wait(120);
    const lookAfterPad = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraLook);
    if (!(lookAfterPad.yaw > lookBeforePad.yaw) || !(lookAfterPad.pitch > lookBeforePad.pitch)) {
      throw new Error(`Camera pad rotation did not update look: before=${JSON.stringify(lookBeforePad)} after=${JSON.stringify(lookAfterPad)}`);
    }

    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
    await page.keyboard.press('KeyL');
    await wait(120);
    const lookAfterKeyL = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraLook);
    if (!(lookAfterKeyL.yaw < lookAfterPad.yaw)) {
      throw new Error(`Keyboard KeyL look did not rotate right: before=${JSON.stringify(lookAfterPad)} after=${JSON.stringify(lookAfterKeyL)}`);
    }

    await page.click('#btn-camera');
    await wait(150);
    const orbitCheck = await page.evaluate(() => ({
      mode: window.__DIORAMA_LAB__.getStateSnapshot().cameraMode,
      pressed: document.querySelector('#btn-camera')?.getAttribute('aria-pressed'),
      zoomHidden: document.querySelector('#camera-zoom-group')?.classList.contains('hidden'),
      radius: window.__DIORAMA_LAB__.getStateSnapshot().cameraLook.orbitRadius
    }));
    if (orbitCheck.mode !== 'orbit' || orbitCheck.pressed !== 'true' || orbitCheck.zoomHidden) {
      throw new Error(`Orbit mode HUD check failed: ${JSON.stringify(orbitCheck)}`);
    }
    await page.click('#btn-cam-zoom-in');
    await wait(120);
    const radiusAfterZoomIn = await page.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot().cameraLook.orbitRadius);
    if (!(radiusAfterZoomIn < orbitCheck.radius)) {
      throw new Error(`Orbit zoom-in button did not decrease radius (${orbitCheck.radius} -> ${radiusAfterZoomIn})`);
    }
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'a11y_orbit_controls.png') });
    console.log('PASS a11y HUD, notes dialog, shortcut guards, photo toggle/shutter, and camera pad checks');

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
