import './styles.css';
import { findDioramaById, getRegisteredDioramas, type RegisteredDiorama } from './dioramas/registry';
import { shouldIgnoreShortcutEvent } from './engine/controls';
import {
  detectHardwareQualityTier,
  parseDioramaRouteId,
  parseQualityFromUrl,
  readSavedQualityTier,
  resolveQualityTier,
  saveQualityTier
} from './engine/quality';
import { DEFAULT_HUD_HINT, DioramaRuntime } from './engine/runtime';
import type {
  CustomActionButton,
  DioramaHudBridge,
  InteractableSpec,
  ObjectiveItem,
  QualityTier
} from './engine/types';

declare global {
  interface Window {
    __DIORAMA_LAB__?: {
      listDioramas: () => Array<{ id: string; title: string; mechanics: string[]; status: string }>;
      openDiorama: (id: string) => boolean;
      openHub: () => void;
      getDiagnostics: () => unknown;
      getStateSnapshot: () => unknown;
      listInteractables: () => unknown;
      triggerInteractable: (id: string) => boolean;
      teleport: (x: number, y: number | null, z: number) => void;
      setCameraMode: (mode: 'first-person' | 'orbit' | 'photo') => void;
      takePhoto: () => void;
      exportBlueprint: () => string | null;
      auditBlueprint: () => unknown;
      getQualityTier?: () => QualityTier;
      setQualityTier?: (tier: QualityTier) => void;
    };
  }
}

type HubFilter = 'all' | 'coop' | 'solo';

const appRoot = document.getElementById('app')!;
const dioramas = getRegisteredDioramas();

function isCoopDiorama(entry: RegisteredDiorama): boolean {
  return entry.module.meta.tags.includes('co-op');
}

const coopDioramas = dioramas.filter(isCoopDiorama);
const soloDioramas = dioramas.filter((entry) => !isCoopDiorama(entry));

let runtime: DioramaRuntime | null = null;
let currentEntry: RegisteredDiorama | null = null;
let activeQualityTier: QualityTier = 'standard';
let detectedHardwareTier: QualityTier | null = null;
let sessionQualityOverride: QualityTier | null = null;
let syncQualityButton: ((tier: QualityTier) => void) | null = null;
let activeHubFilter: HubFilter = 'all';
let customHotkeys = new Map<string, () => void>();
let toastTimer = 0;

function resolveActiveQualityTier(detectedTier?: QualityTier): QualityTier {
  if (detectedTier) {
    detectedHardwareTier = detectedTier;
  } else if (detectedHardwareTier === null) {
    detectedHardwareTier = detectHardwareQualityTier();
  }

  const urlTier = parseQualityFromUrl(location.search, location.hash);
  if (urlTier) {
    return urlTier;
  }
  if (sessionQualityOverride) {
    return sessionQualityOverride;
  }
  return resolveQualityTier({
    urlTier: null,
    savedTier: readSavedQualityTier(),
    detectedTier: detectedHardwareTier
  });
}

// Progressive fallback for <dialog closedby="any"> on browsers without closedBy support
function installClosedByFallback(dialog: HTMLDialogElement): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) dialog.close();
  });
}

function createNotesDialog(): {
  dialog: HTMLDialogElement;
  openWith: (title: string, markdown: string) => void;
} {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'notes-dialog-title');
  dialog.innerHTML = `
    <div class="dialog-head">
      <h1 id="notes-dialog-title">设计实验笔记</h1>
      <form method="dialog">
        <button class="btn btn-sm" value="close" autofocus>关闭</button>
      </form>
    </div>
    <pre class="notes-pre" id="notes-dialog-body" tabindex="0" role="region" aria-label="设计笔记内容"></pre>
  `;
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
  });
  installClosedByFallback(dialog);
  document.body.appendChild(dialog);

  const titleEl = dialog.querySelector('#notes-dialog-title')!;
  const bodyEl = dialog.querySelector('#notes-dialog-body')!;

  return {
    dialog,
    openWith(title, markdown) {
      runtime?.clearHeldKeys();
      titleEl.textContent = `${title} · 设计笔记`;
      bodyEl.textContent = markdown || '暂无设计笔记，欢迎在对应箱庭目录下补充 notes.md。';
      dialog.showModal();
    }
  };
}

const notesDialog = createNotesDialog();

