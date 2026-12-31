import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createAssetToolkit } from '../src/engine/assets';
import { auditBlueprint, buildFromBlueprint, type DioramaBlueprint } from '../src/engine/blueprint';
import {
  LOFI_SUMMER_PALETTE,
  applyAtmospherePreset,
  createMaterialToolkit,
  createPracticalLightPool,
  disposeCachedSurfaceTextures,
  disposeObjectTree,
  getCachedSurfaceTextureCount
} from '../src/engine/palette';

afterEach(() => {
  disposeCachedSurfaceTextures();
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

    // Non-compound props should remain untouched and allocate zero surface textures
    const tree = assets.createTree();
    const bench = assets.createWoodenBench();
    const flowers = assets.createFlowerCluster();
    const clouds = assets.createCloudCluster();
    expect(getCachedSurfaceTextureCount()).toBe(0);
    disposeObjectTree(tree);
    disposeObjectTree(bench);
    disposeObjectTree(flowers);
    disposeObjectTree(clouds);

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
