import * as THREE from 'three';
import { LOFI_SUMMER_PALETTE } from './palette';
import type {
  AssetToolkit,
  CanalRainSheetOptions,
  ChronoDualGateOptions,
  ChronoPendulumBridgeOptions,
  ChronoPrismStandOptions,
  ChronoWaterfallStairOptions,
  DumbwaiterHoistOptions,
  HarmonicAnchorPadOptions,
  HingedFacadePanelOptions,
  MasonryChaseTrackOptions,
  MaterialToolkit,
  MiterLockGateOptions,
  QuayDeckOptions,
  ResonanceBronzeBellOptions,
  SlidingFloorDrawerOptions,
  SluicePaddleWheelOptions,
  SonarPhaseBridgeOptions,
  TetherPulleyAnchorOptions,
  TimberPierOptions,
  UpdraftRibbonColumnOptions,
  WindDeflectorVaneOptions,
  WoodenCanalSkiffOptions
} from './types';

function createWireframeFreezeHalo(radius: number, height: number, color: number): THREE.Mesh {
  const halo = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color,
      wireframe: true,
      transparent: true,
      opacity: 0.72
    })
  );
  halo.visible = false;
  return halo;
}

export function createCustomAssetBuilders(
  materials: MaterialToolkit
): Pick<
  AssetToolkit,
  | 'createQuayDeck'
  | 'createTimberPier'
  | 'createMiterLockGate'
  | 'createSluicePaddleWheel'
  | 'createWoodenCanalSkiff'
  | 'createCanalRainSheet'
  | 'createHingedFacadePanel'
  | 'createSlidingFloorDrawer'
  | 'createDumbwaiterHoist'
  | 'createMasonryChaseTrack'
  | 'createChronoPendulumBridge'
  | 'createChronoWaterfallStair'
  | 'createChronoPrismStand'
  | 'createChronoDualGate'
  | 'createSonarPhaseBridge'
  | 'createHarmonicAnchorPad'
  | 'createResonanceBronzeBell'
  | 'createTetherPulleyAnchor'
  | 'createWindDeflectorVane'
  | 'createUpdraftRibbonColumn'