const RESERVED_RUNTIME_HOTKEYS = new Set(['KeyQ', 'KeyF']);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (shouldIgnoreShortcutEvent(e)) return;
  if (runtime && (!runtime.isShortcutsEnabled() || runtime.getCameraMode() === 'photo')) return;
  const handler = customHotkeys.get(e.code);
  if (handler) handler();
});

function destroyRuntime(): void {
  customHotkeys.clear();
  syncQualityButton = null;
  if (runtime) {
    runtime.dispose();
    runtime = null;
  }
  currentEntry = null;
}

function renderHub(): void {
  destroyRuntime();

  const totalMechanics = new Set(dioramas.flatMap((d) => d.module.meta.mechanics)).size;
  appRoot.innerHTML = `
    <main class="hub-shell">
      <header class="hub-header">
        <div>
          <h1 class="hub-title">SummerMiracle · 箱庭玩法实验室</h1>
          <p class="hub-subtitle">
            开放式 Web 3D 箱庭创意沙盒：支持第一人称漫游、上帝视角巡检、拍照解谜、AI 陪伴实验与自动化冒烟验证。
            只需在 <code>src/dioramas/</code> 新增目录即可自动收录并发布试玩。
          </p>
        </div>
        <div class="hub-stats">
          <span class="stat-pill">已收录箱庭：<strong>${dioramas.length}</strong> 座</span>
          <span class="stat-pill">已验证玩法原子：<strong>${totalMechanics}</strong> 种</span>
        </div>
      </header>
      <div class="hub-filters" id="hub-filters" role="group" aria-label="箱庭模式筛选">
        <button class="btn filter-pill" type="button" data-filter="all" aria-pressed="${activeHubFilter === 'all'}">全部 All (${dioramas.length})</button>
        <button class="btn filter-pill" type="button" data-filter="coop" aria-pressed="${activeHubFilter === 'coop'}">双人协同 Co-op (${coopDioramas.length})</button>
        <button class="btn filter-pill" type="button" data-filter="solo" aria-pressed="${activeHubFilter === 'solo'}">单人探索 Solo (${soloDioramas.length})</button>
      </div>
      <section class="hub-grid" id="hub-grid"></section>
    </main>
  `;

  const filtersBar = appRoot.querySelector('#hub-filters')!;
  const filterButtons = Array.from(filtersBar.querySelectorAll<HTMLButtonElement>('[data-filter]'));
  const grid = appRoot.querySelector('#hub-grid')!;

  const renderCards = (filter: HubFilter): void => {
    const visibleEntries =
      filter === 'coop' ? coopDioramas : filter === 'solo' ? soloDioramas : dioramas;
    grid.innerHTML = '';

    for (const entry of visibleEntries) {
      const { meta } = entry.module;
      const isCoop = isCoopDiorama(entry);
      const card = document.createElement('article');
      card.className = isCoop ? 'diorama-card diorama-card--coop' : 'diorama-card';
      card.dataset.dioramaId = meta.id;
      card.dataset.coop = String(isCoop);
      const verbBadgesHtml = isCoop
        ? `
          <div class="verb-badge-row" aria-label="主动协同操作">
            <span class="verb-badge" data-verb="F">[F] 同伴指令</span>
            <span class="verb-badge" data-verb="Q">[Q] 主动道具</span>
          </div>
        `
        : '';
      const tagsHtml =
        meta.tags.length > 0
          ? `
            <div class="tag-row" aria-label="标签">
              ${meta.tags
                .map(
                  (tag) =>
                    `<span class="tag-pill${tag === 'co-op' ? ' tag-pill--coop' : ''}">#${tag}</span>`
                )
                .join('')}
            </div>
          `
          : '';
      card.innerHTML = `
        <div class="card-top">
          <span class="badge" data-status="${meta.status}">${meta.status}</span>
          <span style="font-size:0.8rem;color:var(--ink-soft)">${meta.theme}</span>
        </div>
        <h2 class="card-title">${meta.title}</h2>
        <p class="card-subtitle">${meta.subtitle}</p>
        ${verbBadgesHtml}
        <div class="pill-row">
          ${meta.mechanics.map((m) => `<span class="mech-pill">${m}</span>`).join('')}
        </div>
        ${tagsHtml}
        <div class="card-actions">
          <button class="btn btn-primary" type="button" data-action="enter">进入 3D 箱庭</button>
          <button class="btn" type="button" data-action="notes">设计笔记</button>
        </div>
      `;
      card.querySelector('[data-action="enter"]')!.addEventListener('click', () => {
        location.hash = `#/diorama/${meta.id}`;
      });
      card.querySelector('[data-action="notes"]')!.addEventListener('click', () => {
        notesDialog.openWith(meta.title, entry.notesMarkdown);
      });
      grid.appendChild(card);
    }
  };

  for (const btn of filterButtons) {
    btn.addEventListener('click', () => {
      const nextFilter = (btn.dataset.filter as HubFilter) || 'all';
      activeHubFilter = nextFilter;
      for (const b of filterButtons) {
        b.setAttribute('aria-pressed', String(b.dataset.filter === nextFilter));
      }
      renderCards(nextFilter);
    });
  }

  renderCards(activeHubFilter);
}

