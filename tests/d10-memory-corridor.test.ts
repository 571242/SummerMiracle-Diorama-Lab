import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { findDioramaById, getRegisteredDioramas } from '../src/dioramas/registry';
import {
  AUDIO_RULES,
  PALETTE_RULES,
  WEATHER_RULES,
  computeGalleryHeight
} from '../src/dioramas/d10_memory_corridor';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { createCompanionActor } from '../src/engine/companion';
import { LOFI_SUMMER_PALETTE, createMaterialToolkit, disposeObjectTree } from '../src/engine/palette';
import type {
  CustomActionButton,
  DioramaContext,
  DioramaHudBridge,
  InteractableSpec,
  RuntimeState
} from '../src/engine/types';

const WISHLIST_PATH = fileURLToPath(new URL('../docs/ASSET_PRODUCTION_WISHLIST.md', import.meta.url));

function createTestHarness() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  const materials = createMaterialToolkit();
  const assets = createAssetToolkit(materials);
  const interactables = new Map<string, InteractableSpec>();
  const companions: ReturnType<typeof createCompanionActor>[] = [];
  let customActions: CustomActionButton[] = [];
  let photoHandlers: Array<(info: { cameraPos: THREE.Vector3; cameraDir: THREE.Vector3 }) => void> = [];
  let terrainHeight: (x: number, z: number) => number = () => 0;
  let activeBlueprint: DioramaBlueprint | null = null;

  const startAmbience = vi.fn();
  const stopAmbience = vi.fn();
  const playChime = vi.fn();
  const playAwakenChord = vi.fn();

  const hud: DioramaHudBridge = {
    setHint: () => {},
    showToast: () => {},
    setObjectives: () => {},
    setCustomActions: (actions) => {
      customActions = actions;
    },
    setStatusBadge: () => {},
    setCompanionSpeech: () => {}
  };

  const ctx: DioramaContext = {
    scene,
    camera,
    palette: { ...LOFI_SUMMER_PALETTE },
    materials,
    assets,
    audio: {
      playChime,
      playInteract: () => {},
      playAwakenChord,
      playShutter: () => {},
      playFootstep: () => {},
      startAmbience,
      stopAmbience
    },
    hud,
    registerInteractable: (spec) => {
      interactables.set(spec.id, spec);
    },
    unregisterInteractable: (id) => {
      interactables.delete(id);
    },
    setInteractableEnabled: (id, enabled) => {
      const s = interactables.get(id);
      if (s) s.enabled = enabled;
    },
    setInteractableLabel: (id, label) => {
      const s = interactables.get(id);
      if (s) s.label = label;
    },
    createCompanion: (startPos) => {
      const actor = createCompanionActor(materials, hud, (x, z) => terrainHeight(x, z), startPos);
      scene.add(actor.root);
      companions.push(actor);
      return actor;
    },
    onPhotoTaken: (handler) => {
      photoHandlers.push(handler);
      return () => {
        photoHandlers = photoHandlers.filter((h) => h !== handler);
      };
    },
    setTerrainHeightSampler: (fn) => {
      terrainHeight = fn;
    },
    applyBlueprint: (blueprint, skipIds = []) => {
      activeBlueprint = blueprint;
      const built = buildFromBlueprint(blueprint, materials, assets, terrainHeight, new Set(skipIds));
      scene.add(built.group);
      return built;
    },
    setBlueprint: (blueprint) => {
      activeBlueprint = blueprint;
    },
    recordPlacement: (placement) => {
      activeBlueprint?.placements.push(placement);
    },
    requestCustomAsset: (entry) => {
      if (!activeBlueprint) return;
      const list = (activeBlueprint.requestedAssets ??= []);
      if (!list.some((item) => item.semanticId === entry.semanticId)) {
        list.push(entry);
      }
    }
  };

  return {
    scene,
    camera,
    ctx,
    interactables,
    companions,
    getCustomActions: () => customActions,
    getTerrainHeight: () => terrainHeight,
    getBlueprint: () => activeBlueprint,
    firePhoto: (cameraPos: THREE.Vector3, cameraDir: THREE.Vector3) => {
      for (const h of [...photoHandlers]) h({ cameraPos, cameraDir });
    },
    audioSpies: { startAmbience, stopAmbience, playChime, playAwakenChord },
    getPhotoHandlerCount: () => photoHandlers.length
  };
}