> {
  const createQuayDeck = (opts: QuayDeckOptions): THREE.Group => {
    const w = Math.max(0.4, opts.width);
    const h = Math.max(0.08, opts.height);
    const d = Math.max(0.4, opts.depth);
    const style = opts.style ?? (h >= 0.6 ? 'quay' : 'plaza');
    const bodyColor = opts.color ?? (style === 'quay' ? 0x7b8894 : LOFI_SUMMER_PALETTE.wallCream);
    const copingColor = opts.copingColor ?? (style === 'paver' ? 0x9aa6b2 : 0xc8c4b8);

    const group = new THREE.Group();
    const bodyMat = materials.toon(bodyColor, { surface: 'stone' });
    const copingMat = materials.toon(copingColor, { surface: 'stone' });

    const copingH = Math.min(style === 'quay' ? 0.16 : 0.06, h * 0.4);
    const bodyH = Math.max(0.04, h - copingH);

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, bodyH, d), bodyMat);
    body.position.y = bodyH * 0.5;
    body.castShadow = style === 'quay';
    body.receiveShadow = true;
    group.add(body);

    const overhang = style === 'quay' ? 0.08 : 0.04;
    const coping = new THREE.Mesh(
      new THREE.BoxGeometry(w + overhang, copingH, d + overhang),
      copingMat
    );
    coping.position.y = bodyH + copingH * 0.5;
    coping.receiveShadow = true;
    group.add(coping);

    if (style === 'quay' && opts.wetBandColor !== undefined) {
      const wetH = Math.min(0.48, bodyH * 0.45);
      const wetBand = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.06, wetH, d + 0.06),
        materials.toon(opts.wetBandColor)
      );
      wetBand.position.y = Math.min(bodyH - wetH * 0.5, Math.max(wetH * 0.5, h * 0.35));
      group.add(wetBand);
    } else {
      // Subtle masonry border kerb / joint relief on walkable plaza & paver decks
      const trimMat = materials.toon(
        style === 'paver' ? 0x7b8894 : LOFI_SUMMER_PALETTE.shadowSoft,
        { surface: 'stone' }
      );
      const rimThickness = 0.08;
      const rimH = 0.014;
      const northRim = new THREE.Mesh(new THREE.BoxGeometry(w, rimH, rimThickness), trimMat);
      northRim.position.set(0, h + rimH * 0.4, -d * 0.5 + rimThickness * 0.5);
      const southRim = new THREE.Mesh(new THREE.BoxGeometry(w, rimH, rimThickness), trimMat);
      southRim.position.set(0, h + rimH * 0.4, d * 0.5 - rimThickness * 0.5);
      northRim.receiveShadow = true;
      southRim.receiveShadow = true;
      group.add(northRim, southRim);
    }

    return group;
  };

  const createTimberPier = (opts: TimberPierOptions): THREE.Group => {
    const w = Math.max(0.6, opts.width);
    const h = Math.max(0.12, opts.height);
    const d = Math.max(0.6, opts.depth);
    const plankColor = opts.plankColor ?? LOFI_SUMMER_PALETTE.oakWarm;
    const beamColor = opts.beamColor ?? LOFI_SUMMER_PALETTE.woodAccent;
    const postColor = opts.postColor ?? 0x5c402c;

    const group = new THREE.Group();
    const plankMat = materials.toon(plankColor, { surface: 'timber' });
    const beamMat = materials.toon(beamColor, { surface: 'timber' });
    const postMat = materials.toon(postColor);

    const beamH = Math.max(0.06, h * 0.58);
    const plankH = Math.max(0.04, h - beamH);

    // Twin longitudinal stringer beams
    for (const sx of [-w * 0.36, w * 0.36]) {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.14, beamH, d * 0.96), beamMat);
      stringer.position.set(sx, beamH * 0.5, 0);
      stringer.castShadow = true;
      stringer.receiveShadow = true;
      group.add(stringer);
    }

    // Spaced timber deck planks
    const plankCount = Math.max(3, Math.min(18, Math.round(d / 0.42)));
    const pitch = d / plankCount;
    const plankD = Math.max(0.12, pitch * 0.86);
    for (let i = 0; i < plankCount; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(w, plankH, plankD), plankMat);
      plank.position.set(0, beamH + plankH * 0.5, -d * 0.5 + pitch * (i + 0.5));
      plank.receiveShadow = true;
      group.add(plank);
    }

    // Low side edge curbs
    for (const sx of [-w * 0.47, w * 0.47]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, d * 0.98), beamMat);
      curb.position.set(sx, h + 0.025, 0);
      group.add(curb);
    }

    // 4 short mooring corner pilings
    const postH = h + 0.16;
    for (const sx of [-w * 0.44, w * 0.44]) {
      for (const sz of [-d * 0.44, d * 0.44]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, postH, 8), postMat);
        post.position.set(sx, postH * 0.5, sz);
        post.castShadow = true;
        group.add(post);
      }
    }

    return group;
  };

  // --- D14: Rain Canal Locks ---

  const createMiterLockGate = (opts: MiterLockGateOptions = {}) => {
    const halfWidth = opts.halfWidth ?? 3.2;
    const leafHeight = opts.leafHeight ?? 3.9;
    const leafThickness = opts.leafThickness ?? 0.26;
    const initialOpen = opts.initialOpen ?? false;
    const statusPostY = opts.statusPostY ?? 3.8;

    const group = new THREE.Group();
    const leafLength = halfWidth + 0.16;
    const oakMat = materials.toon(opts.oakColor ?? 0x6e4f37, { surface: 'timber' });
    const ironMat = materials.matte(opts.ironColor ?? 0x3b424c);
    const beamMat = materials.toon(opts.beamColor ?? 0x9c6e46, { surface: 'timber' });

    const buildLeaf = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(side * halfWidth, 0, 0);

      const inwardDir = -side;
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(leafLength, leafHeight, leafThickness),
        oakMat
      );
      body.position.set(inwardDir * (leafLength * 0.5), leafHeight * 0.5, 0);
      body.castShadow = true;
      body.receiveShadow = true;
      pivot.add(body);

      for (const strapRatio of [0.22, 0.51, 0.81]) {
        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(leafLength + 0.04, 0.14, leafThickness + 0.06),
          ironMat
        );
        strap.position.set(inwardDir * (leafLength * 0.5), leafHeight * strapRatio, 0);
        pivot.add(strap);
      }

      const balanceBeam = new THREE.Mesh(
        new THREE.BoxGeometry(leafLength + 1.35, 0.22, 0.22),
        beamMat
      );
      balanceBeam.position.set(inwardDir * (leafLength * 0.35), leafHeight + 0.14, 0);
      balanceBeam.castShadow = true;
      pivot.add(balanceBeam);

      const heelPost = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.24, leafHeight + 0.45, 10),
        ironMat
      );
      heelPost.position.set(0, (leafHeight + 0.45) * 0.5, 0);
      pivot.add(heelPost);

      return pivot;
    };

    const leftPivot = buildLeaf(-1);
    const rightPivot = buildLeaf(1);
    group.add(leftPivot, rightPivot);

    const statusPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.9, 8), ironMat);
    statusPost.position.set(-halfWidth - 0.55, statusPostY + 0.45, 0);
    const statusMat = materials.glow(opts.statusColor ?? 0x74c99b, 1.0);
    const statusOrb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), statusMat);
    statusOrb.position.set(-halfWidth - 0.55, statusPostY + 1.0, 0);
    group.add(statusPost, statusOrb);

    const initialAngle = initialOpen ? 1.38 : 0.3;
    leftPivot.rotation.y = initialAngle;
    rightPivot.rotation.y = -initialAngle;

    return {
      group,
      leftPivot,
      rightPivot,
      statusMat,
      currentAngle: initialAngle
    };
  };

  const createSluicePaddleWheel = (opts: SluicePaddleWheelOptions = {}) => {
    const group = new THREE.Group();

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.85, 1.15),
      materials.toon(opts.plinthColor ?? 0x9aa6b2, { surface: 'stone' })
    );
    plinth.position.y = 0.425;
    plinth.castShadow = true;
    plinth.receiveShadow = true;

    const ironMat = materials.matte(opts.ironColor ?? 0x3b424c);
    const gearBox = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.62, 0.55), ironMat);
    gearBox.position.y = 1.12;
    gearBox.castShadow = true;

    const rackStem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.55, 8), ironMat);
    rackStem.position.y = 0.95;

    const brassMat = materials.toon(opts.brassColor ?? 0xd4a854);
    const wheel = new THREE.Group();
    wheel.position.set(0.36, 1.18, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.05, 8, 18), brassMat);
    rim.rotation.y = Math.PI / 2;
    wheel.add(rim);

    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6), brassMat);
      spoke.rotation.x = (i * Math.PI) / 4;
      wheel.add(spoke);
    }

    const indicatorMat = materials.glow(opts.indicatorColor ?? 0xd96b5c, 0.6);
    const indicatorRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.05, 8, 22), indicatorMat);
    indicatorRing.rotation.x = Math.PI / 2;
    indicatorRing.position.y = 0.06;

    group.add(plinth, gearBox, rackStem, wheel, indicatorRing);
    return { group, wheel, indicatorMat };
  };

  const createWoodenCanalSkiff = (opts: WoodenCanalSkiffOptions = {}) => {
    const group = new THREE.Group();
    const hullMat = materials.toon(opts.hullColor ?? 0x9c6e46, { surface: 'timber' });
    const trimMat = materials.toon(opts.trimColor ?? 0x6e4f37, { surface: 'timber' });
    const ironMat = materials.matte(opts.ironColor ?? 0x3b424c);

    const keelDeck = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.16, 3.2), hullMat);
    keelDeck.position.y = 0.12;
    keelDeck.castShadow = true;
    keelDeck.receiveShadow = true;
    group.add(keelDeck);

    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.86, 1.05, 4), hullMat);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.scale.set(1.05, 1, 0.45);
    bow.position.set(0, 0.28, -2.05);
    bow.castShadow = true;

    const stern = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.48, 0.22), trimMat);
    stern.position.set(0, 0.34, 1.66);
    stern.castShadow = true;

    for (const sx of [-0.74, 0.74]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.46, 3.35), hullMat);
      side.position.set(sx, 0.34, 0);
      side.castShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 3.4), trimMat);
      cap.position.set(sx, 0.59, 0);
      group.add(side, cap);
    }

    for (const tz of [-0.75, 0.45]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.08, 0.42), trimMat);
      seat.position.set(0, 0.38, tz);
      group.add(seat);
    }

    const lanternPost = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.55, 8), ironMat);
    lanternPost.position.set(0, 0.65, -1.78);
    const bowLanternMat = materials.glow(opts.lanternColor ?? 0xffc978, 1.25);
    const lanternGlass = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), bowLanternMat);
    lanternGlass.position.set(0, 0.94, -1.78);

    const buildOar = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.78, 0.56, -0.15);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.85, 6), trimMat);
      shaft.rotation.z = side * (Math.PI / 2 - 0.25);
      shaft.position.set(side * 0.62, -0.16, 0);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.16), hullMat);
      blade.position.set(side * 1.48, -0.38, 0);
      blade.rotation.z = side * -0.25;
      pivot.add(shaft, blade);
      return pivot;
    };

    const leftOar = buildOar(-1);
    const rightOar = buildOar(1);

    group.add(bow, stern, lanternPost, lanternGlass, leftOar, rightOar);
    return { group, leftOar, rightOar, bowLanternMat };
  };

  const createCanalRainSheet = (opts: CanalRainSheetOptions = {}) => {
    const width = opts.width ?? 28;
    const height = opts.height ?? 12;
    const depth = opts.depth ?? 44;
    const count = opts.count ?? 90;
    const slantRad = opts.slantRad ?? 0.09;

    const group = new THREE.Group();
    const streaks: Array<{ mesh: THREE.Mesh; speed: number; minY: number; maxY: number }> = [];
    const streakGeo = new THREE.BoxGeometry(0.025, 0.95, 0.025);
    const streakMat = new THREE.MeshBasicMaterial({
      color: opts.streakColor ?? 0xcbe0ee,
      transparent: true,
      opacity: 0.32,
      depthWrite: false
    });

    for (let i = 0; i < count; i++) {
      const h1 = ((i * 73 + 19) % 100) / 100;
      const h2 = ((i * 41 + 37) % 100) / 100;
      const h3 = ((i * 29 + 11) % 100) / 100;
      const mesh = new THREE.Mesh(streakGeo, streakMat);
      mesh.position.set(
        -width * 0.5 + h1 * width,
        2 + h3 * height,
        -depth * 0.545 + h2 * depth
      );
      mesh.rotation.z = slantRad;
      group.add(mesh);
      streaks.push({
        mesh,
        speed: 9.5 + (i % 5) * 1.1,
        minY: 0.4,
        maxY: height + 2.5
      });
    }

    return { group, streaks };
  };

  // --- D17: Cutaway Atelier ---

  const createHingedFacadePanel = (opts: HingedFacadePanelOptions = {}) => {
    const side = opts.side ?? -1;
    const w = opts.width ?? 4.0;
    const h = opts.height ?? 6.0;
    const d = opts.depth ?? 0.36;
    const centered = opts.centered ?? false;

    const group = new THREE.Group();
    const plasterMat = materials.toon(opts.wallColor ?? 0xf5ede0, { surface: 'plaster' });
    const stoneMat = materials.toon(opts.trimColor ?? 0xc8c0b4, { surface: 'stone' });
    const oakMat = materials.toon(opts.timberColor ?? 0x9a6b43, { surface: 'timber' });
    const ironMat = materials.toon(opts.ironColor ?? 0x3b3e4a);
    const brassMat = materials.toon(opts.brassColor ?? 0xdca846);
    const glassMat = materials.glass(opts.glassColor ?? 0x9fd0ee, 0.36);

    const offsetX = centered ? 0 : side === -1 ? w * 0.5 : -w * 0.5;
    const hingeX = centered ? (side === -1 ? -w * 0.5 : w * 0.5) : 0;
    const strapSign = side === -1 ? 1 : -1;

    const slab = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h - 0.04, d - 0.02), plasterMat);
    slab.position.set(offsetX, h * 0.5, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    group.add(slab);

    for (const cy of [0.16, h * 0.5, h - 0.12]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d + 0.08), stoneMat);
      trim.position.set(offsetX, cy, 0.02);
      group.add(trim);
    }

    const winW = Math.min(1.7, w * 0.44);
    const winH = Math.min(1.85, h * 0.32);
    for (const wy of [h * 0.26, h * 0.76]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(winW, winH, d + 0.04), oakMat);
      frame.position.set(offsetX, wy, 0.02);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(winW * 0.84, winH * 0.84, d + 0.06), glassMat);
      pane.position.set(offsetX, wy, 0.03);
      const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH * 0.86, d + 0.08), oakMat);
      mullionV.position.set(offsetX, wy, 0.03);
      const mullionH = new THREE.Mesh(new THREE.BoxGeometry(winW * 0.86, 0.08, d + 0.08), oakMat);
      mullionH.position.set(offsetX, wy, 0.03);
      group.add(frame, pane, mullionV, mullionH);
    }

    for (const hy of [h * 0.14, h * 0.5, h * 0.86]) {
      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 10), ironMat);
      knuckle.position.set(hingeX, hy, d * 0.55);
      const strap = new THREE.Mesh(new THREE.BoxGeometry(Math.min(1.25, w * 0.32), 0.14, 0.07), ironMat);
      strap.position.set(hingeX + strapSign * Math.min(0.62, w * 0.16), hy, d * 0.58);
      group.add(knuckle, strap);
    }

    let latchGroup: THREE.Group | undefined;
    let latchLever: THREE.Mesh | undefined;
    let latchGlowMat: THREE.MeshStandardMaterial | undefined;
    if (opts.hasLatch) {
      latchGroup = new THREE.Group();
      const latchX = centered ? w * 0.43 * strapSign : (w - 0.28) * strapSign;
      latchGroup.position.set(latchX, 1.38, d * 0.72);
      const latchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.62, 0.08), brassMat);
      latchLever = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.16), brassMat);
      latchLever.position.set(-0.08 * strapSign, 0, 0.08);
      latchGlowMat = materials.glow(opts.alertColor ?? 0xf2a154, 1.0);
      const latchIndicator = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), latchGlowMat);
      latchIndicator.position.set(0, 0.24, 0.08);
      latchGroup.add(latchPlate, latchLever, latchIndicator);
      group.add(latchGroup);
    }

    return { group, latchGroup, latchLever, latchGlowMat };
  };

  const createSlidingFloorDrawer = (opts: SlidingFloorDrawerOptions = {}): THREE.Group => {
    const w = opts.width ?? 6.0;
    const h = opts.height ?? 0.24;
    const d = opts.depth ?? 4.0;
    const topAligned = opts.topAligned ?? false;

    const group = new THREE.Group();
    const yShift = topAligned ? 0 : h;

    const floorboardsMat = materials.toon(opts.floorColor ?? 0xc89d6c, { surface: 'timber' });
    const oakTimberMat = materials.toon(opts.joistColor ?? 0x9a6b43, { surface: 'timber' });
    const darkTimberMat = materials.toon(opts.fasciaColor ?? 0x6b472b, { surface: 'timber' });
    const brassMat = materials.toon(opts.brassColor ?? 0xdca846);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, h, d - 0.04), floorboardsMat);
    deck.position.set(0, yShift - h * 0.5, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    const joistCount = Math.max(3, Math.round(w / 1.2));
    for (let i = 0; i < joistCount; i++) {
      const t = joistCount === 1 ? 0 : i / (joistCount - 1) - 0.5;
      const joist = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, d - 0.12), oakTimberMat);
      joist.position.set(t * (w - 1.2), yShift - h - 0.06, 0);
      group.add(joist);
    }

    const frontBoard = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.42, 0.14), darkTimberMat);
    frontBoard.position.set(0, yShift - 0.16, d * 0.5 - 0.02);
    group.add(frontBoard);

    for (const hx of [-w * 0.23, w * 0.23]) {
      const pullBar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.14), brassMat);
      pullBar.position.set(hx, yShift - 0.12, d * 0.5 + 0.1);
      group.add(pullBar);
    }

    for (const sx of [-(w * 0.5 - 0.12), w * 0.5 - 0.12]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, d - 0.2), brassMat);
      curb.position.set(sx, yShift + 0.11, 0);
      group.add(curb);
    }

    return group;
  };

  const createDumbwaiterHoist = (opts: DumbwaiterHoistOptions = {}) => {
    const group = new THREE.Group();
    const oakMat = materials.toon(opts.timberColor ?? 0x9a6b43, { surface: 'timber' });
    const brassMat = materials.toon(opts.brassColor ?? 0xdca846);
    const ironMat = materials.toon(opts.ironColor ?? 0x3b3e4a);

    const carriageFrame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.15, 0.96), oakMat);
    carriageFrame.castShadow = true;
    const brassChute = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.28, 1.35, 12, 1, true),
      brassMat
    );
    brassChute.rotation.z = opts.initialChuteAngle ?? 0.42;

    const hoistCable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 6), ironMat);
    hoistCable.position.set(0, 2.2, 0);

    const hoistGlowMat = materials.glow(opts.alertColor ?? 0xf2a154, 1.0);
    const hoistBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.04, 8, 16), hoistGlowMat);
    hoistBeacon.position.set(0, 0, 0.54);

    group.add(carriageFrame, brassChute, hoistCable, hoistBeacon);
    return { group, brassChute, hoistGlowMat };
  };

  const createMasonryChaseTrack = (opts: MasonryChaseTrackOptions = {}) => {
    const h = opts.height ?? 9.0;
    const group = new THREE.Group();
    const stoneMat = materials.toon(opts.stoneColor ?? 0xc8c0b4, { surface: 'stone' });
    const darkMat = materials.toon(opts.darkStoneColor ?? 0x8e8880, { surface: 'stone' });
    const brassMat = materials.toon(opts.brassColor ?? 0xdca846);
    const ironMat = materials.toon(opts.ironColor ?? 0x3b3e4a);
    const glassMat = materials.glass(opts.glassColor ?? 0x9fd0ee, 0.36);

    for (const sx of [-0.72, 0.72]) {
      const chaseWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, h, 1.3), stoneMat);
      chaseWall.position.set(sx, h * 0.5, 0);
      chaseWall.castShadow = true;
      chaseWall.receiveShadow = true;
      group.add(chaseWall);
    }

    const chaseBack = new THREE.Mesh(new THREE.BoxGeometry(1.72, h, 0.26), darkMat);
    chaseBack.position.set(0, h * 0.5, -0.58);
    group.add(chaseBack);

    for (const rx of [-0.26, 0.26]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, h - 0.2, 8), brassMat);
      rail.position.set(rx, h * 0.5 - 0.1, 0.05);
      group.add(rail);
    }

    for (const paneY of [1.45, Math.max(3.8, h - 1.55)]) {
      const glassPane = new THREE.Mesh(new THREE.BoxGeometry(1.22, 2.2, 0.06), glassMat);
      glassPane.position.set(0, paneY, 0.62);
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 0.14), ironMat);
      topBar.position.set(0, paneY + 1.12, 0.62);
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.12, 0.14), ironMat);
      botBar.position.set(0, paneY - 1.12, 0.62);
      group.add(glassPane, topBar, botBar);
    }

    const chaseBeaconMat = materials.glow(opts.alertColor ?? 0xf2a154, 1.0);
    const chaseBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 8, 20), chaseBeaconMat);
    chaseBeacon.position.set(0, 1.35, 0.72);
    group.add(chaseBeacon);

    return { group, chaseBeacon, chaseBeaconMat };
  };

  // --- D20: Chrono-Flashlight ---

  const createChronoPendulumBridge = (opts: ChronoPendulumBridgeOptions = {}) => {
    const armLength = opts.armLength ?? 7.2;
    const deckW = opts.deckWidth ?? 3.4;
    const deckD = opts.deckDepth ?? 2.6;
    const brassMat = materials.matte(opts.brassColor ?? 0xcfa24a);
    const oakMat = materials.toon(opts.oakColor ?? 0x8f623d, { surface: 'timber' });

    const group = new THREE.Group();
    const pivot = new THREE.Group();
    if (opts.grounded) {
      pivot.position.y = armLength + 0.4;
    }
    group.add(pivot);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, armLength, 10), brassMat);
    arm.position.set(0, -armLength * 0.5, 0);
    pivot.add(arm);

    const deck = new THREE.Group();
    deck.position.set(0, -armLength, 0);
    pivot.add(deck);

    const plate = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.35, deckD), oakMat);
    plate.castShadow = true;
    plate.receiveShadow = true;
    deck.add(plate);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(Math.min(deckW, deckD) * 0.54, 0.1, 8, 20),
      brassMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.25;
    deck.add(ring);

    const halo = createWireframeFreezeHalo(2.0, 2.0, opts.haloColor ?? 0xffe08a);
    halo.position.y = 0.8;
    deck.add(halo);

    return { group, pivot, deck, halo };
  };

  const createChronoWaterfallStair = (opts: ChronoWaterfallStairOptions = {}) => {
    const width = opts.width ?? 2.8;
    const height = opts.height ?? 3.0;
    const depth = opts.depth ?? 6.0;
    const stepCount = opts.stepCount ?? 6;

    const group = new THREE.Group();
    const waterMat = materials.toon(opts.waterColor ?? 0x52a6c9, {
      transparent: true,
      opacity: 0.72,
      emissive: opts.emissiveColor ?? 0x2a6a8a,
      emissiveIntensity: 0.35
    });

    const stepH = height / stepCount;
    const stepD = depth / stepCount;
    const steps: THREE.Mesh[] = [];
    for (let i = 0; i < stepCount; i++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(width, stepH * 0.96, stepD + 0.05), waterMat);
      step.position.set(0, stepH * 0.5 + i * stepH, depth * 0.5 - stepD * (i + 0.5));
      step.castShadow = true;
      step.receiveShadow = true;
      group.add(step);
      steps.push(step);
    }

    const halo = createWireframeFreezeHalo(Math.max(width, 2.3) * 0.82, height * 1.2, opts.haloColor ?? 0xffe08a);
    halo.position.set(0, height * 0.6, 0);
    group.add(halo);

    return { group, steps, waterMat, halo };
  };

  const createChronoPrismStand = (opts: ChronoPrismStandOptions = {}) => {
    const group = new THREE.Group();
    const stoneMat = materials.matte(opts.stoneColor ?? 0xe6dcc9, { surface: 'stone' });
    const crystalMat = materials.glass(opts.crystalColor ?? 0xd8f5ff, 0.82);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.85, 1.2, 8), stoneMat);
    plinth.position.y = 0.6;
    plinth.castShadow = true;
    group.add(plinth);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.05, 8, 18), materials.matte(0xcfa24a));
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.22;
    group.add(collar);

    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), crystalMat);
    crystal.position.y = 1.75;
    group.add(crystal);

    const halo = createWireframeFreezeHalo(1.15, 2.2, opts.haloColor ?? 0xffe08a);
    halo.position.y = 1.3;
    group.add(halo);

    return { group, crystal, halo };
  };

  const createChronoDualGate = (opts: ChronoDualGateOptions = {}) => {
    const width = opts.width ?? 4.0;
    const height = opts.height ?? 3.8;
    const depth = opts.depth ?? 0.9;
    const hasLintel = opts.hasLintel ?? false;

    const group = new THREE.Group();
    const stoneMat = materials.matte(opts.stoneColor ?? 0xe6dcc9, { surface: 'stone' });
    const ironMat = materials.matte(opts.ironColor ?? 0x3b424d);

    const pierW = hasLintel ? Math.min(1.1, width * 0.2) : Math.min(0.7, width * 0.18);
    const pierX = width * 0.5 - pierW * 0.5;
    for (const s of [-pierX, pierX]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(pierW, height, depth), stoneMat);
      pier.position.set(s, height * 0.5, 0);
      pier.castShadow = true;
      group.add(pier);
    }

    if (hasLintel) {
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, 0.9, depth + 0.1), stoneMat);
      lintel.position.set(0, height + 0.2, 0);
      group.add(lintel);
    }

    const leafW = Math.max(1.2, width - pierW * 2 - 0.1);
    const leafH = hasLintel ? height - 1.0 : height - 0.6;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, Math.min(0.45, depth * 0.4)), ironMat);
    leaf.position.set(0, leafH * 0.5, 0);
    leaf.castShadow = true;
    group.add(leaf);

    const sealMat = materials.glow(opts.sealColor ?? 0xd96b5c, 1.05);
    const seal = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), sealMat);
    seal.position.set(0, hasLintel ? height + 0.2 : height + 0.1, depth * 0.58);
    group.add(seal);

    const halo = createWireframeFreezeHalo(width * 0.46, height * 0.95, opts.haloColor ?? 0xffe08a);
    halo.position.set(0, height * 0.5, 0);
    group.add(halo);

    return { group, leaf, seal, sealMat, halo };
  };

  // --- D21: Echo-Resonance ---

  const createSonarPhaseBridge = (opts: SonarPhaseBridgeOptions = {}) => {
    const width = opts.width ?? 2.6;
    const height = opts.height ?? 3.0;
    const depth = opts.depth ?? 6.0;
    const isStairs = opts.isStairs ?? false;
    const baseColor = opts.baseColor ?? 0x6fb3e0;
    const slatCount = opts.slatCount ?? 6;

    const group = new THREE.Group();
    const slatsMat = materials.glow(baseColor, 0.65);
    slatsMat.transparent = true;
    slatsMat.opacity = 0.14;

    const stepZ = depth / slatCount;
    const stepY = height / slatCount;
    for (let i = 0; i < slatCount; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(width, 0.24, stepZ * 0.85), slatsMat);
      const lz = depth * 0.5 - stepZ * (i + 0.5);
      const ly = isStairs ? stepY * 0.5 + i * stepY : -0.12;
      slat.position.set(0, ly, lz);
      group.add(slat);
    }

    const timerBarMat = materials.glow(baseColor, 1.1);
    const timerBar = new THREE.Mesh(new THREE.BoxGeometry(width - 0.2, 0.1, 0.18), timerBarMat);
    timerBar.position.set(0, isStairs ? height * 0.6 : 0.2, 0);
    timerBar.visible = false;
    group.add(timerBar);

    return { group, slatsMat, timerBar, timerBarMat };
  };

  const createHarmonicAnchorPad = (opts: HarmonicAnchorPadOptions = {}) => {
    const radius = opts.radius ?? 1.1;
    const group = new THREE.Group();
    const stoneMat = materials.matte(opts.stoneColor ?? 0xe9e2d6, { surface: 'stone' });

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.09, 0.16, 16), stoneMat);
    disc.position.y = 0.08;
    disc.receiveShadow = true;
    group.add(disc);

    const ringMat = materials.glow(opts.ringColor ?? 0x6fb3e0, 0.9);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.84, 0.07, 8, 24), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.18;
    group.add(ring);

    return { group, ringMat };
  };

  const createResonanceBronzeBell = (opts: ResonanceBronzeBellOptions = {}) => {
    const height = opts.height ?? 3.4;
    const group = new THREE.Group();
    const stoneMat = materials.matte(opts.stoneColor ?? 0xe9e2d6, { surface: 'stone' });
    const brassMat = materials.matte(opts.brassColor ?? 0xd4a854);
    const bronzeMat = materials.matte(opts.bronzeColor ?? 0x9a713c);

    for (const s of [-0.95, 0.95]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, height, 8), stoneMat);
      post.position.set(s, height * 0.5, 0);
      post.castShadow = true;
      group.add(post);
    }

    const bellBeam = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.24, 0.34), brassMat);
    bellBeam.position.set(0, height - 0.05, 0);
    group.add(bellBeam);

    const bellBody = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.72, 1.15, 16), bronzeMat);
    bellBody.position.set(0, height - 0.85, 0);
    bellBody.castShadow = true;
    group.add(bellBody);

    const bellArcMat = materials.glow(opts.arcColor ?? 0xf2a65a, 1.2);
    const bellArc = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.06, 8, 24), bellArcMat);
    bellArc.rotation.x = Math.PI / 2;
    bellArc.position.set(0, height - 1.4, 0);
    bellArc.visible = false;
    group.add(bellArc);

    return { group, bellBody, bellArc, bellArcMat };
  };

  // --- D23: Tether & Gust ---

  const createTetherPulleyAnchor = (opts: TetherPulleyAnchorOptions = {}) => {
    const group = new THREE.Group();
    const stoneMat = materials.toon(opts.stoneColor ?? LOFI_SUMMER_PALETTE.wallCream, { surface: 'stone' });
    const brassMat = materials.toon(opts.brassColor ?? 0xd4a448);
    const woodMat = materials.toon(opts.woodColor ?? 0x9b6b43, { surface: 'timber' });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.72, 0.78, 8), stoneMat);
    base.position.y = 0.39;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.95, 0.24), woodMat);
    post.position.y = 1.18;
    post.castShadow = true;
    group.add(post);

    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.08, 8, 16), brassMat);
    wheel.position.set(0, 1.48, 0);
    wheel.castShadow = true;
    group.add(wheel);

    const haloMat = materials.glow(opts.accentColor ?? 0x62e5f5, 0.85);
    haloMat.side = THREE.DoubleSide;
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.86, 20), haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.06;
    group.add(halo);

    return { group, wheel, halo, haloMat };
  };

  const createWindDeflectorVane = (opts: WindDeflectorVaneOptions = {}) => {
    const group = new THREE.Group();
    const stoneMat = materials.toon(opts.stoneColor ?? LOFI_SUMMER_PALETTE.wallCream, { surface: 'stone' });
    const woodMat = materials.toon(opts.woodColor ?? 0x9b6b43, { surface: 'timber' });
    const sailMat = materials.toon(opts.sailColor ?? 0xfbf6ec);
    const trimMat = materials.toon(opts.trimColor ?? 0xf07b6d);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.92, 0.55, 8), stoneMat);
    plinth.position.y = 0.275;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    const ringMat = materials.glow(opts.ringColor ?? 0x62e5f5, 0.75);
    ringMat.side = THREE.DoubleSide;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.14, 24), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    group.add(ring);

    const pivot = new THREE.Group();
    pivot.position.y = 0.55;

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.75, 8), woodMat);
    mast.position.y = 1.375;
    mast.castShadow = true;
    pivot.add(mast);

    const sail = new THREE.Mesh(new THREE.BoxGeometry(1.95, 2.1, 0.14), sailMat);
    sail.position.set(0, 1.72, 0);
    sail.castShadow = true;
    pivot.add(sail);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.28, 0.16), trimMat);
    stripe.position.set(0, 1.72, 0);
    pivot.add(stripe);

    const pointer = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.65, 6), materials.toon(opts.brassColor ?? 0xd4a448));
    pointer.rotation.x = -Math.PI / 2;
    pointer.position.set(0, 2.85, -0.35);
    pivot.add(pointer);

    group.add(pivot);
    return { group, pivot, ringMat };
  };

  const createUpdraftRibbonColumn = (opts: UpdraftRibbonColumnOptions = {}) => {
    const height = opts.height ?? 5.6;
    const radius = opts.radius ?? 1.6;
    const glowColor = opts.glowColor ?? 0x9ef5ff;
    const cyanColor = opts.cyanColor ?? 0x62e5f5;
    const moteColor = opts.moteColor ?? 0xfbf6ec;

    const group = new THREE.Group();
    const ribbonMat = materials.toon(glowColor, {
      transparent: true,
      opacity: 0.42,
      emissive: cyanColor,
      emissiveIntensity: 0.65
    });
    ribbonMat.side = THREE.DoubleSide;

    const coreMat = materials.glow(glowColor, 0.85);
    coreMat.transparent = true;
    coreMat.opacity = 0.16;

    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.45, radius * 0.62, height, 12, 1, true),
      coreMat
    );
    core.position.y = height * 0.5;
    group.add(core);

    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const torus = new THREE.Mesh(
        new THREE.TorusGeometry(radius * (0.48 + (i % 2) * 0.16), 0.06, 6, 20),
        ribbonMat
      );
      torus.rotation.x = Math.PI / 2 + (i % 2 === 0 ? 0.14 : -0.14);
      torus.position.y = (i / 4) * height;
      group.add(torus);
      rings.push(torus);
    }

    const moteMat = materials.glow(moteColor, 1.1);
    const motes: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const mote = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), moteMat);
      group.add(mote);
      motes.push(mote);
    }

    group.visible = opts.initiallyVisible ?? false;

    const setActive = (active: boolean, elapsed: number) => {
      group.visible = active;
      if (!active) return;
      for (let i = 0; i < rings.length; i++) {
        const phase = ((elapsed * 0.72 + i / rings.length) % 1 + 1) % 1;
        rings[i].position.y = phase * height;
        rings[i].rotation.z = elapsed * (1.8 + i * 0.35);
        const scale = 0.82 + Math.sin(phase * Math.PI) * 0.28;
        rings[i].scale.set(scale, scale, 1);
      }
      for (let i = 0; i < motes.length; i++) {
        const phase = ((elapsed * 0.95 + i / motes.length) % 1 + 1) % 1;
        const angle = elapsed * 2.2 + i * 1.1;
        motes[i].position.set(
          Math.cos(angle) * radius * 0.42,
          phase * height,
          Math.sin(angle) * radius * 0.42
        );
        motes[i].rotation.y = elapsed * 3.0;
      }
    };

    return { group, rings, motes, setActive };
  };

  return {
    createQuayDeck,
    createTimberPier,
    createMiterLockGate,
    createSluicePaddleWheel,
    createWoodenCanalSkiff,
    createCanalRainSheet,
    createHingedFacadePanel,
    createSlidingFloorDrawer,
    createDumbwaiterHoist,
    createMasonryChaseTrack,
    createChronoPendulumBridge,
    createChronoWaterfallStair,
    createChronoPrismStand,
    createChronoDualGate,
    createSonarPhaseBridge,
    createHarmonicAnchorPad,
    createResonanceBronzeBell,
    createTetherPulleyAnchor,
    createWindDeflectorVane,
    createUpdraftRibbonColumn
  };
}