function renderStage(entry: RegisteredDiorama): void {
  destroyRuntime();
  currentEntry = entry;

  appRoot.innerHTML = `
    <div class="stage-shell">
      <div class="canvas-host" id="canvas-host"></div>
      <div class="crosshair" id="crosshair"></div>
      <div class="photo-frame hidden" id="photo-frame"></div>
      <div class="photo-flash" id="photo-flash"></div>

      <div class="hud-header-stack">
        <div class="hud-top">
          <div class="hud-group">
            <button class="btn btn-sm" id="btn-back" type="button">← 返回展厅</button>
            <select class="hud-select" id="diorama-switcher" aria-label="切换箱庭">
              <optgroup label="双人协同 Co-op (${coopDioramas.length})">
                ${coopDioramas
                  .map(
                    (d) =>
                      `<option value="${d.module.meta.id}" ${d.module.meta.id === entry.module.meta.id ? 'selected' : ''}>${d.module.meta.title}</option>`
                  )
                  .join('')}
              </optgroup>
              <optgroup label="单人探索 Solo (${soloDioramas.length})">
                ${soloDioramas
                  .map(
                    (d) =>
                      `<option value="${d.module.meta.id}" ${d.module.meta.id === entry.module.meta.id ? 'selected' : ''}>${d.module.meta.title}</option>`
                  )
                  .join('')}
              </optgroup>
            </select>
            <span class="hud-panel" id="status-badge" style="font-size:0.84rem;font-weight:600">${entry.module.meta.theme}</span>
          </div>

          <div class="hud-group">
            <button class="btn btn-sm" id="btn-camera" type="button" aria-pressed="false">视角：第一人称 (V)</button>
            <button class="btn btn-sm" id="btn-photo" type="button" aria-pressed="false">拍照模式 (P)</button>
            <button class="btn btn-sm btn-accent hidden" id="btn-shutter" type="button">拍摄快门 (F)</button>
            <button class="btn btn-sm" id="btn-quality" type="button" aria-pressed="false">画质：标准</button>
            <button class="btn btn-sm" id="btn-shortcuts" type="button" aria-pressed="true">快捷键：开</button>
            <button class="btn btn-sm" id="btn-mute" type="button" aria-pressed="true">音效：开</button>
            <button class="btn btn-sm" id="btn-export-bp" type="button">导出蓝图 JSON</button>
            <button class="btn btn-sm" id="btn-notes" type="button">设计笔记</button>
          </div>
        </div>

        <aside class="objectives-panel" id="objectives-panel" aria-label="探索目标" tabindex="0">
          <p class="objectives-title">探索目标</p>
          <ul class="objectives-list" id="objectives-list"></ul>
        </aside>
      </div>

      <div class="toast-banner hidden" id="toast-banner"></div>

      <div class="hud-footer-stack">
        <div class="interact-prompt hidden" id="interact-prompt">
          <button class="btn btn-accent" id="btn-interact" type="button">[E] 交互</button>
        </div>

        <div class="companion-bubble hidden" id="companion-bubble"></div>

        <div class="hud-bottom">
          <div class="hud-group" id="custom-actions"></div>
          <div class="hud-panel hint-bar" id="hint-bar">${DEFAULT_HUD_HINT}</div>
          <div class="hud-bottom-right">
            <div class="hud-panel camera-pad" id="camera-pad" role="group" aria-label="视角控制">
              <button class="btn btn-sm cam-btn" id="btn-cam-left" type="button" aria-label="向左转动视角">←</button>
              <button class="btn btn-sm cam-btn" id="btn-cam-up" type="button" aria-label="向上抬头视角">↑</button>
              <button class="btn btn-sm cam-btn" id="btn-cam-down" type="button" aria-label="向下低头视角">↓</button>
              <button class="btn btn-sm cam-btn" id="btn-cam-right" type="button" aria-label="向右转动视角">→</button>
              <span class="camera-zoom-group hidden" id="camera-zoom-group">
                <button class="btn btn-sm cam-btn" id="btn-cam-zoom-in" type="button" aria-label="拉近鸟瞰镜头">＋</button>
                <button class="btn btn-sm cam-btn" id="btn-cam-zoom-out" type="button" aria-label="拉远鸟瞰镜头">－</button>
              </span>
            </div>
            <div class="hud-panel diag-pill" id="diag-pill">FPS --</div>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvasHost = appRoot.querySelector('#canvas-host') as HTMLElement;
  const crosshair = appRoot.querySelector('#crosshair') as HTMLElement;
  const photoFrame = appRoot.querySelector('#photo-frame') as HTMLElement;
  const photoFlash = appRoot.querySelector('#photo-flash') as HTMLElement;
  const statusBadge = appRoot.querySelector('#status-badge') as HTMLElement;
  const objectivesPanel = appRoot.querySelector('#objectives-panel') as HTMLElement;
  const objectivesList = appRoot.querySelector('#objectives-list') as HTMLElement;
  const toastBanner = appRoot.querySelector('#toast-banner') as HTMLElement;
  const interactPrompt = appRoot.querySelector('#interact-prompt') as HTMLElement;
  const btnInteract = appRoot.querySelector('#btn-interact') as HTMLButtonElement;
  const companionBubble = appRoot.querySelector('#companion-bubble') as HTMLElement;
  const customActionsHost = appRoot.querySelector('#custom-actions') as HTMLElement;
  const hintBar = appRoot.querySelector('#hint-bar') as HTMLElement;
  const diagPill = appRoot.querySelector('#diag-pill') as HTMLElement;
  const btnCamera = appRoot.querySelector('#btn-camera') as HTMLButtonElement;
  const btnPhoto = appRoot.querySelector('#btn-photo') as HTMLButtonElement;
  const btnShutter = appRoot.querySelector('#btn-shutter') as HTMLButtonElement;
  const btnQuality = appRoot.querySelector('#btn-quality') as HTMLButtonElement;
  const btnShortcuts = appRoot.querySelector('#btn-shortcuts') as HTMLButtonElement;
  const btnMute = appRoot.querySelector('#btn-mute') as HTMLButtonElement;

  const updateQualityButton = (tier: QualityTier) => {
    const isHigh = tier === 'high';
    btnQuality.textContent = isHigh ? '画质：高' : '画质：标准';
    btnQuality.setAttribute('aria-pressed', String(isHigh));
  };
  syncQualityButton = updateQualityButton;
  const cameraZoomGroup = appRoot.querySelector('#camera-zoom-group') as HTMLElement;
  const btnCamLeft = appRoot.querySelector('#btn-cam-left') as HTMLButtonElement;
  const btnCamRight = appRoot.querySelector('#btn-cam-right') as HTMLButtonElement;
  const btnCamUp = appRoot.querySelector('#btn-cam-up') as HTMLButtonElement;
  const btnCamDown = appRoot.querySelector('#btn-cam-down') as HTMLButtonElement;
  const btnCamZoomIn = appRoot.querySelector('#btn-cam-zoom-in') as HTMLButtonElement;
  const btnCamZoomOut = appRoot.querySelector('#btn-cam-zoom-out') as HTMLButtonElement;

  const hud: DioramaHudBridge = {
    setHint(text) {
      hintBar.textContent = text;
    },
    showToast(text, durationMs = 3200) {
      toastBanner.textContent = text;
      toastBanner.classList.remove('hidden');
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => {
        toastBanner.classList.add('hidden');
      }, durationMs);
    },
    setObjectives(items: ObjectiveItem[]) {
      objectivesPanel.classList.toggle('hidden', items.length === 0);
      objectivesList.innerHTML = items
        .map((item) => `<li class="${item.done ? 'done' : ''}">${item.done ? '✓' : '○'} ${item.label}</li>`)
        .join('');
    },
    setCustomActions(actions: CustomActionButton[]) {
      customHotkeys.clear();
      customActionsHost.innerHTML = '';
      for (const act of actions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm';
        btn.dataset.actionId = act.id;
        btn.textContent = act.label;
        if (typeof act.active === 'boolean') {
          btn.setAttribute('aria-pressed', String(act.active));
          btn.classList.toggle('btn-active', act.active);
        }
        btn.addEventListener('click', act.onClick);
        customActionsHost.appendChild(btn);
        if (act.hotkey && !RESERVED_RUNTIME_HOTKEYS.has(act.hotkey)) {
          customHotkeys.set(act.hotkey, act.onClick);
        }
      }
    },
    setStatusBadge(text) {
      statusBadge.textContent = text;
    },
    setCompanionSpeech(text) {
      if (!text) {
        companionBubble.classList.add('hidden');
      } else {
        companionBubble.textContent = `千夏（占位体）：「${text}」`;
        companionBubble.classList.remove('hidden');
      }
    }
  };

  runtime = new DioramaRuntime(canvasHost, hud, {
    onInteractableFocus(spec: InteractableSpec | null) {
      if (!spec) {
        interactPrompt.classList.add('hidden');
      } else {
        btnInteract.textContent = `[E] ${spec.label}`;
        interactPrompt.classList.remove('hidden');
      }
    },
    onCommandTargetFocus(spec) {
      const isLocked = Boolean(spec) && runtime?.getCameraMode() === 'first-person';
      crosshair.classList.toggle('locked', isLocked);
    },
    onCameraModeChange(mode) {
      const isOrbit = mode === 'orbit';
      const isPhoto = mode === 'photo';
      btnCamera.textContent = isOrbit ? '视角：上帝鸟瞰 (V)' : '视角：第一人称 (V)';
      btnCamera.setAttribute('aria-pressed', String(isOrbit));
      btnPhoto.textContent = isPhoto ? '拍照模式：开 (P)' : '拍照模式 (P)';
      btnPhoto.setAttribute('aria-pressed', String(isPhoto));
      btnShutter.classList.toggle('hidden', !isPhoto);
      cameraZoomGroup.classList.toggle('hidden', !isOrbit);
      photoFrame.classList.toggle('hidden', !isPhoto);
      crosshair.classList.toggle('hidden', mode !== 'first-person');
      if (mode !== 'first-person') {
        crosshair.classList.remove('locked');
      }
    },
    onDiagnostics(diag) {
      diagPill.textContent = `FPS ${diag.fps} | Tris ${diag.triangles} | Pos (${diag.playerPosition.join(', ')})`;
    },
    onPhotoFlash() {
      photoFlash.classList.add('active');
      window.setTimeout(() => photoFlash.classList.remove('active'), 90);
    }
  });

  activeQualityTier = resolveActiveQualityTier(runtime.detectRecommendedQualityTier());
  runtime.setQualityTier(activeQualityTier);
  updateQualityButton(activeQualityTier);
  runtime.loadDiorama(entry.module);

  appRoot.querySelector('#btn-back')!.addEventListener('click', () => {
    location.hash = '#/';
  });
  appRoot.querySelector('#diorama-switcher')!.addEventListener('change', (e) => {
    const id = (e.target as HTMLSelectElement).value;
    location.hash = `#/diorama/${id}`;
  });
  btnCamera.addEventListener('click', () => runtime?.toggleCameraMode());
  btnPhoto.addEventListener('click', () => runtime?.togglePhotoMode());
  btnShutter.addEventListener('click', () => runtime?.takePhoto());
  btnQuality.addEventListener('click', () => {
    if (!runtime) return;
    const nextTier: QualityTier = runtime.getQualityTier() === 'high' ? 'standard' : 'high';
    sessionQualityOverride = null;
    activeQualityTier = nextTier;
    saveQualityTier(nextTier);
    runtime.setQualityTier(nextTier);
    updateQualityButton(nextTier);
    hud.showToast(
      nextTier === 'high'
        ? '已切换至高画质（天空光照 · 2048 阴影 · 材质细节）'
        : '已切换至标准画质（轻量化渲染）',
      2600
    );
  });
  btnShortcuts.addEventListener('click', () => {
    if (!runtime) return;
    const nextEnabled = !runtime.isShortcutsEnabled();
    runtime.setShortcutsEnabled(nextEnabled);
    btnShortcuts.textContent = nextEnabled ? '快捷键：开' : '快捷键：关';
    btnShortcuts.setAttribute('aria-pressed', String(nextEnabled));
  });
  btnMute.addEventListener('click', () => {
    if (!runtime) return;
    const nextMuted = !runtime.getAudio().isMuted();
    runtime.getAudio().setMuted(nextMuted);
    btnMute.textContent = nextMuted ? '音效：关' : '音效：开';
    btnMute.setAttribute('aria-pressed', String(!nextMuted));
  });
  btnCamLeft.addEventListener('click', () => runtime?.adjustCameraLook(0.22, 0));
  btnCamRight.addEventListener('click', () => runtime?.adjustCameraLook(-0.22, 0));
  btnCamUp.addEventListener('click', () => runtime?.adjustCameraLook(0, 0.16));
  btnCamDown.addEventListener('click', () => runtime?.adjustCameraLook(0, -0.16));
  btnCamZoomIn.addEventListener('click', () => runtime?.adjustOrbitZoom(-3.5));
  btnCamZoomOut.addEventListener('click', () => runtime?.adjustOrbitZoom(3.5));
  appRoot.querySelector('#btn-export-bp')!.addEventListener('click', () => {
    if (!runtime) return;
    const ok = runtime.downloadBlueprint();
    const audit = runtime.auditActiveBlueprint();
    if (ok && audit) {
      hud.showToast(
        `已导出蓝图（${audit.totalPlacements} 件 · 命中本地套件 ${audit.matchedGodotKitCount} · 待制新素材 ${audit.customAssetIds.length}）`,
        4200
      );
    } else {
      hud.showToast('当前箱庭未登记蓝图数据', 2500);
    }
  });
  appRoot.querySelector('#btn-notes')!.addEventListener('click', () => {
    if (currentEntry) {
      notesDialog.openWith(currentEntry.module.meta.title, currentEntry.notesMarkdown);
    }
  });
  btnInteract.addEventListener('click', () => runtime?.triggerFocusedInteractable());
}

