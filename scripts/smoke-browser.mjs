import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const SCREENSHOT_DIR = path.resolve('test-results', 'screenshots');
const DEFAULT_VIEWPORT = { width: 1280, height: 720 };
const CANVAS_POLL_INTERVAL_MS = 200;
const CANVAS_POLL_TIMEOUT_MS = 5000;
const MAX_DIORAMA_ATTEMPTS = 2;

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createTrackedPage(browser, errors, label, viewport = DEFAULT_VIEWPORT) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (err) => errors.push(`[${label}] PAGEERROR: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`[${label}] CONSOLE_ERROR: ${msg.text()}`);
    }
  });
  page.on('requestfailed', (req) => {
    errors.push(`[${label}] REQUEST_FAILED: ${req.url()} (${req.failure()?.errorText || 'unknown'})`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      errors.push(`[${label}] HTTP_${res.status()}: ${res.url()}`);
    }
  });
  return page;
}

async function measureCanvasLuminance(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return { ok: false, reason: 'missing canvas' };
    if (canvas.width === 0 || canvas.height === 0) {
      return { ok: false, reason: 'zero-size canvas' };
    }
    const tmp = document.createElement('canvas');
    tmp.width = 64;
    tmp.height = 36;
    const ctx = tmp.getContext('2d');
    if (!ctx) return { ok: false, reason: 'missing 2d context' };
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
}

async function waitForCanvasReady(
  page,
  { timeoutMs = CANVAS_POLL_TIMEOUT_MS, intervalMs = CANVAS_POLL_INTERVAL_MS } = {}
) {
  const start = Date.now();
  let attempts = 0;
  let lastStats = { ok: false, reason: 'not evaluated' };

  while (true) {
    attempts += 1;
    lastStats = await measureCanvasLuminance(page);
    const elapsedMs = Date.now() - start;
    if (lastStats.ok) {
      return { ...lastStats, attempts, elapsedMs };
    }
    if (elapsedMs >= timeoutMs) {
      return { ...lastStats, attempts, elapsedMs };
    }
    await wait(intervalMs);
  }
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
  let page;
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

    const errors = [];
    page = await createTrackedPage(browser, errors, 'hub-a11y-wcag');

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '00_hub.png') });

    const dioramas = await page.evaluate(() => window.__DIORAMA_LAB__.listDioramas());
    if (!Array.isArray(dioramas) || dioramas.length === 0) {
      throw new Error('No dioramas registered on window.__DIORAMA_LAB__');
    }
    console.log(`Discovered ${dioramas.length} diorama(s): ${dioramas.map((d) => d.id).join(', ')}`);

    for (const d of dioramas) {
      for (let attempt = 1; attempt <= MAX_DIORAMA_ATTEMPTS; attempt++) {
        const dioramaPage = await createTrackedPage(browser, errors, `${d.id}#${attempt}`);
        try {
          await dioramaPage.goto(BASE_URL, { waitUntil: 'networkidle' });
          const opened = await dioramaPage.evaluate((id) => window.__DIORAMA_LAB__.openDiorama(id), d.id);
          if (!opened) {
            throw new Error(`Diorama ${d.id} failed to open via window.__DIORAMA_LAB__.openDiorama`);
          }

          // Verify WebGL canvas renders non-uniform pixels (not all black / blank) via bounded readiness polling
          const pixelStats = await waitForCanvasReady(dioramaPage);

          if (!pixelStats.ok) {
            if (attempt < MAX_DIORAMA_ATTEMPTS) {
              console.warn(
                `RETRY ${d.id} | attempt=${attempt}/${MAX_DIORAMA_ATTEMPTS} | polls=${pixelStats.attempts} (${pixelStats.elapsedMs}ms) | luminance=${pixelStats.minLum ?? 'n/a'}-${pixelStats.maxLum ?? 'n/a'} | reason=${pixelStats.reason ?? 'flat canvas'} | retrying in fresh page`
              );
              continue;
            }
            throw new Error(
              `Diorama ${d.id} rendered a blank/flat canvas after ${MAX_DIORAMA_ATTEMPTS} attempts: ${JSON.stringify(pixelStats)}`
            );
          }

          await dioramaPage.screenshot({ path: path.join(SCREENSHOT_DIR, `${d.id}_fp.png`) });

          // Trigger all registered interactables, then verify [E]-only anti-bypass before co-op inputs ([F], [Q])
          const interactables = await dioramaPage.evaluate(() => window.__DIORAMA_LAB__.listInteractables());
          for (const item of interactables) {
            await dioramaPage.evaluate((id) => window.__DIORAMA_LAB__.triggerInteractable(id), item.id);
            await wait(60);
          }

          // Verify [E] interactables alone do not bypass co-op puzzle stages on hardened co-op scenes
          const ANTI_BYPASS_STAGE_KEYS = {
            d07_seaside_photo_town: ['beat1BridgeBuilt', 'beat2BeaconLit', 'beat3BoatSummoned'],
            d09_firefly_shrine_garden: ['tier1Lit', 'tier2Lit', 'tier3Lit'],
            d11_cliffside_cableway: ['seg1Powered', 'seg2Powered', 'seg3Powered'],
            d12_photo_workshop: ['beat1BridgePlaced', 'beat2StairsPlaced', 'beat3SkywalkPlaced'],
            d13_dual_timeline_street: ['beat1ArcadeCleared', 'beat2RooftopAnchored', 'beat3Converged']
          };
          const guardedKeys = ANTI_BYPASS_STAGE_KEYS[d.id];
          if (guardedKeys) {
            const postInteractSnap = await dioramaPage.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot());
            const stateObj = postInteractSnap.dioramaState ?? {};
            const bypassed = guardedKeys.filter((k) => Boolean(stateObj[k]));
            if (bypassed.length > 0) {
              throw new Error(
                `Diorama ${d.id} allowed [E]-only interactables to bypass co-op stages: ${bypassed.join(', ')} (state=${JSON.stringify(stateObj)})`
              );
            }
          }

          // Exercise co-op companion command [F], active tool [Q], and #custom-actions buttons
          await dioramaPage.evaluate(() =>
            document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined
          );
          await dioramaPage.keyboard.press('KeyF');
          await wait(50);
          await dioramaPage.keyboard.press('KeyQ');
          await wait(50);

          const customActionIds = await dioramaPage.evaluate(() =>
            Array.from(document.querySelectorAll('#custom-actions button')).map(
              (btn) => btn.getAttribute('data-action-id') || ''
            )
          );
          for (let i = 0; i < customActionIds.length; i++) {
            const actionId = customActionIds[i];
            const selector = actionId
              ? `#custom-actions button[data-action-id="${actionId}"]`
              : `#custom-actions button:nth-of-type(${i + 1})`;
            const loc = dioramaPage.locator(selector).first();
            if ((await loc.count()) > 0 && (await loc.isVisible())) {
              await loc.click();
              await wait(50);
            }
          }
          await dioramaPage.evaluate(() =>
            document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined
          );

          await dioramaPage.evaluate(() => window.__DIORAMA_LAB__.setCameraMode('orbit'));
          await wait(300);
          await dioramaPage.screenshot({ path: path.join(SCREENSHOT_DIR, `${d.id}_orbit.png`) });

          const snap = await dioramaPage.evaluate(() => window.__DIORAMA_LAB__.getStateSnapshot());
          const bpAudit = await dioramaPage.evaluate(() => window.__DIORAMA_LAB__.auditBlueprint());
          const bpJson = await dioramaPage.evaluate(() => window.__DIORAMA_LAB__.exportBlueprint());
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
          const retryNote = attempt > 1 ? ` retried=${attempt - 1}` : ' retried=0';
          console.log(
            `PASS ${d.id} | attempt=${attempt}/${MAX_DIORAMA_ATTEMPTS}${retryNote} | polls=${pixelStats.attempts} (${pixelStats.elapsedMs}ms) | luminance ${pixelStats.minLum}-${pixelStats.maxLum} | blueprint=${bpAudit.matchedGodotKitCount}/${bpAudit.totalPlacements} kit | state=${JSON.stringify(snap.dioramaState)}`
          );
          break;
        } finally {
          await dioramaPage.close();
        }
      }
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

    // WCAG 2.2 AA Contrast & Reflow verification at 1280x800 and 320x568
    const viewports = [
      { width: 1280, height: 800, tag: '1280x800' },
      { width: 320, height: 568, tag: '320x568' }
    ];
    const wcagDioramas = ['d02_mirror_saltlake', 'd22_macro_micro_coop', 'd23_tether_gust'];
    for (const requiredId of wcagDioramas) {
      if (!dioramas.some((d) => d.id === requiredId)) {
        throw new Error(`Required WCAG/reflow diorama "${requiredId}" is not registered`);
      }
    }

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.evaluate(() => window.__DIORAMA_LAB__.openHub());
      await wait(250);

      const hubReflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      if (hubReflow.scrollWidth > vp.width) {
        throw new Error(
          `Hub horizontal overflow at ${vp.tag}: scrollWidth=${hubReflow.scrollWidth} > ${vp.width}`
        );
      }
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `hub_${vp.tag}.png`) });

      for (const targetDiorama of wcagDioramas) {
        await page.evaluate((id) => window.__DIORAMA_LAB__.openDiorama(id), targetDiorama);
        await wait(700);

        // Trigger interactables so at least one objective is marked .done (and D02 switches to dusk/starlight)
        const stageInteractables = await page.evaluate(() => window.__DIORAMA_LAB__.listInteractables());
        if (Array.isArray(stageInteractables) && stageInteractables.length > 0) {
          await page.evaluate((id) => window.__DIORAMA_LAB__.triggerInteractable(id), stageInteractables[0].id);
          await wait(200);
          // On D02, triggering sundial twice switches to Starlight sky and completes the first objective
          if (targetDiorama === 'd02_mirror_saltlake') {
            await page.evaluate((id) => window.__DIORAMA_LAB__.triggerInteractable(id), stageInteractables[0].id);
            await wait(250);
          }
        }

        // On co-op scenes, also fire [F] and [Q] so companion speech and active custom actions are verified in reflow checks
        if (targetDiorama === 'd22_macro_micro_coop' || targetDiorama === 'd23_tether_gust') {
          await page.evaluate(() =>
            document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined
          );
          await page.keyboard.press('KeyF');
          await wait(120);
          await page.keyboard.press('KeyQ');
          await wait(120);
        }

        const stageCheck = await page.evaluate(() => {
          function parseRgba(str) {
            const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
            if (!m) return null;
            return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
          }
          function composite(fg, bg) {
            const a = fg.a;
            return {
              r: fg.r * a + bg.r * (1 - a),
              g: fg.g * a + bg.g * (1 - a),
              b: fg.b * a + bg.b * (1 - a),
              a: 1
            };
          }
          function relLum({ r, g, b }) {
            const lin = [r, g, b].map((c) => {
              const s = c / 255;
              return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
          }
          function contrast(c1, c2) {
            const l1 = relLum(c1);
            const l2 = relLum(c2);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          }

          const hudStack = document.querySelector('.hud-header-stack');
          const hudTop = document.querySelector('.hud-top');
          const hudGroup = document.querySelector('.hud-top .hud-group');
          const objectives = document.querySelector('#objectives-panel');
          const btnInteract = document.querySelector('#btn-interact');
          const interactPrompt = document.querySelector('#interact-prompt');
          const companionBubble = document.querySelector('#companion-bubble');
          const hudBottom = document.querySelector('.hud-bottom');
          const btnBack = document.querySelector('#btn-back');
          const switcher = document.querySelector('#diorama-switcher');
          const objTitle = document.querySelector('.objectives-title');
          const doneItem = document.querySelector('.objectives-list li.done');

          if (!hudStack || !hudTop || !objectives || !btnInteract || !interactPrompt || !hudBottom || !btnBack || !switcher || !objTitle) {
            return { ok: false, reason: 'missing required Stage HUD elements' };
          }

          // Temporarily unhide interact prompt to verify live contrast and non-overlapping layout
          const wasHidden = interactPrompt.classList.contains('hidden');
          if (wasHidden) interactPrompt.classList.remove('hidden');

          const hudTopRect = hudTop.getBoundingClientRect();
          const objRect = objectives.getBoundingClientRect();
          const interactRect = interactPrompt.getBoundingClientRect();
          const hudBottomRect = hudBottom.getBoundingClientRect();
          const companionVisible = companionBubble && !companionBubble.classList.contains('hidden');
          const companionRect = companionVisible ? companionBubble.getBoundingClientRect() : null;

          const btnStyle = getComputedStyle(btnInteract);
          const btnFg = parseRgba(btnStyle.color);
          const btnBg = parseRgba(btnStyle.backgroundColor);
          const btnInteractContrast = btnFg && btnBg ? contrast(btnFg, btnBg) : 0;

          // Check --ink-soft and --accent-leaf over --bg-glass composited over pure black worst-case sky
          const black = { r: 0, g: 0, b: 0, a: 1 };
          const white = { r: 255, g: 255, b: 255, a: 1 };
          const glassBg = composite(parseRgba(getComputedStyle(objectives).backgroundColor), black);
          const titleFg = parseRgba(getComputedStyle(objTitle).color);
          const titleContrast = contrast(titleFg, glassBg);

          let doneContrast = null;
          let doneOpacity = null;
          if (doneItem) {
            const doneStyle = getComputedStyle(doneItem);
            doneOpacity = Number(doneStyle.opacity);
            const doneFg = parseRgba(doneStyle.color);
            doneContrast = Number(contrast(doneFg, glassBg).toFixed(2));
          }

          // Check --border-soft on .hud-select against white background
          const selectBorder = parseRgba(getComputedStyle(switcher).borderTopColor);
          const selectBg = parseRgba(getComputedStyle(switcher).backgroundColor) || white;
          const selectBorderContrast = contrast(composite(selectBorder, selectBg), selectBg);

          const pointerEvents = {
            stack: getComputedStyle(hudStack).pointerEvents,
            group: getComputedStyle(hudGroup).pointerEvents,
            objectives: getComputedStyle(objectives).pointerEvents
          };

          if (wasHidden) interactPrompt.classList.add('hidden');

          return {
            ok: true,
            scrollWidth: document.documentElement.scrollWidth,
            hudTopBottom: hudTopRect.bottom,
            objectivesTop: objRect.top,
            interactBottom: interactRect.bottom,
            companionTop: companionRect ? companionRect.top : null,
            companionBottom: companionRect ? companionRect.bottom : null,
            hudBottomTop: hudBottomRect.top,
            btnInteractContrast: Number(btnInteractContrast.toFixed(2)),
            titleContrast: Number(titleContrast.toFixed(2)),
            doneContrast,
            doneOpacity,
            selectBorderContrast: Number(selectBorderContrast.toFixed(2)),
            pointerEvents
          };
        });

        if (!stageCheck.ok) {
          throw new Error(`Stage HUD check failed for ${targetDiorama} at ${vp.tag}: ${stageCheck.reason}`);
        }
        if (stageCheck.scrollWidth > vp.width) {
          throw new Error(
            `Stage horizontal overflow for ${targetDiorama} at ${vp.tag}: scrollWidth=${stageCheck.scrollWidth} > ${vp.width}`
          );
        }
        if (stageCheck.hudTopBottom > stageCheck.objectivesTop + 0.5) {
          throw new Error(
            `Stage HUD overlap for ${targetDiorama} at ${vp.tag}: .hud-top bottom (${stageCheck.hudTopBottom}) > .objectives-panel top (${stageCheck.objectivesTop})`
          );
        }
        if (stageCheck.interactBottom > stageCheck.hudBottomTop + 0.5) {
          throw new Error(
            `Stage bottom HUD overlap for ${targetDiorama} at ${vp.tag}: #interact-prompt bottom (${stageCheck.interactBottom}) > .hud-bottom top (${stageCheck.hudBottomTop})`
          );
        }
        if (stageCheck.companionBottom !== null && stageCheck.companionBottom > stageCheck.hudBottomTop + 0.5) {
          throw new Error(
            `Stage companion overlap for ${targetDiorama} at ${vp.tag}: .companion-bubble bottom (${stageCheck.companionBottom}) > .hud-bottom top (${stageCheck.hudBottomTop})`
          );
        }
        if (stageCheck.btnInteractContrast < 4.5) {
          throw new Error(
            `#btn-interact contrast below WCAG AA 4.5:1 for ${targetDiorama} at ${vp.tag}: ${stageCheck.btnInteractContrast}:1`
          );
        }
        if (stageCheck.titleContrast < 4.5) {
          throw new Error(
            `.objectives-title contrast over --bg-glass below 4.5:1 for ${targetDiorama} at ${vp.tag}: ${stageCheck.titleContrast}:1`
          );
        }
        if (stageCheck.doneContrast !== null && (stageCheck.doneContrast < 4.5 || stageCheck.doneOpacity !== 1)) {
          throw new Error(
            `.objectives-list li.done failed contrast/opacity for ${targetDiorama} at ${vp.tag}: contrast=${stageCheck.doneContrast}:1, opacity=${stageCheck.doneOpacity}`
          );
        }
        if (stageCheck.selectBorderContrast < 3.0) {
          throw new Error(
            `.hud-select border contrast below WCAG 1.4.11 3.0:1 for ${targetDiorama} at ${vp.tag}: ${stageCheck.selectBorderContrast}:1`
          );
        }
        if (
          stageCheck.pointerEvents.stack !== 'none' ||
          stageCheck.pointerEvents.group !== 'auto' ||
          stageCheck.pointerEvents.objectives !== 'auto'
        ) {
          throw new Error(
            `Unexpected HUD pointer-events for ${targetDiorama} at ${vp.tag}: ${JSON.stringify(stageCheck.pointerEvents)}`
          );
        }

        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `stage_${targetDiorama}_${vp.tag}.png`) });
        console.log(
          `PASS WCAG/Reflow ${targetDiorama} ${vp.tag} | hubScrollW=${hubReflow.scrollWidth} | hudTopBottom=${Math.round(stageCheck.hudTopBottom)} <= objTop=${Math.round(stageCheck.objectivesTop)} | btnContrast=${stageCheck.btnInteractContrast}:1 | titleContrast=${stageCheck.titleContrast}:1 | doneContrast=${stageCheck.doneContrast}:1 | borderContrast=${stageCheck.selectBorderContrast}:1`
        );
      }
    }
    if (errors.length > 0) {
      throw new Error(`Browser smoke detected errors:\n${errors.join('\n')}`);
    }
    console.log('ALL BROWSER SMOKE CHECKS PASSED!');
  } finally {
    if (page) await page.close();
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
