import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import { createCompanionActor } from '../src/engine/companion';
import {
  LOFI_SUMMER_PALETTE,
  applyAtmospherePreset,
  createContactShadowDecal,
  createMaterialToolkit,
  createPracticalLightPool,
  disposeCachedContactShadowTexture,
  disposeCachedSurfaceTextures,
  disposeObjectTree,
  getCachedSurfaceTextureCount,
  getContactShadowTexture,
  hasCachedContactShadowTexture
} from '../src/engine/palette';
import {
  CATEGORY_SURFACE_MAP,
  buildCategoryProxy,
  type ProxyCategory
} from '../src/engine/proxy-builders';

afterEach(() => {
  disposeCachedSurfaceTextures();
  disposeCachedContactShadowTexture();
});

describe('Selective Material Tier & Procedural Overlays', () => {
  it('keeps createMaterialToolkit backward-compatible with standard tier default and exact material types', () => {
    const mats = createMaterialToolkit();
    expect(mats.qualityTier).toBe('standard');

    const toon = mats.toon(LOFI_SUMMER_PALETTE.wallCream);
    const matte = mats.matte(LOFI_SUMMER_PALETTE.linenWhite);
    const glass = mats.glass(LOFI_SUMMER_PALETTE.summerSky);
    const water = mats.water(LOFI_SUMMER_PALETTE.oceanBlue);
    const glow = mats.glow(LOFI_SUMMER_PALETTE.lampWarm);

    expect(toon).toBeInstanceOf(THREE.MeshToonMaterial);
    expect(matte).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(glass).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(water).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(glow).toBeInstanceOf(THREE.MeshStandardMaterial);

    // Non-opted-in standard-tier materials allocate zero procedural overlays
    expect(toon.bumpMap).toBeNull();
    expect(toon.map).toBeNull();
    expect(matte.bumpMap).toBeNull();
    expect(water.bumpMap).toBeNull();
    expect(getCachedSurfaceTextureCount()).toBe(0);

    toon.dispose();
    matte.dispose();
    glass.dispose();
    water.dispose();
    glow.dispose();
  });

  it('attaches shared cached overlays only to opted-in materials in standard tier and expands in high tier', () => {
    const std = createMaterialToolkit({ qualityTier: 'standard' });
    const stoneA = std.toon(LOFI_SUMMER_PALETTE.shadowSoft, { surface: 'stone' });
    const stoneB = std.toon(LOFI_SUMMER_PALETTE.linenWhite, { surface: 'stone' });
    expect(stoneA.bumpMap).not.toBeNull();
    expect(stoneA.bumpMap).toBe(stoneB.bumpMap);
    expect(stoneA.map).toBeNull();
    expect(getCachedSurfaceTextureCount()).toBe(1);

    const high = createMaterialToolkit({ qualityTier: 'high' });
    const plasterMatte = high.matte(LOFI_SUMMER_PALETTE.wallCream);
    const waterHigh = high.water(LOFI_SUMMER_PALETTE.oceanBlue);
    const glassHigh = high.glass(LOFI_SUMMER_PALETTE.summerSky);
    const timberToon = high.toon(LOFI_SUMMER_PALETTE.oakWarm, { surface: 'timber' });

    expect(plasterMatte.bumpMap).not.toBeNull();
    expect(plasterMatte.roughnessMap).toBe(plasterMatte.bumpMap);
    expect(plasterMatte.map).toBe(plasterMatte.bumpMap);
    expect(waterHigh.bumpMap).not.toBeNull();
    expect(waterHigh.roughnessMap).toBe(waterHigh.bumpMap);
    expect(glassHigh.envMapIntensity).toBeGreaterThan(1.0);
    expect(timberToon.bumpMap).not.toBeNull();
    expect(timberToon.map).toBe(timberToon.bumpMap);
    expect(getCachedSurfaceTextureCount()).toBe(4);

    disposeCachedSurfaceTextures();
    expect(getCachedSurfaceTextureCount()).toBe(0);

    stoneA.dispose();
    stoneB.dispose();
    plasterMatte.dispose();
    waterHigh.dispose();
    glassHigh.dispose();
    timberToon.dispose();
  });
});

