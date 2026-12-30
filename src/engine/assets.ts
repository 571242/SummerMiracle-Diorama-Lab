import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { LOFI_SUMMER_PALETTE } from './palette';
import type { AssetCatalogEntry, AssetToolkit, MaterialToolkit } from './types';

let cachedCatalog: AssetCatalogEntry[] | null = null;
const gltfLoader = new GLTFLoader();

async function loadCatalog(): Promise<AssetCatalogEntry[]> {
  if (cachedCatalog) return cachedCatalog;
  if (typeof fetch === 'undefined') return [];
  const baseUrl = import.meta.env?.BASE_URL ?? './';
  const catalogUrl = `${baseUrl}assets/catalog.json`;
  try {
    const res = await fetch(catalogUrl);
    if (!res.ok) {
      console.warn(`[assets] Failed to load ${catalogUrl}: HTTP ${res.status}`);
      return [];
    }
    const data = (await res.json()) as { assets?: AssetCatalogEntry[] };
    cachedCatalog = data.assets ?? [];
    return cachedCatalog;
  } catch (err) {
    console.warn(`[assets] Error loading ${catalogUrl}:`, err);
    return [];
  }
}

export function createAssetToolkit(materials: MaterialToolkit): AssetToolkit {
  const createTree: AssetToolkit['createTree'] = (opts = {}) => {
    const scale = opts.scale ?? 1;
    const foliageColor = opts.foliageColor ?? LOFI_SUMMER_PALETTE.leafGreen;
    const trunkColor = opts.trunkColor ?? LOFI_SUMMER_PALETTE.woodAccent;
    const group = new THREE.Group();

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14 * scale, 0.24 * scale, 1.8 * scale, 7),
      materials.toon(trunkColor)
    );
    trunk.position.y = 0.9 * scale;
    trunk.castShadow = true;
    group.add(trunk);

    const canopyOffsets: Array<[number, number, number, number]> = [
      [0, 2.3, 0, 1.05],
      [0.55, 1.95, 0.25, 0.72],
      [-0.5, 2.0, -0.2, 0.75],
      [0.1, 2.9, -0.1, 0.65]
    ];
    for (const [x, y, z, r] of canopyOffsets) {
      const puff = new THREE.Mesh(
        new THREE.IcosahedronGeometry(r * scale, 1),
        materials.toon(foliageColor)
      );
      puff.position.set(x * scale, y * scale, z * scale);
      puff.castShadow = true;
      puff.receiveShadow = true;
      group.add(puff);
    }
    return group;
  };

  const createFlowerCluster: AssetToolkit['createFlowerCluster'] = (opts = {}) => {
    const color = opts.color ?? LOFI_SUMMER_PALETTE.coralSoft;
    const count = opts.count ?? 5;
    const bloomed = opts.bloomed ?? true;
    const group = new THREE.Group();

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + i * 0.4;
      const dist = 0.12 + (i % 3) * 0.15;
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.025, 0.34, 5),
        materials.toon(LOFI_SUMMER_PALETTE.leafGreen)
      );
      stem.position.set(Math.cos(angle) * dist, 0.17, Math.sin(angle) * dist);
      group.add(stem);

      const bud = new THREE.Mesh(
        new THREE.DodecahedronGeometry(bloomed ? 0.11 : 0.045, 0),
        materials.toon(bloomed ? color : LOFI_SUMMER_PALETTE.shadowSoft)
      );
      bud.position.set(Math.cos(angle) * dist, 0.36, Math.sin(angle) * dist);
      bud.name = 'flower_bud';
      group.add(bud);
    }
    return group;
  };

  const createWindmill: AssetToolkit['createWindmill'] = (opts = {}) => {
    const height = opts.height ?? 11;
    const group = new THREE.Group();

    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 2.0, height, 10),
      materials.toon(LOFI_SUMMER_PALETTE.wallCream)
    );
    tower.position.y = height * 0.5;
    tower.castShadow = true;
    tower.receiveShadow = true;
    group.add(tower);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(1.35, 1.8, 10),
      materials.toon(LOFI_SUMMER_PALETTE.hydrangeaBlue)
    );
    roof.position.y = height + 0.9;
    roof.castShadow = true;
    group.add(roof);

    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 2.0, 0.3),
      materials.toon(LOFI_SUMMER_PALETTE.woodAccent)
    );
    door.position.set(0, 1.0, 1.88);
    group.add(door);

    const blades = new THREE.Group();
    blades.position.set(0, height - 1.1, 1.35);

    const hub = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 10, 10),
      materials.toon(LOFI_SUMMER_PALETTE.oakWarm)
    );
    blades.add(hub);

    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i * Math.PI) / 2;

      const spar = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 4.8, 0.14),
        materials.toon(LOFI_SUMMER_PALETTE.woodAccent)
      );
      spar.position.y = 2.4;
      arm.add(spar);

      const sail = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 3.8, 0.06),
        materials.toon(LOFI_SUMMER_PALETTE.linenWhite)
      );
      sail.position.set(0.45, 2.6, 0.04);
      sail.castShadow = true;
      arm.add(sail);

      blades.add(arm);
    }

    group.add(blades);
    return { group, blades };
  };

  const createStoneLantern: AssetToolkit['createStoneLantern'] = (opts = {}) => {
    const lit = opts.lit ?? false;
    const group = new THREE.Group();

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.42, 0.35, 6),
      materials.toon(LOFI_SUMMER_PALETTE.linenWhite)
    );
    base.position.y = 0.175;
    group.add(base);

    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 1.05, 6),
      materials.toon(LOFI_SUMMER_PALETTE.wallCream)
    );
    post.position.y = 0.85;
    group.add(post);

    const glow = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      lit
        ? materials.glow(LOFI_SUMMER_PALETTE.lampWarm, 1.4)
        : materials.toon(LOFI_SUMMER_PALETTE.shadowSoft)
    );
    glow.position.y = 1.56;
    group.add(glow);

    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.54, 0.38, 6),
      materials.toon(LOFI_SUMMER_PALETTE.shadowLavender)
    );
    cap.position.y = 1.98;
    group.add(cap);

    return { group, glow };
  };

  const createWoodenBench: AssetToolkit['createWoodenBench'] = () => {
    const group = new THREE.Group();
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.1, 0.55),
      materials.toon(LOFI_SUMMER_PALETTE.oakWarm)
    );
    seat.position.y = 0.48;
    seat.castShadow = true;
    group.add(seat);

    const back = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.42, 0.08),
      materials.toon(LOFI_SUMMER_PALETTE.oakWarm)
    );
    back.position.set(0, 0.78, -0.24);
    back.rotation.x = -0.15;
    group.add(back);

    for (const x of [-0.72, 0.72]) {
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.48, 0.48),
        materials.toon(LOFI_SUMMER_PALETTE.woodAccent)
      );
      leg.position.set(x, 0.24, 0);
      group.add(leg);
    }
    return group;
  };

  const createCloudCluster: AssetToolkit['createCloudCluster'] = (scale = 1) => {
    const group = new THREE.Group();
    const mat = materials.toon(0xffffff, { transparent: true, opacity: 0.88 });
    const puffs: Array<[number, number, number, number]> = [
      [0, 0, 0, 1.8],
      [-1.5, -0.2, 0.3, 1.3],
      [1.6, -0.15, -0.2, 1.4],
      [0.4, 0.55, 0.2, 1.2]
    ];
    for (const [x, y, z, r] of puffs) {
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r * scale, 1), mat);
      mesh.position.set(x * scale, y * scale, z * scale);
      group.add(mesh);
    }
    return group;
  };

  const createBellTower: AssetToolkit['createBellTower'] = () => {
    const group = new THREE.Group();
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(2.8, 3.2, 0.6, 8),
      materials.toon(LOFI_SUMMER_PALETTE.wallCream)
    );
    plinth.position.y = 0.3;
    group.add(plinth);

    const pillarPositions: Array<[number, number]> = [
      [-1.2, -1.2],
      [1.2, -1.2],
      [-1.2, 1.2],
      [1.2, 1.2]
    ];
    for (const [x, z] of pillarPositions) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.22, 5.2, 7),
        materials.toon(LOFI_SUMMER_PALETTE.linenWhite)
      );
      pillar.position.set(x, 3.2, z);
      pillar.castShadow = true;
      group.add(pillar);
    }

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(2.4, 2.2, 4),
      materials.toon(LOFI_SUMMER_PALETTE.hydrangeaBlue)
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 6.8;
    group.add(roof);

    const bell = new THREE.Mesh(
      new THREE.ConeGeometry(0.65, 1.0, 10),
      materials.toon(LOFI_SUMMER_PALETTE.butterYellow)
    );
    bell.position.y = 4.6;
    group.add(bell);

    return { group, bell };
  };

  const createVinylSundial: AssetToolkit['createVinylSundial'] = () => {
    const group = new THREE.Group();
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.72, 0.95, 8),
      materials.toon(LOFI_SUMMER_PALETTE.wallCream)
    );
    pedestal.position.y = 0.475;
    group.add(pedestal);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.52, 0.52, 0.06, 20),
      materials.toon(LOFI_SUMMER_PALETTE.pencilOutline)
    );
    disc.position.y = 0.99;
    group.add(disc);

    const label = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.07, 16),
      materials.toon(LOFI_SUMMER_PALETTE.coralSoft)
    );
    label.position.y = 0.995;
    group.add(label);

    const gnomon = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.55, 4),
      materials.toon(LOFI_SUMMER_PALETTE.butterYellow)
    );
    gnomon.position.set(0, 1.24, 0);
    gnomon.rotation.x = 0.35;
    group.add(gnomon);

    return { group, disc };
  };

  const buildFallback = (kind: string): THREE.Object3D => {
    switch (kind) {
      case 'tree':
        return createTree();
      case 'flowers':
        return createFlowerCluster();
      case 'windmill':
        return createWindmill().group;
      case 'lantern':
        return createStoneLantern().group;
      case 'bench':
        return createWoodenBench();
      case 'cloud':
        return createCloudCluster();
      case 'bell_tower':
        return createBellTower().group;
      case 'vinyl_sundial':
        return createVinylSundial().group;
      default:
        return createTree({ scale: 0.8 });
    }
  };

  return {
    async loadOrFallback(assetId: string): Promise<THREE.Object3D> {
      const catalog = await loadCatalog();
      const entry = catalog.find((item) => item.id === assetId);
      if (entry?.glbPath && typeof fetch !== 'undefined') {
        try {
          const gltf = await gltfLoader.loadAsync(entry.glbPath);
          return gltf.scene;
        } catch {
          // Graceful fallback when local CC0 GLB has not been downloaded yet
        }
      }
      return buildFallback(entry?.proceduralFallback ?? 'tree');
    },
    createTree,
    createFlowerCluster,
    createWindmill,
    createStoneLantern,
    createWoodenBench,
    createCloudCluster,
    createBellTower,
    createVinylSundial
  };
}