function handleRoute(): void {
  const hash = location.hash || '#/';
  const dioramaId = parseDioramaRouteId(hash);
  if (dioramaId) {
    const entry = findDioramaById(dioramaId);
    if (entry) {
      renderStage(entry);
      return;
    }
  }
  renderHub();
}

// Automation & Self-Test Global Bridge
window.__DIORAMA_LAB__ = {
  listDioramas: () =>
    dioramas.map((d) => ({
      id: d.module.meta.id,
      title: d.module.meta.title,
      mechanics: d.module.meta.mechanics,
      status: d.module.meta.status
    })),
  openDiorama: (id: string) => {
    const found = findDioramaById(id);
    if (!found) return false;
    location.hash = `#/diorama/${id}`;
    renderStage(found);
    return true;
  },
  openHub: () => {
    location.hash = '#/';
    renderHub();
  },
  getDiagnostics: () => runtime?.getDiagnostics() ?? null,
  getStateSnapshot: () => runtime?.getStateSnapshot() ?? null,
  listInteractables: () => runtime?.listInteractables() ?? [],
  triggerInteractable: (id: string) => runtime?.triggerInteractableById(id) ?? false,
  teleport: (x, y, z) => runtime?.teleport(x, y, z),
  setCameraMode: (mode) => runtime?.setCameraMode(mode),
  takePhoto: () => runtime?.takePhoto(),
  exportBlueprint: () => runtime?.exportBlueprint() ?? null,
  auditBlueprint: () => runtime?.auditActiveBlueprint() ?? null,
  getQualityTier: () => runtime?.getQualityTier() ?? resolveActiveQualityTier(),
  setQualityTier: (tier: QualityTier) => {
    if (tier !== 'standard' && tier !== 'high') return;
    sessionQualityOverride = tier;
    activeQualityTier = tier;
    runtime?.setQualityTier(tier);
    syncQualityButton?.(tier);
  }
};

window.addEventListener('hashchange', handleRoute);
handleRoute();