describe('Atmosphere Preset Shadow Tightening & Practical Light Pools', () => {
  it('uses 1024x1024 in standard tier, 2048x2048 in high tier, and tightened shadow frustums', () => {
    const scene = new THREE.Scene();

    const stdHandle = applyAtmospherePreset(scene, 'daytime', undefined, { qualityTier: 'standard' });
    expect(stdHandle.sunLight.shadow.mapSize.x).toBe(1024);
    expect(stdHandle.sunLight.shadow.mapSize.y).toBe(1024);
    expect(stdHandle.sunLight.shadow.camera.right).toBeLessThan(64);
    expect(stdHandle.sunLight.shadow.camera.right).toBe(40);
    expect(stdHandle.sunLight.shadow.camera.left).toBe(-40);

    const highHandle = applyAtmospherePreset(scene, 'sunset', undefined, {
      qualityTier: 'high',
      shadowFrustumExtent: 28
    });
    expect(highHandle.sunLight.shadow.mapSize.x).toBe(2048);
    expect(highHandle.sunLight.shadow.mapSize.y).toBe(2048);
    expect(highHandle.sunLight.shadow.camera.right).toBe(28);
    expect(highHandle.sunLight.shadow.camera.left).toBe(-28);

    highHandle.dispose();
    expect(scene.children.length).toBe(0);
  });

  it('creates bounded practical light pools with optional opaque backing planes and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const handle = applyAtmospherePreset(scene, 'twilight', undefined, {
      qualityTier: 'standard',
      practicalLights: [
        {
          position: [2, 2.5, -3],
          intensity: 1.4,
          distance: 6.5,
          decay: 2,
          backingPlane: { width: 1.8, height: 1.4, offset: [0, 0, -0.15] }
        }
      ]
    });

    expect(handle.practicalLights?.length).toBe(1);
    const pt = handle.practicalLights![0];
    expect(pt.distance).toBe(6.5);
    expect(pt.decay).toBe(2);

    const backingMeshes: THREE.Mesh[] = [];
    handle.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.name === 'engine_practical_light_backing') {
        backingMeshes.push(obj);
      }
    });
    expect(backingMeshes.length).toBe(1);

    const standalone = createPracticalLightPool({ position: [0, 1, 0], distance: 5 });
    expect(standalone.backingPlane).toBeNull();
    expect(standalone.light.distance).toBe(5);

    handle.dispose();
    disposeObjectTree(standalone.group);
    expect(scene.children.length).toBe(0);
  });
});

