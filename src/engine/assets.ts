import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { LOFI_SUMMER_PALETTE } from './palette';
import type {
  AssetCatalogEntry,
  AssetToolkit,
  AwningOptions,
  BuildingFacadeOptions,
  MaterialToolkit,
  RailingOptions,
  RoofSectionOptions,
  SignpostOptions
} from './types';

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

  const createRoofSection = (opts: RoofSectionOptions): THREE.Group => {
    const w = Math.max(0.5, opts.width);
    const h = Math.max(0.25, opts.height);
    const d = Math.max(0.5, opts.depth);
    const roofColor = opts.roofColor ?? LOFI_SUMMER_PALETTE.coralSoft;
    const trimColor = opts.trimColor ?? LOFI_SUMMER_PALETTE.woodAccent;
    const group = new THREE.Group();

    const roofMat = materials.toon(roofColor);
    const trimMat = materials.toon(trimColor);

    // Fascia / eaves base
    const fasciaH = Math.min(0.18, h * 0.25);
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, fasciaH, d + 0.16), trimMat);
    fascia.position.y = fasciaH * 0.5;
    fascia.castShadow = true;
    fascia.receiveShadow = true;
    group.add(fascia);

    // Sloped terracotta / pitched canopy (4-sided pyramid stretched to match footprint)
    const capH = Math.max(0.15, h - fasciaH);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1 / Math.SQRT2, capH, 4), roofMat);
    cap.rotation.y = Math.PI / 4;
    cap.scale.set(w + 0.22, 1, d + 0.22);
    cap.position.y = fasciaH + capH * 0.5;
    cap.castShadow = true;
    cap.receiveShadow = true;
    group.add(cap);

    // Ridge beam
    const ridgeLen = Math.max(0.25, w * 0.52);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(ridgeLen, 0.1, 0.14), trimMat);
    ridge.position.y = h - 0.04;
    group.add(ridge);

    return group;
  };

  const createAwning = (opts: AwningOptions): THREE.Group => {
    const w = Math.max(0.6, opts.width);
    const h = Math.max(0.3, opts.height);
    const d = Math.max(0.4, opts.depth);
    const color = opts.color ?? LOFI_SUMMER_PALETTE.coralSoft;
    const stripeColor = opts.stripeColor ?? LOFI_SUMMER_PALETTE.linenWhite;
    const group = new THREE.Group();

    const slopeAngle = Math.min(0.48, Math.atan2(h * 0.45, d));
    const slopeLen = Math.hypot(d, h * 0.45);
    const stripeCount = Math.max(3, Math.min(7, Math.round(w * 2.2)));
    const stripeW = w / stripeCount;

    const mainMat = materials.toon(color);
    const altMat = materials.toon(stripeColor);
    const bracketMat = materials.toon(LOFI_SUMMER_PALETTE.pencilOutline);

    for (let i = 0; i < stripeCount; i++) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(stripeW * 0.98, 0.07, slopeLen),
        i % 2 === 0 ? mainMat : altMat
      );
      strip.position.set(-w * 0.5 + stripeW * (i + 0.5), h * 0.72, 0);
      strip.rotation.x = slopeAngle;
      strip.castShadow = true;
      strip.receiveShadow = true;
      group.add(strip);
    }

    // Front valance lip
    const valance = new THREE.Mesh(new THREE.BoxGeometry(w, Math.min(0.18, h * 0.24), 0.06), mainMat);
    valance.position.set(0, h * 0.46, d * 0.48);
    group.add(valance);

    // Side mounting brackets
    for (const sx of [-w * 0.44, w * 0.44]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, d * 0.88), bracketMat);
      arm.position.set(sx, h * 0.55, 0);
      group.add(arm);
    }

    return group;
  };

  const createRailing = (opts: RailingOptions): THREE.Group => {
    const w = Math.max(0.4, opts.width);
    const h = Math.max(0.4, opts.height);
    const d = Math.max(0.08, opts.depth);
    const style = opts.style ?? 'wood';
    const color =
      opts.color ??
      (style === 'iron'
        ? LOFI_SUMMER_PALETTE.pencilOutline
        : style === 'fence'
          ? LOFI_SUMMER_PALETTE.linenWhite
          : LOFI_SUMMER_PALETTE.oakWarm);
    const group = new THREE.Group();

    const mat = materials.toon(color);
    const railThickness = style === 'iron' ? 0.05 : 0.08;
    const railDepth = Math.min(d, style === 'iron' ? 0.07 : 0.11);

    // Top handrail
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(w, railThickness, railDepth), mat);
    topRail.position.y = h - railThickness * 0.5;
    topRail.castShadow = true;
    group.add(topRail);

    // Bottom rail
    const bottomRail = new THREE.Mesh(new THREE.BoxGeometry(w, railThickness * 0.85, railDepth * 0.9), mat);
    bottomRail.position.y = Math.min(0.16, h * 0.2);
    group.add(bottomRail);

    // End posts + evenly spaced balusters
    const spanCount = Math.max(2, Math.min(8, Math.round(w / 0.45)));
    const postSize = style === 'iron' ? 0.045 : 0.075;
    for (let i = 0; i <= spanCount; i++) {
      const t = i / spanCount;
      const px = -w * 0.5 + postSize * 0.5 + t * Math.max(0, w - postSize);
      const isEnd = i === 0 || i === spanCount;
      const pw = isEnd ? postSize * 1.25 : postSize * 0.8;
      const post = new THREE.Mesh(new THREE.BoxGeometry(pw, h, pw), mat);
      post.position.set(px, h * 0.5, 0);
      post.castShadow = true;
      group.add(post);
    }

    return group;
  };

  const createSignpost = (opts: SignpostOptions): THREE.Group => {
    const w = Math.max(0.5, opts.width);
    const h = Math.max(1.2, opts.height);
    const postColor = opts.postColor ?? LOFI_SUMMER_PALETTE.woodAccent;
    const boardColor = opts.boardColor ?? LOFI_SUMMER_PALETTE.wallCream;
    const group = new THREE.Group();

    const postMat = materials.toon(postColor);
    const boardMat = materials.toon(boardColor);
    const accentMat = materials.toon(LOFI_SUMMER_PALETTE.hydrangeaBlue);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.26, 6), materials.toon(LOFI_SUMMER_PALETTE.shadowSoft));
    base.position.y = 0.13;
    group.add(base);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, h * 0.92, 6), postMat);
    post.position.y = h * 0.46;
    post.castShadow = true;
    group.add(post);

    const boardW = Math.min(w * 0.85, 1.45);
    const board1 = new THREE.Mesh(new THREE.BoxGeometry(boardW, 0.3, 0.08), boardMat);
    board1.position.set(boardW * 0.22, h * 0.78, 0);
    board1.castShadow = true;
    group.add(board1);

    const board2 = new THREE.Mesh(new THREE.BoxGeometry(boardW * 0.82, 0.26, 0.08), accentMat);
    board2.position.set(-boardW * 0.18, h * 0.62, 0.04);
    board2.rotation.y = 0.25;
    board2.castShadow = true;
    group.add(board2);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 6), accentMat);
    cap.position.y = h - 0.08;
    group.add(cap);

    return group;
  };

  const createBuildingFacade = (opts: BuildingFacadeOptions): THREE.Group => {
    const w = Math.max(1.8, opts.width);
    const h = Math.max(2.2, opts.height);
    const d = Math.max(1.6, opts.depth);
    const wallColor = opts.wallColor ?? LOFI_SUMMER_PALETTE.wallCream;
    const roofColor = opts.roofColor ?? LOFI_SUMMER_PALETTE.coralSoft;
    const trimColor = opts.trimColor ?? LOFI_SUMMER_PALETTE.oakWarm;
    const awningColor = opts.awningColor ?? LOFI_SUMMER_PALETTE.hydrangeaBlue;
    const roofStyle = opts.roofStyle ?? 'hip';

    const group = new THREE.Group();
    const wallMat = materials.toon(wallColor);
    const trimMat = materials.toon(trimColor);
    const frameMat = materials.toon(LOFI_SUMMER_PALETTE.woodAccent);
    const windowGlowMat = materials.toon(LOFI_SUMMER_PALETTE.sunGold, {
      emissive: LOFI_SUMMER_PALETTE.lampWarm,
      emissiveIntensity: 0.28
    });

    const roofH = roofStyle === 'flat' ? Math.min(0.45, h * 0.1) : Math.min(2.2, Math.max(0.85, h * 0.24));
    const bodyH = Math.max(1.6, h - roofH);
    const plinthH = Math.min(0.48, bodyH * 0.14);

    // Stone plinth / foundation
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.12, plinthH, d + 0.12),
      materials.toon(LOFI_SUMMER_PALETTE.shadowSoft)
    );
    plinth.position.y = plinthH * 0.5;
    plinth.receiveShadow = true;
    group.add(plinth);

    // Main wall body
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, bodyH, d), wallMat);
    body.position.y = bodyH * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Multi-story cornice bands & windows
    const floors = opts.floors ?? Math.max(1, Math.min(4, Math.round(bodyH / 2.9)));
    const floorH = bodyH / floors;

    for (let f = 1; f < floors; f++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 0.14, d + 0.16), trimMat);
      band.position.y = f * floorH;
      group.add(band);
    }

    // Top cornice eaves band
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(w + 0.24, 0.18, d + 0.24), trimMat);
    topBand.position.y = bodyH - 0.05;
    group.add(topBand);

    // Ground-floor entrance door on +Z front facade
    const doorW = Math.min(1.15, w * 0.28);
    const doorH = Math.min(2.05, floorH * 0.78);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.18, doorH + 0.1, 0.12), frameMat);
    doorFrame.position.set(0, plinthH * 0.5 + doorH * 0.5, d * 0.5 + 0.02);
    group.add(doorFrame);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.14), trimMat);
    doorPanel.position.set(0, plinthH * 0.5 + doorH * 0.5, d * 0.5 + 0.03);
    group.add(doorPanel);

    // Framed windows distributed across floors (front +Z and back -Z)
    const colsFront = Math.max(1, Math.min(4, Math.floor((w - 0.8) / 1.8)));
    const winW = Math.min(0.88, (w / (colsFront + 1)) * 0.65);
    const winH = Math.min(1.05, floorH * 0.45);

    for (let f = 0; f < floors; f++) {
      const wy = f * floorH + floorH * 0.55;
      for (let c = 0; c < colsFront; c++) {
        const frac = colsFront === 1 ? 0 : c / (colsFront - 1) - 0.5;
        const wx = frac * (w - Math.max(1.2, winW * 1.9));
        // Skip center ground-floor slot where the doorway sits
        if (f === 0 && Math.abs(wx) < doorW * 0.85) continue;

        for (const zSign of [1, -1]) {
          const frame = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.14, winH + 0.14, 0.09), frameMat);
          frame.position.set(wx, wy, zSign * (d * 0.5 + 0.02));
          group.add(frame);

          const pane = new THREE.Mesh(new THREE.BoxGeometry(winW, winH, 0.11), windowGlowMat);
          pane.position.set(wx, wy, zSign * (d * 0.5 + 0.03));
          group.add(pane);

          const sill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.22, 0.08, 0.16), trimMat);
          sill.position.set(wx, wy - winH * 0.5 - 0.07, zSign * (d * 0.5 + 0.05));
          group.add(sill);
        }
      }
    }

    // Optional front shop/cafe awning
    if (opts.hasAwning !== false && w >= 2.6 && bodyH >= 2.6) {
      const awning = createAwning({
        width: Math.min(w * 0.68, 3.6),
        height: 0.62,
        depth: 0.95,
        color: awningColor,
        stripeColor: LOFI_SUMMER_PALETTE.linenWhite
      });
      awning.position.set(0, Math.min(floorH * 0.82, 2.35), d * 0.5 + 0.45);
      group.add(awning);
    }

    // Optional hanging signboard on upper front corner
    if (opts.hasSignboard && w >= 2.6) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.06, 0.06), materials.toon(LOFI_SUMMER_PALETTE.pencilOutline));
      bracket.position.set(w * 0.5 + 0.3, Math.min(bodyH - 0.45, floorH + 0.6), d * 0.32);
      group.add(bracket);

      const board = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.07), materials.toon(LOFI_SUMMER_PALETTE.butterYellow));
      board.position.set(w * 0.5 + 0.36, Math.min(bodyH - 0.72, floorH + 0.32), d * 0.32);
      group.add(board);
    }

    // Roof section
    if (roofStyle === 'flat') {
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, roofH, d + 0.16), materials.toon(roofColor));
      parapet.position.y = bodyH + roofH * 0.5;
      parapet.castShadow = true;
      parapet.receiveShadow = true;
      group.add(parapet);
    } else {
      const roof = createRoofSection({
        width: w,
        height: roofH,
        depth: d,
        roofColor,
        trimColor
      });
      roof.position.y = bodyH;
      group.add(roof);
    }

    return group;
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
    createVinylSundial,
    createBuildingFacade,
    createRoofSection,
    createAwning,
    createRailing,
    createSignpost
  };
}