describe('D10 White Memory Corridor (d10_memory_corridor)', () => {
  it('is auto-discovered by registry with valid metadata, 56m bounds, and design notes', () => {
    const all = getRegisteredDioramas();
    expect(all.some((d) => d.module.meta.id === 'd10_memory_corridor')).toBe(true);

    const entry = findDioramaById('d10_memory_corridor');
    expect(entry).toBeDefined();
    expect(entry!.module.meta.boundsRadius).toBe(30);
    expect(entry!.module.meta.mechanics.length).toBeGreaterThanOrEqual(4);
    expect(entry!.notesMarkdown.trim().length).toBeGreaterThan(60);
    expect(entry!.blueprint).toBeDefined();
  });

  it('passes blueprint audit with zero floating objects, zero narrow passages, and wishlist sync', () => {
    const entry = findDioramaById('d10_memory_corridor')!;
    const blueprint = entry.blueprint!;

    const audit = auditBlueprint(blueprint, (x, z) => computeGalleryHeight(x, z, 'normal', 0));
    expect(audit.passed).toBe(true);
    expect(audit.duplicateIds).toEqual([]);
    expect(audit.invalidPlacementIds).toEqual([]);
    expect(audit.unintendedFloatingIds).toEqual([]);
    expect(audit.undocumentedCustomIds).toEqual([]);
    expect(audit.narrowPassageWarnings).toEqual([]);
    expect(audit.matchedGodotKitCount).toBeGreaterThanOrEqual(25);

    const expectedCustomAssets = [
      'custom_rule_console_pedestal',
      'custom_memory_token_orb',
      'custom_mirror_portal_frame',
      'custom_memory_vitrine_case',
      'custom_gravity_lift_ring'
    ];
    const requestedIds = new Set((blueprint.requestedAssets ?? []).map((r) => r.semanticId));
    const wishlistMarkdown = readFileSync(WISHLIST_PATH, 'utf8');

    for (const id of expectedCustomAssets) {
      expect(requestedIds.has(id)).toBe(true);
      expect(wishlistMarkdown).toContain(`\`${id}\``);
    }
  });

  it('rewrites weather, gravity, palette, and audio across combinable rules and updates terrain reachability', () => {
    const entry = findDioramaById('d10_memory_corridor')!;
    const h = createTestHarness();
    const instance = entry.module.create(h.ctx);

    // Expect 4 HUD custom actions (Digit1-Digit4) and 6 interactables
    expect(h.getCustomActions().map((a) => a.hotkey)).toEqual(['Digit1', 'Digit2', 'Digit3', 'Digit4']);
    expect(h.interactables.size).toBeGreaterThanOrEqual(6);

    // Verify normal gravity keeps lower and upper lift shafts unbridged
    expect(h.getTerrainHeight()(0, -5)).toBe(0);
    expect(h.getTerrainHeight()(0, -19)).toBe(3.0);

    // Cycle weather through all 4 values via pedestal interactable
    const seenWeather = new Set<string>();
    const seenFogDensity = new Set<number>();
    for (let i = 0; i < WEATHER_RULES.length; i++) {
      h.interactables.get('token_weather')!.onInteract();
      const snap = instance.getStateSnapshot!();
      seenWeather.add(String(snap.weather));
      seenFogDensity.add((h.scene.fog as THREE.FogExp2).density);
    }
    expect(seenWeather.size).toBe(WEATHER_RULES.length);
    expect(seenFogDensity.size).toBe(WEATHER_RULES.length);

    // Switch gravity to low-gravity -> terrain ramps rise & companion leads toward overlook
    h.interactables.get('token_gravity')!.onInteract();
    expect(instance.getStateSnapshot!().gravity).toBe('low-gravity');
    expect(h.getTerrainHeight()(0, -5)).toBeGreaterThan(1.2);
    expect(h.getTerrainHeight()(0, -19)).toBeGreaterThan(4.0);
    expect(h.companions[0].getState()).toBe('lead');

    // Switch gravity to buoyant -> lateral stepping stones also elevate
    h.interactables.get('token_gravity')!.onInteract();
    expect(instance.getStateSnapshot!().gravity).toBe('buoyant');
    expect(h.getTerrainHeight()(8, -5)).toBeGreaterThan(1.0);

    // Cycle palette through all 4 themes via HUD custom action button
    const seenBackgrounds = new Set<number>();
    for (let i = 0; i < PALETTE_RULES.length; i++) {
      const paletteBtn = h.getCustomActions().find((a) => a.hotkey === 'Digit3')!;
      paletteBtn.onClick();
      seenBackgrounds.add((h.scene.background as THREE.Color).getHex());
    }
    expect(seenBackgrounds.size).toBe(PALETTE_RULES.length);

    // Cycle audio through all 4 modes via HUD custom action button
    const seenAudio = new Set<string>();
    for (let i = 0; i < AUDIO_RULES.length; i++) {
      const audioBtn = h.getCustomActions().find((a) => a.hotkey === 'Digit4')!;
      audioBtn.onClick();
      seenAudio.add(String(instance.getStateSnapshot!().audio));
    }
    expect(seenAudio.size).toBe(AUDIO_RULES.length);
    expect(h.audioSpies.startAmbience).toHaveBeenCalled();
    expect(h.audioSpies.stopAmbience).toHaveBeenCalled();

    // Trigger photo resonance looking toward the north mirror portal
    h.firePhoto(new THREE.Vector3(0, 7.65, -22), new THREE.Vector3(0, 0, -1));
    expect(instance.getStateSnapshot!().finaleTriggered).toBe(true);
    expect(h.audioSpies.playAwakenChord).toHaveBeenCalled();

    // Simulate frames across elevated rules and assert finite positions
    const state: RuntimeState = {
      elapsed: 1.5,
      cameraMode: 'first-person',
      playerPosition: new THREE.Vector3(0, 7.65, -24),
      playerForward: new THREE.Vector3(0, 0, -1),
      playerSpeed: 2.0,
      idleSeconds: 0
    };
    instance.update(1 / 60, state);
    expect(instance.getStateSnapshot!().reachedOverlook).toBe(true);

    // Dispose cleanly unregisters interactables, photo listener, and custom actions
    instance.dispose();
    expect(h.interactables.size).toBe(0);
    expect(h.getPhotoHandlerCount()).toBe(0);
    expect(h.getCustomActions()).toEqual([]);

    // Idempotent second dispose call should not throw
    expect(() => instance.dispose()).not.toThrow();

    for (const c of h.companions) c.dispose();
    disposeObjectTree(h.scene);
  });

  it('passes runHeadlessSelfTest() with explicit verification steps for all 4 rule axes', () => {
    const entry = findDioramaById('d10_memory_corridor')!;
    const h = createTestHarness();
    const instance = entry.module.create(h.ctx);

    const result = instance.runHeadlessSelfTest();
    expect(result.passed).toBe(true);
    expect(result.steps.length).toBeGreaterThanOrEqual(4);
    expect(result.steps.some((s) => /weather/i.test(s))).toBe(true);
    expect(result.steps.some((s) => /gravity/i.test(s))).toBe(true);
    expect(result.steps.some((s) => /palette/i.test(s))).toBe(true);
    expect(result.steps.some((s) => /audio/i.test(s))).toBe(true);

    instance.dispose();
    for (const c of h.companions) c.dispose();
    disposeObjectTree(h.scene);
  });
});