describe('Compound Architectural Proxy Upgrades', () => {
  it('builds recessed windows, stepped plinth load paths, and eaves overhangs while keeping non-compound props lightweight', () => {
    const mats = createMaterialToolkit({ qualityTier: 'standard' });
    const assets = createAssetToolkit(mats);

    // Lightweight ungrounded props (flowers, clouds) remain untextured and allocate zero surface textures
    const flowers = assets.createFlowerCluster();
    const clouds = assets.createCloudCluster();
    expect(getCachedSurfaceTextureCount()).toBe(0);
    disposeObjectTree(flowers);
    disposeObjectTree(clouds);

    // Grounded props opt into procedural surface overlays and attach contact shadows
    const tree = assets.createTree();
    const bench = assets.createWoodenBench();
    expect(getCachedSurfaceTextureCount()).toBeGreaterThanOrEqual(1);
    disposeObjectTree(tree);
    disposeObjectTree(bench);
    disposeCachedSurfaceTextures();

    // Compound architectural proxies built via buildFromBlueprint
    const blueprint: DioramaBlueprint = {
      schemaVersion: '1.0',
      dioramaId: 'test_compound_proxies',
      title: 'Compound Proxy Test',
      placements: [
        {
          id: 'cafe_hero',
          semanticId: 'vinyl_cafe_pavilion',
          position: [0, 0, 0],
          sizeOverride: [6, 5.5, 4],
          role: 'landmark'
        },
        {
          id: 'roof_pavilion',
          semanticId: 'terracotta_roof_4m',
          position: [10, 0, 0],
          sizeOverride: [4, 1.4, 4],
          role: 'landmark'
        },
        {
          id: 'plaza_bench',
          semanticId: 'bench_cozy',
          position: [0, 0, 6],
          role: 'prop'
        }
      ],
      requestedAssets: [
        {
          semanticId: 'vinyl_cafe_pavilion',
          name: 'Vinyl Cafe Pavilion',
          category: 'landmark',
          approxSizeM: [6, 5.5, 4],
          purpose: 'Test compound building proxy',
          styleNotes: 'Recessed openings and stepped plinth',
          godotPipelineHint: 'procedural',
          priority: 'medium'
        }
      ]
    };

    const built = buildFromBlueprint(blueprint, mats, assets, () => 0);
    expect(built.audit.passed).toBe(true);
    expect(auditBlueprint(blueprint, () => 0).passed).toBe(true);

    const cafe = built.objectsById.get('cafe_hero')!;
    const names = new Set<string>();
    cafe.traverse((obj) => {
      if (obj.name) names.add(obj.name);
    });

    expect(names.has('facade_plinth_lower')).toBe(true);
    expect(names.has('facade_plinth_upper')).toBe(true);
    expect(names.has('facade_corner_pilaster')).toBe(true);
    expect(names.has('facade_eaves_cornice')).toBe(true);
    expect(names.has('facade_recessed_door')).toBe(true);
    expect(names.has('facade_recessed_window_pane')).toBe(true);
    expect(names.has('roof_eaves_soffit')).toBe(true);
    expect(names.has('roof_eaves_fascia')).toBe(true);

    // Compound facade opted into procedural overlays (plaster, stone, timber)
    expect(getCachedSurfaceTextureCount()).toBe(3);

    disposeObjectTree(built.group);
  });
});

describe('Contact Shadow Decals & Proxy PBR Surface Coverage', () => {
  it('creates cached radial contact-shadow decals with anti-Z-fighting flags and cleans up via disposal helper', () => {
    expect(hasCachedContactShadowTexture()).toBe(false);

    const decalA = createContactShadowDecal(2.4, 1.6, { opacity: 0.35, yOffset: 0.015 });
    const decalB = createContactShadowDecal(1.2);
    expect(hasCachedContactShadowTexture()).toBe(true);

    const matA = decalA.material as THREE.MeshBasicMaterial;
    const matB = decalB.material as THREE.MeshBasicMaterial;
    expect(matA.transparent).toBe(true);
    expect(matA.depthWrite).toBe(false);
    expect(matA.polygonOffset).toBe(true);
    expect(matA.map).toBe(getContactShadowTexture());
    expect(matA.map).toBe(matB.map);
    expect(decalA.castShadow).toBe(false);
    expect(decalA.receiveShadow).toBe(false);
    expect(decalA.position.y).toBeCloseTo(0.015, 5);
    expect(decalA.userData.isContactShadow).toBe(true);

    // Disposing meshes leaves the shared cached texture intact until explicit cache disposal
    disposeObjectTree(decalA);
    disposeObjectTree(decalB);
    expect(hasCachedContactShadowTexture()).toBe(true);

    disposeCachedContactShadowTexture();
    expect(hasCachedContactShadowTexture()).toBe(false);
  });

  it('applies explicit surface tags across all 24 proxy builders and attaches footprint-bounded contact shadows to non-walkable proxies', () => {
    const mats = createMaterialToolkit({ qualityTier: 'standard' });
    const allCategories: ProxyCategory[] = [
      'fauna',
      'marina',
      'lh',
      'obs',
      'mus',
      'engawa',
      'terrain',
      'puz',
      'bookcafe',
      'garden',
      'gh',
      'ruin',
      'vista',
      'clutter',
      'acc',
      'exp',
      'atelier',
      'cozy',
      'festival',
      'lighting',
      'tabletop',
      'photo_studio',
      'wardrobe',
      'village_arch'
    ];

    const w = 2.0;
    const h = 2.4;
    const d = 1.8;

    for (const cat of allCategories) {
      expect(CATEGORY_SURFACE_MAP[cat], `Missing CATEGORY_SURFACE_MAP entry for ${cat}`).toBeDefined();

      const nonWalkable = buildCategoryProxy(cat, {
        w,
        h,
        d,
        color: LOFI_SUMMER_PALETTE.wallCream,
        isWalkable: false,
        materials: mats
      });
      expect(nonWalkable, `Expected builder for ${cat}`).not.toBeNull();

      let toonCount = 0;
      let shadowCount = 0;
      nonWalkable!.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.userData.isContactShadow) {
          shadowCount += 1;
          // Contact shadow decal must stay strictly within [w, h, d] footprint envelope
          const box = new THREE.Box3().setFromObject(obj);
          expect(box.min.x).toBeGreaterThanOrEqual(-w * 0.5 - 1e-4);
          expect(box.max.x).toBeLessThanOrEqual(w * 0.5 + 1e-4);
          expect(box.min.z).toBeGreaterThanOrEqual(-d * 0.5 - 1e-4);
          expect(box.max.z).toBeLessThanOrEqual(d * 0.5 + 1e-4);
          expect(box.min.y).toBeGreaterThanOrEqual(0);
          expect(box.max.y).toBeLessThanOrEqual(h);
        } else if (obj.material instanceof THREE.MeshToonMaterial) {
          toonCount += 1;
          expect(obj.material.bumpMap, `Proxy category ${cat} has a MeshToonMaterial without surface tag`).not.toBeNull();
        }
      });

      expect(toonCount, `Proxy category ${cat} should include at least one toon mesh`).toBeGreaterThan(0);
      expect(shadowCount, `Non-walkable proxy ${cat} should attach 1 contact shadow decal`).toBe(1);
      disposeObjectTree(nonWalkable!);
    }

    // Walkable proxies should omit contact shadows
    const walkableMarina = buildCategoryProxy('marina', {
      w: 6,
      h: 0.4,
      d: 2,
      color: LOFI_SUMMER_PALETTE.oakWarm,
      isWalkable: true,
      materials: mats
    });
    expect(walkableMarina).not.toBeNull();
    let walkableShadows = 0;
    walkableMarina!.traverse((obj) => {
      if (obj.userData?.isContactShadow) walkableShadows += 1;
    });
    expect(walkableShadows).toBe(0);
    disposeObjectTree(walkableMarina!);
  });

  it('attaches contact shadows to grounded asset builders and the AI companion without breaking disposal', () => {
    const mats = createMaterialToolkit({ qualityTier: 'standard' });
    const assets = createAssetToolkit(mats);

    const groundedObjects: Array<[string, THREE.Object3D]> = [
      ['tree', assets.createTree()],
      ['windmill', assets.createWindmill().group],
      ['stoneLantern', assets.createStoneLantern().group],
      ['woodenBench', assets.createWoodenBench()],
      ['bellTower', assets.createBellTower().group],
      ['vinylSundial', assets.createVinylSundial().group],
      ['signpost', assets.createSignpost!({ width: 1.2, height: 2.2, depth: 0.4 })],
      ['buildingFacade', assets.createBuildingFacade!({ width: 4, height: 5, depth: 3.5 })]
    ];

    for (const [label, obj] of groundedObjects) {
      let hasShadow = false;
      obj.traverse((child) => {
        if (child.userData?.isContactShadow) hasShadow = true;
      });
      expect(hasShadow, `Grounded asset ${label} should attach a contact shadow decal`).toBe(true);
      disposeObjectTree(obj);
    }

    const companion = createCompanionActor(
      mats,
      {
        setHint: () => {},
        showToast: () => {},
        setObjectives: () => {},
        setCustomActions: () => {},
        setStatusBadge: () => {},
        setCompanionSpeech: () => {}
      },
      () => 0
    );
    let companionShadow = false;
    companion.root.traverse((child) => {
      if (child.userData?.isContactShadow) companionShadow = true;
    });
    expect(companionShadow).toBe(true);
    companion.dispose();
  });
});
