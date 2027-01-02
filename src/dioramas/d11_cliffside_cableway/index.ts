import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import { CompanionWaypointRouter } from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import type {
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const CLIFF_COLORS = {
  cliffStone: 0x8b867d,
  cliffDarkStone: 0x6c675e,
  terracePlaster: 0xe9dfd0,
  terraceWarm: 0xf4e8d4,
  seaBlue: 0x2f7ea6,
  cableSteel: 0x3b4856,
  pylonSteel: 0x4b5c6e,
  timberDeck: 0x9c6f47,
  gondolaCoral: 0xe87a5d,
  gondolaMint: 0x62b8a3,
  gondolaGold: 0xf0be54,
  roofTerracotta: 0xd16d52,
  roofSlate: 0x5c7388,
  awningBlue: 0x4f92b8,
  signalCyan: 0x7de8ff,
  signalReady: 0x5ce0a8,
  signalAmber: 0xf4b64c
} as const;

const CABLE_SUBDIVISIONS = 20;
const SLACK_SAG = 2.1;
const TAUT_SAG = 0.32;
const TENSION_RAMP_RATE = 0.9;
const CABLE_HANGER_HEIGHT = 2.85;
const STATION_DWELL_SEC = 3.0;
const TRIP_DURATION_SEC = 4.8;

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 18 || z > 42 || z < -58) return -0.8;
  // Tier 3 Summit Gazebo (Y = 18, z <= -40)
  if (z <= -40) return 18.0;
  // Stairway 3 (-40 < z < -30)
  if (z < -30 && z > -40) {
    return 12.0 + THREE.MathUtils.clamp((-30 - z) / 10, 0, 1) * 6.0;
  }
  // Tier 2 Music Harbor Bandstand (Y = 12, -30 <= z <= -14)
  if (z <= -14 && z >= -30) return 12.0;
  // Stairway 2 (-14 < z < -4)
  if (z < -4 && z > -14) {
    return 6.0 + THREE.MathUtils.clamp((-4 - z) / 10, 0, 1) * 6.0;
  }
  // Tier 1 Cliff Market Terrace (Y = 6, -4 <= z <= 12)
  if (z <= 12 && z >= -4) return 6.0;
  // Stairway 1 (12 < z < 22)
  if (z < 22 && z > 12) {
    return THREE.MathUtils.clamp((22 - z) / 10, 0, 1) * 6.0;
  }
  // Tier 0 Harbor Ferry Pier (Y = 0, z >= 22)
  return 0.0;
};

const blueprint = blueprintData as unknown as DioramaBlueprint;
const SKIP_BLUEPRINT_IDS = ['d11_gondola_seg1', 'd11_gondola_seg2', 'd11_gondola_seg3'];

export type GondolaMotionState =
  | 'docked_lower'
  | 'accelerating'
  | 'cruising'
  | 'braking'
  | 'docked_upper';

export type StationEnd = 'lower' | 'upper';

interface CatenaryCableHandle {
  group: THREE.Group;
  updateSag: (sag: number) => void;
}

interface CounterweightHandle {
  group: THREE.Group;
  weightBlock: THREE.Mesh;
  winchDrum: THREE.Mesh;
  updateTension: (tension: number, dt: number, active: boolean) => void;
  getWeightY: () => number;
}

interface StationBeaconHandle {
  group: THREE.Group;
  lampMat: THREE.MeshStandardMaterial;
  standPoint: THREE.Vector3;
  companionStandPoint: THREE.Vector3;
}

interface CableSegment {
  id: string;
  label: string;
  accentColor: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
  cableStart: THREE.Vector3;
  cableEnd: THREE.Vector3;
  gondola: THREE.Group;
  cable: CatenaryCableHandle;
  counterweight: CounterweightHandle;
  lowerStation: StationBeaconHandle;
  upperStation: StationBeaconHandle;
  powered: boolean;
  brakeReleased: boolean;
  tension: number;
  targetTension: number;
  slackSag: number;
  tautSag: number;
  currentSag: number;
  motionState: GondolaMotionState;
  direction: 1 | -1;
  progress: number;
  tripElapsed: number;
  dwellTimer: number;
  recallTarget: StationEnd | null;
  phase: number;
}

export interface D11DebugHandle {
  commandCompanion: (targetId?: string | null) => void;
  fireTensionWinch: (segmentIndex?: number) => void;
  callGondola: (segmentIndex: number, end: StationEnd) => void;
  boardGondola: (segmentIndex: number, end?: StationEnd) => boolean;
  dismountGondola: (arrivalEnd?: StationEnd) => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const _catP0 = new THREE.Vector3();
const _catP1 = new THREE.Vector3();
const _catMid = new THREE.Vector3();
const _catDir = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

function sampleCatenaryPoint(
  start: THREE.Vector3,
  end: THREE.Vector3,
  u: number,
  sag: number,
  out: THREE.Vector3
): THREE.Vector3 {
  out.lerpVectors(start, end, u);
  out.y -= 4 * u * (1 - u) * sag;
  return out;
}

function quinticEase(t: number): number {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * c * (c * (c * 6 - 15) + 10);
}

export const d11CliffsideCableway: DioramaModule = {
  meta: {
    id: 'd11_cliffside_cableway',
    title: 'D11 · 悬崖叠城与空中索道网（Cliffside Cableway）',
    subtitle:
      '68m 超大垂直叠城（高差 25m）：按 [F] 指挥 AI 同伴松开铁塔制动/校准钟声配重，按左键 / [Q] 启动电磁绞盘拉紧悬链钢索，与同伴同乘三段双向空中缆车直达山顶观景亭！',
    theme: '垂直海崖叠城 · 悬链张力索道 · 双人同乘缆车',
    mechanics: [
      '三段悬链线空中索道',
      '配重电磁张力绞盘',
      '双人同乘双向缆车',
      '同伴铁塔制动协同',
      '垂直海崖叠城与栈道捷径'
    ],
    tags: ['co-op', 'cableway', 'vertical-city', 'vehicle', 'coastal', 'expansion-assets'],
    inspirations: ['A Short Hike', 'Just Cause', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 35],
    spawnLookAt: [0, 6.0, 10],
    boundsRadius: 68
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('wind');

    const atmosphere = ctx.applyAtmosphere?.('daytime', {
      shadowFrustumExtent: 64,
      practicalLights: [
        { position: [8, 4.5, 26], color: CLIFF_COLORS.gondolaGold, intensity: 1.8, distance: 20 },
        { position: [-8, 10.5, 4], color: CLIFF_COLORS.signalCyan, intensity: 2.0, distance: 22 },
        { position: [8, 16.5, -22], color: CLIFF_COLORS.gondolaCoral, intensity: 2.0, distance: 22 },
        { position: [0, 22.5, -48], color: CLIFF_COLORS.gondolaGold, intensity: 2.4, distance: 26 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd11_ferry_ticket_arch',
        'd11_row_dock',
        'd11_seawall_west',
        'd11_cliff_corner_east',
        'd11_street_bandstand',
        'd11_summit_gazebo',
        'd11_hillside_terrace',
        'd11_string_lights',
        'd11_t2_pergola_gallery',
        'd11_t0_harbor_cat',
        'd11_t2_napping_cat',
        'd11_vista_sailing_yacht',
        'd11_vista_coastal_ferry'
      ]
    });

    // === Shared Materials ===
    const cliffMat = ctx.materials.matte(CLIFF_COLORS.cliffStone, { surface: 'stone' });
    const buttressMat = ctx.materials.matte(CLIFF_COLORS.cliffDarkStone, { surface: 'stone' });
    const plasterMat = ctx.materials.toon(CLIFF_COLORS.terracePlaster, { surface: 'plaster' });
    const seaMat = ctx.materials.water(CLIFF_COLORS.seaBlue, 0.88, { surface: 'water' });
    const steelMat = ctx.materials.matte(CLIFF_COLORS.cableSteel);
    const pylonSteelMat = ctx.materials.matte(CLIFF_COLORS.pylonSteel);
    const timberMat = ctx.materials.toon(CLIFF_COLORS.timberDeck, { surface: 'timber' });

    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), seaMat);
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(0, -0.75, -10);
    ocean.receiveShadow = true;
    root.add(ocean);

    // === Helper: Safety Railing Run ===
    const addRailingSegment = (
      x: number,
      y: number,
      z: number,
      length: number,
      rotY = 0,
      style: 'iron' | 'wood' | 'fence' = 'iron'
    ) => {
      if (length < 0.6) return;
      const rail = ctx.assets.createRailing?.({
        width: length,
        height: 1.0,
        depth: 0.1,
        style
      });
      if (rail) {
        rail.position.set(x, y, z);
        rail.rotation.y = rotY;
        root.add(rail);
      } else {
        const fallback = new THREE.Mesh(new THREE.BoxGeometry(length, 1.0, 0.1), pylonSteelMat);
        fallback.position.set(x, y + 0.5, z);
        fallback.rotation.y = rotY;
        root.add(fallback);
      }
    };

    // === 4-Tier Vertical Cliffside City with Battered Retaining Walls & Railings ===
    interface TierRailGap {
      side: 'south' | 'north' | 'west' | 'east';
      min: number;
      max: number;
    }

    const addCliffTier = (
      id: string,
      cx: number,
      cz: number,
      w: number,
      topY: number,
      d: number,
      railGaps: TierRailGap[] = []
    ) => {
      const h = topY + 1.8;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cliffMat);
      mesh.position.set(cx, topY - h / 2, cz);
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      root.add(mesh);

      // Stepped battered stone retaining apron & masonry buttresses along vertical cliff faces
      const lowerApronH = Math.max(1.4, h * 0.55);
      const apron = new THREE.Mesh(
        new THREE.BoxGeometry(w + 1.2, lowerApronH, d + 1.2),
        buttressMat
      );
      apron.position.set(cx, topY - h + lowerApronH * 0.5, cz);
      apron.receiveShadow = true;
      apron.castShadow = true;
      root.add(apron);

      const buttressCountX = Math.max(3, Math.floor(w / 6));
      for (let i = 0; i < buttressCountX; i++) {
        const frac = buttressCountX === 1 ? 0 : i / (buttressCountX - 1) - 0.5;
        const bx = cx + frac * (w - 3.0);
        // Skip center stair corridor on south face
        if (Math.abs(bx) < 3.6) continue;
        const pilaster = new THREE.Mesh(
          new THREE.BoxGeometry(1.1, h * 0.92, 0.9),
          buttressMat
        );
        pilaster.position.set(bx, topY - h * 0.46, cz + d * 0.5 + 0.35);
        pilaster.castShadow = true;
        pilaster.receiveShadow = true;
        root.add(pilaster);
      }

      for (const sx of [-1, 1]) {
        for (const dz of [-d * 0.32, 0, d * 0.32]) {
          const sideButtress = new THREE.Mesh(
            new THREE.BoxGeometry(0.95, h * 0.9, 1.3),
            buttressMat
          );
          sideButtress.position.set(cx + sx * (w * 0.5 + 0.35), topY - h * 0.45, cz + dz);
          sideButtress.castShadow = true;
          sideButtress.receiveShadow = true;
          root.add(sideButtress);
        }
      }

      // Stone coping & plaster terrace cap
      const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.28, d + 0.4), plasterMat);
      cap.position.set(cx, topY - 0.14, cz);
      cap.receiveShadow = true;
      root.add(cap);

      // Helper to split a rail span around openings (stairs, boarding decks, shortcuts)
      const addSpanWithGaps = (
        side: 'south' | 'north' | 'west' | 'east',
        startCoord: number,
        endCoord: number,
        fixedCoord: number
      ) => {
        const gaps = railGaps
          .filter((g) => g.side === side)
          .sort((a, b) => a.min - b.min);
        let cursor = startCoord;
        const emit = (a: number, b: number) => {
          const len = b - a;
          if (len < 1.0) return;
          const mid = (a + b) * 0.5;
          if (side === 'south' || side === 'north') {
            addRailingSegment(mid, topY, fixedCoord, len, 0, 'iron');
          } else {
            addRailingSegment(fixedCoord, topY, mid, len, Math.PI / 2, 'iron');
          }
        };
        for (const g of gaps) {
          if (g.min > cursor) emit(cursor, Math.min(g.min, endCoord));
          cursor = Math.max(cursor, g.max);
        }
        if (cursor < endCoord) emit(cursor, endCoord);
      };

      const inset = 0.25;
      addSpanWithGaps('south', cx - w * 0.5 + inset, cx + w * 0.5 - inset, cz + d * 0.5 - inset);
      addSpanWithGaps('north', cx - w * 0.5 + inset, cx + w * 0.5 - inset, cz - d * 0.5 + inset);
      addSpanWithGaps('west', cz - d * 0.5 + inset, cz + d * 0.5 - inset, cx - w * 0.5 + inset);
      addSpanWithGaps('east', cz - d * 0.5 + inset, cz + d * 0.5 - inset, cx + w * 0.5 - inset);

      ctx.collision?.addWalkable({
        id,
        kind: 'box',
        center: [cx, topY - h, cz],
        size: [w, h, d]
      });
    };

    // Tier 0 Harbor Pier (open south ferry side, stair1 opening on north, west shortcut opening)
    addCliffTier('d11_walk_tier0', 0, 31, 32, 0.0, 18, [
      { side: 'south', min: -16, max: 16 },
      { side: 'north', min: -4.2, max: 4.2 },
      { side: 'north', min: -16.5, max: -13.2 },
      { side: 'west', min: 29, max: 39 }
    ]);
    // Tier 1 Market Terrace (stair1 south, stair2 north, west shortcut south, east shortcut north)
    addCliffTier('d11_walk_tier1', 0, 4, 32, 6.0, 16, [
      { side: 'south', min: -4.2, max: 4.2 },
      { side: 'south', min: -16.5, max: -13.2 },
      { side: 'north', min: -4.2, max: 4.2 },
      { side: 'north', min: 13.2, max: 16.5 }
    ]);
    // Tier 2 Music Harbor (stair2 south, stair3 north, east shortcut south)
    addCliffTier('d11_walk_tier2', 0, -22, 30, 12.0, 16, [
      { side: 'south', min: -4.2, max: 4.2 },
      { side: 'south', min: 12.6, max: 15.5 },
      { side: 'north', min: -4.2, max: 4.2 }
    ]);
    // Tier 3 Summit Gazebo (stair3 south)
    addCliffTier('d11_walk_tier3', 0, -48, 28, 18.0, 16, [
      { side: 'south', min: -4.2, max: 4.2 }
    ]);

    // === Upgraded Grand Stairs with Stone Stringers & Stepped Railings ===
    const addGrandStair = (id: string, zStart: number, zEnd: number, yLow: number, yHigh: number) => {
      const depth = Math.abs(zEnd - zStart);
      const height = yHigh - yLow;
      const cz = (zStart + zEnd) / 2;
      const stepsCount = 10;
      const stairWidth = 6.0;

      for (let i = 0; i < stepsCount; i++) {
        const sh = (height / stepsCount) * (i + 1);
        const sz = zStart - (depth / stepsCount) * (i + 0.5);
        const step = new THREE.Mesh(
          new THREE.BoxGeometry(stairWidth, sh + 1.0, depth / stepsCount + 0.12),
          cliffMat
        );
        step.position.set(0, yLow + (sh - 1.0) / 2, sz);
        step.receiveShadow = true;
        step.castShadow = true;
        root.add(step);

        // Plaster nosing trim on each step tread
        const tread = new THREE.Mesh(
          new THREE.BoxGeometry(stairWidth + 0.08, 0.08, depth / stepsCount + 0.04),
          plasterMat
        );
        tread.position.set(0, yLow + sh - 0.03, sz);
        tread.receiveShadow = true;
        root.add(tread);
      }

      // Sloped stone stringer walls flanking both sides of the staircase
      const slopeLen = Math.hypot(depth, height);
      const slopeAngle = Math.atan2(height, depth);
      for (const sx of [-1, 1]) {
        const stringer = new THREE.Mesh(
          new THREE.BoxGeometry(0.45, 0.95, slopeLen + 0.4),
          buttressMat
        );
        stringer.position.set(sx * (stairWidth * 0.5 + 0.2), (yLow + yHigh) * 0.5 + 0.25, cz);
        stringer.rotation.x = slopeAngle;
        stringer.castShadow = true;
        stringer.receiveShadow = true;
        root.add(stringer);

        // Stepped handrail sections along both stringers
        for (let r = 0; r < 3; r++) {
          const frac = (r + 0.5) / 3;
          const ry = THREE.MathUtils.lerp(yLow, yHigh, frac);
          const rz = THREE.MathUtils.lerp(zStart, zEnd, frac);
          addRailingSegment(sx * (stairWidth * 0.5 + 0.2), ry + 0.45, rz, depth / 3 - 0.2, Math.PI / 2, 'iron');
        }
      }

      ctx.collision?.addWalkable({
        id,
        kind: 'stairs',
        center: [0, yLow, cz],
        size: [stairWidth, height, depth],
        rampAxis: '-z'
      });
    };

    addGrandStair('d11_walk_stair1', 22, 12, 0, 6);
    addGrandStair('d11_walk_stair2', -4, -14, 6, 12);
    addGrandStair('d11_walk_stair3', -30, -40, 12, 18);

    // === Vertical Coastal Cliffside Shortcut Catwalks (Tier 0->1 West, Tier 1->2 East) ===
    const addCoastalShortcut = (
      id: string,
      x: number,
      zStart: number,
      zEnd: number,
      yLow: number,
      yHigh: number
    ) => {
      const depth = Math.abs(zEnd - zStart);
      const height = yHigh - yLow;
      const cz = (zStart + zEnd) / 2;
      const width = 2.4;
      const slopeLen = Math.hypot(depth, height);
      const slopeAngle = Math.atan2(height, depth);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(width, 0.22, slopeLen), timberMat);
      deck.position.set(x, (yLow + yHigh) * 0.5 - 0.11, cz);
      deck.rotation.x = slopeAngle;
      deck.castShadow = true;
      deck.receiveShadow = true;
      root.add(deck);

      // Steel trestle posts supporting the shortcut catwalk
      for (const frac of [0.2, 0.5, 0.8]) {
        const py = THREE.MathUtils.lerp(yLow, yHigh, frac);
        const pz = THREE.MathUtils.lerp(zStart, zEnd, frac);
        const legH = py + 1.4;
        for (const sx of [-0.95, 0.95]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, legH, 0.16), pylonSteelMat);
          post.position.set(x + sx, py - legH * 0.5 - 0.1, pz);
          post.castShadow = true;
          root.add(post);
        }
      }

      // Outer safety handrail along the cliff drop edge
      const outerSign = x < 0 ? -1 : 1;
      for (let r = 0; r < 3; r++) {
        const frac = (r + 0.5) / 3;
        const ry = THREE.MathUtils.lerp(yLow, yHigh, frac);
        const rz = THREE.MathUtils.lerp(zStart, zEnd, frac);
        addRailingSegment(x + outerSign * (width * 0.5 - 0.08), ry, rz, depth / 3 - 0.15, Math.PI / 2, 'wood');
      }

      ctx.collision?.addWalkable({
        id,
        kind: 'ramp',
        center: [x, yLow, cz],
        size: [width, height, depth],
        rampAxis: '-z'
      });
    };

    addCoastalShortcut('d11_shortcut_west_t0_t1', -14.8, 22, 12, 0, 6);
    addCoastalShortcut('d11_shortcut_east_t1_t2', 14.0, -4, -14, 6, 12);

    // === Tiered Cliffside Town Architecture (Facades, Roofs, Awnings) ===
    const addTownFacade = (
      x: number,
      y: number,
      z: number,
      rotY: number,
      opts: {
        width: number;
        height: number;
        depth: number;
        wallColor: number;
        roofColor: number;
        awningColor: number;
        floors?: number;
        hasAwning?: boolean;
      }
    ) => {
      const facade = ctx.assets.createBuildingFacade?.({
        width: opts.width,
        height: opts.height,
        depth: opts.depth,
        wallColor: opts.wallColor,
        roofColor: opts.roofColor,
        awningColor: opts.awningColor,
        floors: opts.floors ?? 2,
        hasAwning: opts.hasAwning ?? true,
        hasSignboard: true,
        roofStyle: 'hip'
      });
      if (facade) {
        facade.position.set(x, y, z);
        facade.rotation.y = rotY;
        root.add(facade);
      }
    };

    // Tier 0 harbor front shophouses (outer flanks, keeping central pier wide open)
    addTownFacade(-14.2, 0, 29, Math.PI / 2, {
      width: 4.4,
      height: 5.2,
      depth: 3.2,
      wallColor: CLIFF_COLORS.terraceWarm,
      roofColor: CLIFF_COLORS.roofTerracotta,
      awningColor: CLIFF_COLORS.awningBlue,
      floors: 2
    });
    addTownFacade(14.2, 0, 29, -Math.PI / 2, {
      width: 4.2,
      height: 4.6,
      depth: 3.0,
      wallColor: CLIFF_COLORS.terracePlaster,
      roofColor: CLIFF_COLORS.gondolaCoral,
      awningColor: CLIFF_COLORS.gondolaMint,
      floors: 1
    });

    // Tier 1 cliff market terraced facades
    addTownFacade(-14.2, 6, 4.5, Math.PI / 2, {
      width: 4.8,
      height: 5.8,
      depth: 3.0,
      wallColor: CLIFF_COLORS.terraceWarm,
      roofColor: CLIFF_COLORS.roofTerracotta,
      awningColor: CLIFF_COLORS.gondolaCoral,
      floors: 2
    });
    addTownFacade(14.2, 6, 4.5, -Math.PI / 2, {
      width: 4.8,
      height: 6.2,
      depth: 3.0,
      wallColor: CLIFF_COLORS.terracePlaster,
      roofColor: CLIFF_COLORS.roofSlate,
      awningColor: CLIFF_COLORS.awningBlue,
      floors: 2
    });

    // Tier 2 music harbor hillside town houses
    addTownFacade(-13.4, 12, -21, Math.PI / 2, {
      width: 4.6,
      height: 5.6,
      depth: 2.8,
      wallColor: CLIFF_COLORS.terraceWarm,
      roofColor: CLIFF_COLORS.roofTerracotta,
      awningColor: CLIFF_COLORS.gondolaGold,
      floors: 2
    });
    addTownFacade(13.4, 12, -22, -Math.PI / 2, {
      width: 4.6,
      height: 5.4,
      depth: 2.8,
      wallColor: CLIFF_COLORS.terracePlaster,
      roofColor: CLIFF_COLORS.roofSlate,
      awningColor: CLIFF_COLORS.gondolaMint,
      floors: 2
    });

    // Tier 3 summit lookout pavilion roofs & awnings flanking the summit plaza
    const summitCanopyL = ctx.assets.createRoofSection?.({
      width: 3.8,
      height: 1.2,
      depth: 2.8,
      roofColor: CLIFF_COLORS.roofTerracotta
    });
    if (summitCanopyL) {
      summitCanopyL.position.set(-11.5, 20.8, -46);
      root.add(summitCanopyL);
    }
    const summitAwningR = ctx.assets.createAwning?.({
      width: 3.4,
      height: 0.9,
      depth: 1.8,
      color: CLIFF_COLORS.awningBlue
    });
    if (summitAwningR) {
      summitAwningR.position.set(11.5, 20.2, -46);
      summitAwningR.rotation.y = -Math.PI / 2;
      root.add(summitAwningR);
    }

    // === Steel Trestle Pylons (Cross-braced A-frames + Overhead Sheave Crossarms) ===
    const addSteelTrestlePylon = (x: number, tierY: number, z: number, cableY: number) => {
      const g = new THREE.Group();
      const totalH = Math.max(4.6, cableY - tierY + 0.65);

      // Four sloped corner lattice legs
      const baseSpread = 1.25;
      const topSpread = 0.55;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const p0 = new THREE.Vector3(sx * baseSpread, 0, sz * baseSpread);
          const p1 = new THREE.Vector3(sx * topSpread, totalH, sz * topSpread);
          const len = p0.distanceTo(p1);
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, len, 6), pylonSteelMat);
          leg.position.copy(p0).add(p1).multiplyScalar(0.5);
          leg.quaternion.setFromUnitVectors(_upAxis, p1.clone().sub(p0).normalize());
          leg.castShadow = true;
          g.add(leg);
        }
      }

      // Horizontal steel cross-bracing rings
      for (const frac of [0.3, 0.6, 0.9]) {
        const spread = THREE.MathUtils.lerp(baseSpread, topSpread, frac) * 2;
        const braceX = new THREE.Mesh(new THREE.BoxGeometry(spread, 0.12, 0.12), pylonSteelMat);
        braceX.position.set(0, totalH * frac, 0);
        g.add(braceX);
        const braceZ = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, spread), pylonSteelMat);
        braceZ.position.set(0, totalH * frac, 0);
        g.add(braceZ);
      }

      // Overhead crossarm + dual sheave wheels
      const crossarm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.36), steelMat);
      crossarm.position.set(0, totalH - 0.15, 0);
      crossarm.castShadow = true;
      g.add(crossarm);

      for (const sx of [-0.95, 0.95]) {
        const sheave = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 14), steelMat);
        sheave.rotation.z = Math.PI / 2;
        sheave.position.set(sx, totalH - 0.35, 0);
        g.add(sheave);
      }

      g.position.set(x, tierY, z);
      root.add(g);
    };

    addSteelTrestlePylon(8.0, 0.0, 26.0, 2.2 + CABLE_HANGER_HEIGHT);
    addSteelTrestlePylon(-8.0, 6.0, 4.0, 8.2 + CABLE_HANGER_HEIGHT);
    addSteelTrestlePylon(8.0, 12.0, -22.0, 14.2 + CABLE_HANGER_HEIGHT);
    addSteelTrestlePylon(0.0, 18.0, -48.0, 20.2 + CABLE_HANGER_HEIGHT);

    // === Flush Level Boarding Platforms & Walkable Access Gangways ===
    const addBoardingPlatform = (opts: {
      id: string;
      cx: number;
      cz: number;
      w: number;
      d: number;
      tierY: number;
      deckY: number;
      openBoardingSide: 'east' | 'west' | 'north' | 'south';
      ramp: {
        cx: number;
        cz: number;
        w: number;
        d: number;
        rampAxis: '+x' | '-x' | '+z' | '-z';
      };
      canopyColor: number;
    }) => {
      const { id, cx, cz, w, d, tierY, deckY, openBoardingSide, ramp, canopyColor } = opts;
      const deckH = deckY - tierY;

      // Timber boarding deck flush at top = deckY
      const deckSlab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.24, d), timberMat);
      deckSlab.position.set(cx, deckY - 0.12, cz);
      deckSlab.receiveShadow = true;
      deckSlab.castShadow = true;
      root.add(deckSlab);

      // Steel trestle columns under the boarding deck
      for (const sx of [-w * 0.42, w * 0.42]) {
        for (const sz of [-d * 0.42, d * 0.42]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, deckH, 0.18), pylonSteelMat);
          post.position.set(cx + sx, tierY + deckH * 0.5 - 0.12, cz + sz);
          post.castShadow = true;
          root.add(post);
        }
      }

      // Station canopy awning above the boarding deck
      const canopy = ctx.assets.createAwning?.({
        width: Math.min(w, 3.2),
        height: 0.75,
        depth: Math.min(d * 0.65, 3.6),
        color: canopyColor
      });
      if (canopy) {
        canopy.position.set(cx, deckY + 2.35, cz);
        root.add(canopy);
      }

      // Safety railings along non-boarding, non-ramp edges of the deck
      if (openBoardingSide !== 'west') {
        addRailingSegment(cx - w * 0.5 + 0.08, deckY, cz, d - 0.3, Math.PI / 2, 'wood');
      }
      if (openBoardingSide !== 'east') {
        addRailingSegment(cx + w * 0.5 - 0.08, deckY, cz, d - 0.3, Math.PI / 2, 'wood');
      }
      if (openBoardingSide !== 'north' && ramp.rampAxis !== '+z') {
        addRailingSegment(cx, deckY, cz - d * 0.5 + 0.08, w - 0.3, 0, 'wood');
      }
      if (openBoardingSide !== 'south' && ramp.rampAxis !== '-z') {
        addRailingSegment(cx, deckY, cz + d * 0.5 - 0.08, w - 0.3, 0, 'wood');
      }

      // Register walkable boarding deck (top = tierY + deckH = deckY)
      ctx.collision?.addWalkable({
        id: `${id}_deck`,
        kind: 'box',
        center: [cx, tierY, cz],
        size: [w, deckH, d]
      });

      // Walkable access gangway ramp from tierY up to deckY
      const rampSlopeLen = Math.hypot(ramp.d, deckH);
      const rampAngle = Math.atan2(deckH, ramp.d);
      const rampMesh = new THREE.Mesh(new THREE.BoxGeometry(ramp.w, 0.2, rampSlopeLen), timberMat);
      rampMesh.position.set(ramp.cx, tierY + deckH * 0.5 - 0.1, ramp.cz);
      rampMesh.rotation.x = ramp.rampAxis === '-z' ? rampAngle : -rampAngle;
      rampMesh.receiveShadow = true;
      rampMesh.castShadow = true;
      root.add(rampMesh);

      // Mid-ramp support posts
      for (const sx of [-ramp.w * 0.42, ramp.w * 0.42]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, deckH * 0.55, 0.14), pylonSteelMat);
        leg.position.set(ramp.cx + sx, tierY + deckH * 0.25, ramp.cz);
        root.add(leg);
      }

      ctx.collision?.addWalkable({
        id: `${id}_ramp`,
        kind: 'ramp',
        center: [ramp.cx, tierY, ramp.cz],
        size: [ramp.w, deckH, ramp.d],
        rampAxis: ramp.rampAxis
      });
    };

    // Tier 0 Lower Station Boarding Platform (Seg 1 Lower)
    addBoardingPlatform({
      id: 'd11_plat_t0',
      cx: 5.4,
      cz: 26.0,
      w: 3.0,
      d: 4.2,
      tierY: 0.0,
      deckY: 2.2,
      openBoardingSide: 'east',
      ramp: { cx: 5.4, cz: 30.5, w: 2.6, d: 4.8, rampAxis: '-z' },
      canopyColor: CLIFF_COLORS.gondolaCoral
    });

    // Tier 1 Transfer Boarding Platform (Seg 1 Upper + Seg 2 Lower)
    addBoardingPlatform({
      id: 'd11_plat_t1',
      cx: -5.4,
      cz: 4.0,
      w: 3.0,
      d: 7.4,
      tierY: 6.0,
      deckY: 8.2,
      openBoardingSide: 'west',
      ramp: { cx: -5.4, cz: -1.7, w: 2.6, d: 4.0, rampAxis: '+z' },
      canopyColor: CLIFF_COLORS.gondolaMint
    });

    // Tier 2 Transfer Boarding Platform (Seg 2 Upper + Seg 3 Lower)
    addBoardingPlatform({
      id: 'd11_plat_t2',
      cx: 5.4,
      cz: -22.0,
      w: 3.0,
      d: 7.4,
      tierY: 12.0,
      deckY: 14.2,
      openBoardingSide: 'east',
      ramp: { cx: 5.4, cz: -16.3, w: 2.6, d: 4.0, rampAxis: '-z' },
      canopyColor: CLIFF_COLORS.gondolaGold
    });

    // Tier 3 Summit Boarding Platform (Seg 3 Upper)
    addBoardingPlatform({
      id: 'd11_plat_t3',
      cx: 0.0,
      cz: -45.6,
      w: 4.6,
      d: 3.0,
      tierY: 18.0,
      deckY: 20.2,
      openBoardingSide: 'north',
      ramp: { cx: 0.0, cz: -42.1, w: 2.8, d: 4.0, rampAxis: '-z' },
      canopyColor: CLIFF_COLORS.gondolaGold
    });

    // === Multi-Segment Catenary Cable, Counterweight & Gondola Builders ===
    const createCatenaryCable = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      initialSag: number
    ): CatenaryCableHandle => {
      const group = new THREE.Group();
      const segGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
      const meshes: THREE.Mesh[] = [];
      for (let i = 0; i < CABLE_SUBDIVISIONS; i++) {
        const m = new THREE.Mesh(segGeo, steelMat);
        meshes.push(m);
        group.add(m);
      }
      root.add(group);

      const updateSag = (sag: number) => {
        for (let i = 0; i < CABLE_SUBDIVISIONS; i++) {
          const u0 = i / CABLE_SUBDIVISIONS;
          const u1 = (i + 1) / CABLE_SUBDIVISIONS;
          sampleCatenaryPoint(a, b, u0, sag, _catP0);
          sampleCatenaryPoint(a, b, u1, sag, _catP1);
          const dist = _catP0.distanceTo(_catP1);
          _catMid.addVectors(_catP0, _catP1).multiplyScalar(0.5);
          _catDir.subVectors(_catP1, _catP0).normalize();
          const m = meshes[i];
          m.position.copy(_catMid);
          m.scale.set(1, Math.max(0.01, dist + 0.02), 1);
          m.quaternion.setFromUnitVectors(_upAxis, _catDir);
        }
      };

      updateSag(initialSag);
      return { group, updateSag };
    };

    const createCounterweightAssembly = (
      pos: THREE.Vector3,
      accentColor: number
    ): CounterweightHandle => {
      const group = new THREE.Group();
      group.position.copy(pos);

      const frameH = 4.6;
      for (const sx of [-0.45, 0.45]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, frameH, 0.1), pylonSteelMat);
        rail.position.set(sx, frameH * 0.5, 0);
        group.add(rail);
      }
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.25), steelMat);
      topBar.position.set(0, frameH, 0);
      group.add(topBar);

      const weightBlock = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.95, 0.62),
        ctx.materials.toon(accentColor, { surface: 'stone' })
      );
      weightBlock.castShadow = true;
      group.add(weightBlock);

      const dropCable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 6), steelMat);
      group.add(dropCable);

      const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.72, 12), steelMat);
      winchDrum.rotation.z = Math.PI / 2;
      winchDrum.position.set(0, 0.55, 0.55);
      group.add(winchDrum);

      const topY = 3.6;
      const bottomY = 0.75;
      let currentWeightY = topY;

      const updateTension = (tension: number, dt: number, active: boolean) => {
        currentWeightY = THREE.MathUtils.lerp(topY, bottomY, THREE.MathUtils.clamp(tension, 0, 1));
        weightBlock.position.set(0, currentWeightY, 0);
        const cableLen = Math.max(0.2, frameH - currentWeightY);
        dropCable.scale.set(1, cableLen, 1);
        dropCable.position.set(0, currentWeightY + cableLen * 0.5, 0);
        if (active) {
          winchDrum.rotation.x += dt * 4.5;
        }
      };

      updateTension(0, 0, false);
      root.add(group);
      return {
        group,
        weightBlock,
        winchDrum,
        updateTension,
        getWeightY: () => currentWeightY
      };
    };

    const createStationBeacon = (
      pos: THREE.Vector3,
      standPoint: THREE.Vector3,
      companionStandPoint: THREE.Vector3
    ): StationBeaconHandle => {
      const group = new THREE.Group();
      group.position.copy(pos);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.3, 8), pylonSteelMat);
      post.position.y = 0.65;
      post.castShadow = true;
      group.add(post);

      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.2), steelMat);
      panel.position.set(0, 1.15, 0);
      group.add(panel);

      const lampMat = ctx.materials.glow(CLIFF_COLORS.signalAmber, 0.85);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), lampMat);
      lamp.position.set(0, 1.5, 0);
      group.add(lamp);

      root.add(group);
      return { group, lampMat, standPoint, companionStandPoint };
    };

    const createGondola = (color: number): THREE.Group => {
      const g = new THREE.Group();
      const cabinMat = ctx.materials.toon(color);

      // Floor slab top surface sits flush at local y = 0.0
      const floor = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 1.8), cabinMat);
      floor.position.y = -0.11;
      floor.castShadow = true;
      floor.receiveShadow = true;
      g.add(floor);

      // Lower waist bulkhead + panoramic glass cabin + roof
      const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.52, 1.74), cabinMat);
      bulkhead.position.y = 0.26;
      bulkhead.castShadow = true;
      g.add(bulkhead);

      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(2.04, 1.15, 1.64),
        ctx.materials.glass(CLIFF_COLORS.signalCyan, 0.32)
      );
      glass.position.y = 1.1;
      g.add(glass);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.18, 1.88), cabinMat);
      roof.position.y = 1.76;
      roof.castShadow = true;
      g.add(roof);

      // Overhead hanger arm & dual pulley trolley riding directly on the catenary cable (y = CABLE_HANGER_HEIGHT)
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.05, 8), steelMat);
      hanger.position.y = 2.34;
      g.add(hanger);

      const trolley = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.24), steelMat);
      trolley.position.y = CABLE_HANGER_HEIGHT;
      g.add(trolley);

      root.add(g);
      return g;
    };

    const segSpecs = [
      {
        id: 'seg1',
        label: '1 号索道（码头 ↔ 悬崖集市）',
        accentColor: CLIFF_COLORS.gondolaCoral,
        start: new THREE.Vector3(8.0, 2.2, 26.0),
        end: new THREE.Vector3(-8.0, 8.2, 5.6),
        counterweightPos: new THREE.Vector3(10.2, 0.0, 26.0),
        lowerBeaconPos: new THREE.Vector3(4.3, 2.2, 26.0),
        lowerStand: new THREE.Vector3(5.4, 2.2, 26.0),
        lowerCompStand: new THREE.Vector3(5.4, 2.2, 27.1),
        upperBeaconPos: new THREE.Vector3(-4.3, 8.2, 5.6),
        upperStand: new THREE.Vector3(-5.4, 8.2, 5.6),
        upperCompStand: new THREE.Vector3(-5.4, 8.2, 6.6)
      },
      {
        id: 'seg2',
        label: '2 号索道（悬崖集市 ↔ 音乐海港）',
        accentColor: CLIFF_COLORS.gondolaMint,
        start: new THREE.Vector3(-8.0, 8.2, 2.4),
        end: new THREE.Vector3(8.0, 14.2, -20.4),
        counterweightPos: new THREE.Vector3(-10.2, 6.0, 2.4),
        lowerBeaconPos: new THREE.Vector3(-4.3, 8.2, 2.4),
        lowerStand: new THREE.Vector3(-5.4, 8.2, 2.4),
        lowerCompStand: new THREE.Vector3(-5.4, 8.2, 1.4),
        upperBeaconPos: new THREE.Vector3(4.3, 14.2, -20.4),
        upperStand: new THREE.Vector3(5.4, 14.2, -20.4),
        upperCompStand: new THREE.Vector3(5.4, 14.2, -19.4)
      },
      {
        id: 'seg3',
        label: '3 号特快索道（音乐海港 ↔ 山顶观景亭）',
        accentColor: CLIFF_COLORS.gondolaGold,
        start: new THREE.Vector3(8.0, 14.2, -23.6),
        end: new THREE.Vector3(0.0, 20.2, -48.0),
        counterweightPos: new THREE.Vector3(10.2, 12.0, -23.6),
        lowerBeaconPos: new THREE.Vector3(4.3, 14.2, -23.6),
        lowerStand: new THREE.Vector3(5.4, 14.2, -23.6),
        lowerCompStand: new THREE.Vector3(5.4, 14.2, -24.6),
        upperBeaconPos: new THREE.Vector3(-1.4, 20.2, -45.6),
        upperStand: new THREE.Vector3(0.0, 20.2, -45.6),
        upperCompStand: new THREE.Vector3(1.1, 20.2, -45.6)
      }
    ];

    const segments: CableSegment[] = segSpecs.map((spec) => {
      const cableStart = spec.start.clone().add(new THREE.Vector3(0, CABLE_HANGER_HEIGHT, 0));
      const cableEnd = spec.end.clone().add(new THREE.Vector3(0, CABLE_HANGER_HEIGHT, 0));
      const gondola = createGondola(spec.accentColor);
      gondola.position.copy(spec.start);

      return {
        id: spec.id,
        label: spec.label,
        accentColor: spec.accentColor,
        start: spec.start,
        end: spec.end,
        cableStart,
        cableEnd,
        gondola,
        cable: createCatenaryCable(cableStart, cableEnd, SLACK_SAG),
        counterweight: createCounterweightAssembly(spec.counterweightPos, spec.accentColor),
        lowerStation: createStationBeacon(spec.lowerBeaconPos, spec.lowerStand, spec.lowerCompStand),
        upperStation: createStationBeacon(spec.upperBeaconPos, spec.upperStand, spec.upperCompStand),
        powered: false,
        brakeReleased: false,
        tension: 0,
        targetTension: 0,
        slackSag: SLACK_SAG,
        tautSag: TAUT_SAG,
        currentSag: SLACK_SAG,
        motionState: 'docked_lower',
        direction: 1,
        progress: 0,
        tripElapsed: 0,
        dwellTimer: STATION_DWELL_SEC,
        recallTarget: null,
        phase: 0
      };
    });

    // Summit Beacon Orb
    const summitBeaconMat = ctx.materials.glow(CLIFF_COLORS.gondolaGold, 0.55);
    const summitBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), summitBeaconMat);
    summitBeacon.position.set(0, 26.2, -48);
    root.add(summitBeacon);

    // === Companion & Command Targets ===
    const companion = ctx.createCompanion([3.0, 0, 31]);
    const router = new CompanionWaypointRouter(companion);

    let simTime = 0;
    let winchFireCount = 0;
    let companionStageReady = 0;
    let ridingSegIndex = -1;
    let playerAttachedToVehicle = false;
    let attachVehicleCalls = 0;
    let detachVehicleCalls = 0;

    const padSeg1 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.9, 0.08, 16),
      ctx.materials.glow(CLIFF_COLORS.gondolaCoral, 0.9)
    );
    padSeg1.position.set(8, 0.04, 26);
    root.add(padSeg1);

    const padSeg2 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.9, 0.08, 16),
      ctx.materials.glow(CLIFF_COLORS.gondolaMint, 0.9)
    );
    padSeg2.position.set(8, 6.04, 6);
    root.add(padSeg2);

    const padSeg3 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 0.9, 0.08, 16),
      ctx.materials.glow(CLIFF_COLORS.gondolaGold, 0.9)
    );
    padSeg3.position.set(4, 12.04, -26);
    root.add(padSeg3);

    const refreshHud = () => {
      ctx.hud.setObjectives([
        {
          id: 'd11_s1',
          label: '1. [F] 让同伴松开下站铁塔制动，[Q] 绞盘张紧 1 号索道（0m→6m）',
          done: segments[0].powered
        },
        {
          id: 'd11_s2',
          label: '2. [F] 指挥同伴校准海港钟浮标配重，[Q] 绞盘张紧 2 号索道（6m→12m）',
          done: segments[1].powered
        },
        {
          id: 'd11_s3',
          label: '3. [F] 让同伴守住乐亭古钟继电器，[Q] 启动山顶特快索道（12m→18m）',
          done: segments[2].powered
        }
      ]);
      const poweredCount = segments.filter((s) => s.powered).length;
      const rideTxt = ridingSegIndex >= 0 ? ` | 双人同乘 ${ridingSegIndex + 1} 号缆车` : '';
      ctx.hud.setStatusBadge(`索道通电 ${poweredCount}/3 · 悬崖总高差 25m${rideTxt}`);

      const actions: CustomActionButton[] = [
        {
          id: 'd11_act_cmd',
          label: '指挥同伴松制动',
          hotkey: 'F',
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd11_act_winch',
          label: '启动电磁绞盘',
          hotkey: 'Q',
          onClick: () => fireTensionWinch()
        }
      ];
      if (ridingSegIndex >= 0) {
        actions.push({
          id: 'd11_act_dismount',
          label: '下缆车',
          onClick: () => dismountGondola()
        });
      }
      ctx.hud.setCustomActions(actions);
    };

    const getStationForEnd = (seg: CableSegment, end: StationEnd): StationBeaconHandle =>
      end === 'lower' ? seg.lowerStation : seg.upperStation;

    const finishDismount = (segIndex: number, arrivalEnd?: StationEnd) => {
      const seg = segments[segIndex];
      ridingSegIndex = -1;
      playerAttachedToVehicle = false;

      if (seg) {
        const resolvedEnd: StationEnd = arrivalEnd ?? (seg.progress >= 0.5 ? 'upper' : 'lower');
        const station = getStationForEnd(seg, resolvedEnd);
        if (companion.getAttachedFrame?.()) {
          companion.detachFromFrame?.(ctx.scene);
        }
        companion.root.position.copy(station.companionStandPoint);
        companion.root.updateMatrixWorld(true);
        companion.setSafeAnchor?.(station.companionStandPoint.clone());
        companion.setState('follow');
        companion.setTarget(null);
      }
      refreshHud();
    };

    const dismountGondola = (arrivalEnd?: StationEnd) => {
      if (ridingSegIndex < 0) return;
      const idx = ridingSegIndex;
      finishDismount(idx, arrivalEnd);
      detachVehicleCalls++;
      ctx.detachFromVehicle?.();
    };

    const dispatchSegmentTrip = (seg: CableSegment, toward: StationEnd) => {
      seg.direction = toward === 'upper' ? 1 : -1;
      seg.tripElapsed = 0;
      seg.motionState = 'accelerating';
    };

    const callGondolaToStation = (index: number, end: StationEnd) => {
      const seg = segments[index];
      if (!seg) return;
      if (!seg.powered) {
        ctx.hud.showToast(`请先协同通电并张紧第 ${index + 1} 段空中索道！`);
        return;
      }
      seg.recallTarget = end;

      const dockedAtTarget =
        (end === 'lower' && seg.motionState === 'docked_lower') ||
        (end === 'upper' && seg.motionState === 'docked_upper');
      if (dockedAtTarget) {
        seg.dwellTimer = STATION_DWELL_SEC;
        ctx.hud.showToast(`${index + 1} 号缆车已停靠本站，按 [E] 即可与同伴登车！`);
        return;
      }

      const dockedAtOpposite =
        (end === 'lower' && seg.motionState === 'docked_upper') ||
        (end === 'upper' && seg.motionState === 'docked_lower');
      if (dockedAtOpposite && seg.tension >= 0.95) {
        dispatchSegmentTrip(seg, end);
      }
      ctx.audio.playInteract();
      ctx.hud.showToast(`已呼叫 ${index + 1} 号缆车驶向${end === 'lower' ? '下站' : '上站'}站台…`);
    };

    const boardGondola = (index: number, fromEnd?: StationEnd): boolean => {
      const seg = segments[index];
      if (!seg || !seg.powered) {
        ctx.hud.showToast(`请先协同通电第 ${index + 1} 段空中索道！`);
        return false;
      }
      if (seg.tension < 0.95) {
        ctx.hud.showToast(`第 ${index + 1} 段钢索正在张紧中，请稍候…`);
        return false;
      }
      if (ridingSegIndex === index) {
        dismountGondola();
        return false;
      }
      if (ridingSegIndex >= 0) {
        dismountGondola();
      }

      const resolvedEnd: StationEnd =
        fromEnd ?? (seg.motionState === 'docked_upper' ? 'upper' : 'lower');
      const isDockedHere =
        (resolvedEnd === 'lower' && seg.motionState === 'docked_lower') ||
        (resolvedEnd === 'upper' && seg.motionState === 'docked_upper');

      if (!isDockedHere) {
        callGondolaToStation(index, resolvedEnd);
        return false;
      }

      // Cancel any pending companion waypoint route before attaching to the moving gondola frame
      router.cancel();
      ridingSegIndex = index;
      playerAttachedToVehicle = true;
      attachVehicleCalls++;

      ctx.attachToVehicle?.({
        id: `d11_ride_${seg.id}`,
        object: seg.gondola,
        localOffset: [-0.38, 0.0, 0],
        eyeHeight: 1.55,
        allowLook: true,
        onDismount: () => {
          if (ridingSegIndex === index) {
            finishDismount(index);
          }
        }
      });

      companion.setState('follow');
      companion.setTarget(null);
      companion.attachToFrame?.(seg.gondola, {
        preserveWorldPose: false,
        localPosition: new THREE.Vector3(0.42, 0.0, 0.15),
        localFloorY: 0.0,
        ignoreWorldObstacles: true
      });
      companion.say(`我上 ${index + 1} 号缆车啦，一起俯瞰整座悬崖叠城吧！`);

      const destEnd: StationEnd = resolvedEnd === 'lower' ? 'upper' : 'lower';
      seg.recallTarget = null;
      dispatchSegmentTrip(seg, destEnd);

      ctx.hud.showToast(`已与同伴登上 ${index + 1} 号空中缆车，正在平缓发车！按空格或再次交互可下车。`);
      refreshHud();
      return true;
    };

    const powerSegment = (index: number) => {
      const seg = segments[index];
      if (!seg || seg.powered) return;
      if (index > 0 && !segments[index - 1].powered) return;
      seg.powered = true;
      seg.targetTension = 1.0;
      seg.dwellTimer = STATION_DWELL_SEC;
      ctx.audio.playAwakenChord();

      if (index === 0) {
        companion.say('1 号钢索配重下沉张紧啦！走上站台就能双人同乘上悬崖集市！');
        ctx.hud.showToast('1 号空中索道（码头 ↔ 悬崖集市）已开始张紧并通电！');
      } else if (index === 1) {
        companion.say('2 号索道张紧到位，越过海崖峡谷直通音乐海港啦！');
        ctx.hud.showToast('2 号空中索道（悬崖集市 ↔ 音乐海港）已张紧运转！');
      } else if (index === 2) {
        summitBeaconMat.emissiveIntensity = 2.0;
        companion.setState('celebrate');
        companion.say('三段空中索道全线贯通！从海面一路直达 25m 山顶观景亭！');
        ctx.hud.showToast('山顶特快索道全面贯通！悬崖叠城信标已点亮！');
      }
      refreshHud();
    };

    const getCompanionWorldY = (): number => {
      const pos = companion.getWorldPosition?.() ?? companion.root.position;
      return pos.y;
    };

    const commandSeg1 = () => {
      if (ridingSegIndex >= 0) dismountGondola();
      router.setRoute(
        [
          {
            id: 's1',
            position: new THREE.Vector3(8, 0, 26),
            companionState: 'hold',
            speech: '我去码头 1 号铁塔拉下制动闸！'
          }
        ],
        {
          holdAtEnd: true,
          onComplete: () => {
            segments[0].brakeReleased = true;
            companionStageReady = Math.max(companionStageReady, 1);
            companion.say('1 号铁塔制动已松开！快按 [Q] 启动电磁绞盘拉紧钢索！');
          }
        }
      );
    };

    const commandSeg2 = () => {
      if (ridingSegIndex >= 0) dismountGondola();
      const onTier1Already = getCompanionWorldY() >= 5.0;
      const waypoints = onTier1Already
        ? [
            {
              id: 's2_end',
              position: new THREE.Vector3(8, 6, 6),
              companionState: 'hold' as const,
              speech: '我就在悬崖集市，马上去稳住海港钟配重！'
            }
          ]
        : [
            { id: 's2_mid', position: new THREE.Vector3(0, 3, 17), speech: '我上二层悬崖集市去稳住海港钟配重！' },
            { id: 's2_end', position: new THREE.Vector3(8, 6, 6), companionState: 'hold' as const }
          ];
      router.setRoute(waypoints, {
        holdAtEnd: true,
        onComplete: () => {
          segments[1].brakeReleased = true;
          companionStageReady = Math.max(companionStageReady, 2);
          companion.say('钟浮标配重稳住了！按 [Q] 张紧驱动 2 号跨崖索道！');
        }
      });
    };

    const commandSeg3 = () => {
      if (ridingSegIndex >= 0) dismountGondola();
      const onTier2Already = getCompanionWorldY() >= 11.0;
      const waypoints = onTier2Already
        ? [
            {
              id: 's3_end',
              position: new THREE.Vector3(4, 12, -26),
              companionState: 'hold' as const,
              speech: '我直接去音乐海港古钟柱守住山顶继电器！'
            }
          ]
        : [
            { id: 's3_mid', position: new THREE.Vector3(0, 9, -9), speech: '我跑去音乐海港的古钟柱守住山顶继电器！' },
            { id: 's3_end', position: new THREE.Vector3(4, 12, -26), companionState: 'hold' as const }
          ];
      router.setRoute(waypoints, {
        holdAtEnd: true,
        onComplete: () => {
          segments[2].brakeReleased = true;
          companionStageReady = Math.max(companionStageReady, 3);
          companion.say('古钟继电器接通啦！按 [Q] 启动山顶特快缆车！');
        }
      });
    };

    const issueCompanionCommand = (targetId?: string | null) => {
      if (targetId === 'd11_cmd_s1') {
        commandSeg1();
        return;
      }
      if (targetId === 'd11_cmd_s2') {
        commandSeg2();
        return;
      }
      if (targetId === 'd11_cmd_s3') {
        commandSeg3();
        return;
      }
      if (!segments[0].powered) {
        commandSeg1();
      } else if (!segments[1].powered) {
        commandSeg2();
      } else if (!segments[2].powered) {
        commandSeg3();
      } else {
        companion.say('整座悬崖叠城的空中索道都在为我们运转啦！');
      }
      refreshHud();
    };

    const fireTensionWinch = (segmentIndex?: number) => {
      winchFireCount++;
      ctx.audio.playChime(Math.min(5, winchFireCount));

      if (typeof segmentIndex === 'number' && segments[segmentIndex]) {
        const seg = segments[segmentIndex];
        if (!seg.powered) {
          if (seg.brakeReleased) {
            powerSegment(segmentIndex);
          } else {
            ctx.hud.showToast(`请先按 [F] 指挥同伴松开第 ${segmentIndex + 1} 段铁塔制动！`);
          }
        }
        refreshHud();
        return;
      }

      if (!segments[0].powered) {
        if (segments[0].brakeReleased) powerSegment(0);
        else ctx.hud.showToast('先按 [F] 让同伴松开码头 1 号铁塔制动！');
      } else if (!segments[1].powered) {
        if (segments[1].brakeReleased) powerSegment(1);
        else ctx.hud.showToast('先按 [F] 指挥同伴稳住悬崖集市钟浮标配重！');
      } else if (!segments[2].powered) {
        if (segments[2].brakeReleased) powerSegment(2);
        else ctx.hud.showToast('先按 [F] 让同伴守住音乐海港古钟继电器！');
      }
      refreshHud();
    };

    ctx.registerCommandTarget?.({
      id: 'd11_cmd_s1',
      label: '码头 1 号索道铁塔',
      actionVerb: '松开制动闸',
      object: padSeg1,
      position: new THREE.Vector3(8, 0, 26),
      arrivalPoint: new THREE.Vector3(8, 0, 26),
      companionState: 'hold',
      onCommand: () => commandSeg1()
    });
    ctx.registerCommandTarget?.({
      id: 'd11_cmd_s2',
      label: '海港钟浮标配重',
      actionVerb: '稳住钟摆配重',
      object: padSeg2,
      position: new THREE.Vector3(8, 6, 6),
      arrivalPoint: new THREE.Vector3(8, 6, 6),
      companionState: 'hold',
      onCommand: () => commandSeg2()
    });
    ctx.registerCommandTarget?.({
      id: 'd11_cmd_s3',
      label: '音乐海港古钟柱',
      actionVerb: '接通山顶继电器',
      object: padSeg3,
      position: new THREE.Vector3(4, 12, -26),
      arrivalPoint: new THREE.Vector3(4, 12, -26),
      companionState: 'hold',
      onCommand: () => commandSeg3()
    });

    const unsubTool = ctx.onActiveToolUse?.(() => fireTensionWinch());
    const unsubCompanion = ctx.onCompanionCommand?.((info) => issueCompanionCommand(info.targetId));

    // === Six Bidirectional Station Interactables (Lower & Upper per Segment) ===
    const handleStationInteract = (segIndex: number, end: StationEnd) => {
      const seg = segments[segIndex];
      if (!seg) return;
      if (!seg.powered) {
        ctx.audio.playInteract();
        if (seg.brakeReleased) {
          ctx.hud.showToast(`第 ${segIndex + 1} 段铁塔制动已松开！请按 [Q] 启动电磁绞盘拉紧钢索！`);
        } else {
          ctx.hud.showToast(`请先按 [F] 指挥同伴松开第 ${segIndex + 1} 段制动，再按 [Q] 拉紧钢索！`);
        }
        return;
      }
      if (ridingSegIndex === segIndex) {
        dismountGondola(end);
        return;
      }
      const dockedHere =
        (end === 'lower' && seg.motionState === 'docked_lower') ||
        (end === 'upper' && seg.motionState === 'docked_upper');
      if (dockedHere) {
        boardGondola(segIndex, end);
      } else {
        callGondolaToStation(segIndex, end);
      }
    };

    const registeredStationIds: string[] = [];
    segments.forEach((seg, idx) => {
      const lowerId = `d11_station_${seg.id}_lower`;
      const upperId = `d11_station_${seg.id}_upper`;
      registeredStationIds.push(lowerId, upperId);

      ctx.registerInteractable({
        id: lowerId,
        label: `${idx + 1} 号索道下站：呼叫 / 双人登车`,
        object: seg.lowerStation.group,
        radius: 5.2,
        onInteract: () => handleStationInteract(idx, 'lower')
      });
      ctx.registerInteractable({
        id: upperId,
        label: `${idx + 1} 号索道上站：呼叫 / 双人登车`,
        object: seg.upperStation.group,
        radius: 5.2,
        onInteract: () => handleStationInteract(idx, 'upper')
      });
    });

    ctx.hud.setHint(
      '[F] 指挥同伴松制动/稳配重 · 左键 / [Q] 启动绞盘张紧钢索 · [E] 在上下站台呼叫或双人同乘缆车'
    );
    refreshHud();

    // === Simulation Step (Catenary Tension + Station State Machine) ===
    const stepCore = (dt: number) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      for (let idx = 0; idx < segments.length; idx++) {
        const seg = segments[idx];

        // 1. Counterweight & catenary cable tension progression
        const prevTension = seg.tension;
        if (seg.tension < seg.targetTension) {
          seg.tension = Math.min(seg.targetTension, seg.tension + safeDt * TENSION_RAMP_RATE);
        } else if (seg.tension > seg.targetTension) {
          seg.tension = Math.max(seg.targetTension, seg.tension - safeDt * TENSION_RAMP_RATE);
        }
        const tensionChanging = Math.abs(seg.tension - prevTension) > 1e-5;
        seg.currentSag = THREE.MathUtils.lerp(seg.slackSag, seg.tautSag, seg.tension);
        if (tensionChanging) {
          seg.cable.updateSag(seg.currentSag);
        }
        seg.counterweight.updateTension(seg.tension, safeDt, tensionChanging);

        // 2. Station state machine (docked_lower -> accelerating -> cruising -> braking -> docked_upper)
        const isReadyToMove = seg.powered && seg.tension >= 0.98;
        if (isReadyToMove) {
          if (seg.motionState === 'docked_lower' || seg.motionState === 'docked_upper') {
            const currentEnd: StationEnd = seg.motionState === 'docked_lower' ? 'lower' : 'upper';
            const oppositeEnd: StationEnd = currentEnd === 'lower' ? 'upper' : 'lower';

            if (seg.recallTarget === oppositeEnd) {
              dispatchSegmentTrip(seg, oppositeEnd);
            } else {
              seg.dwellTimer = Math.max(0, seg.dwellTimer - safeDt);
              if (seg.dwellTimer <= 0 && seg.recallTarget !== currentEnd) {
                dispatchSegmentTrip(seg, oppositeEnd);
              }
            }
          } else {
            seg.tripElapsed += safeDt;
            const norm = THREE.MathUtils.clamp(seg.tripElapsed / TRIP_DURATION_SEC, 0, 1);
            const eased = quinticEase(norm);
            const prevProgress = seg.progress;
            seg.progress = seg.direction === 1 ? eased : 1 - eased;
            seg.phase += Math.abs(seg.progress - prevProgress) * Math.PI;

            if (norm >= 1) {
              const arrivalEnd: StationEnd = seg.direction === 1 ? 'upper' : 'lower';
              seg.progress = arrivalEnd === 'upper' ? 1 : 0;
              seg.motionState = arrivalEnd === 'upper' ? 'docked_upper' : 'docked_lower';
              seg.dwellTimer = STATION_DWELL_SEC;
              if (seg.recallTarget === arrivalEnd) {
                seg.recallTarget = null;
              }
              if (ridingSegIndex === idx) {
                dismountGondola(arrivalEnd);
                ctx.hud.showToast(
                  `已抵达 ${idx + 1} 号索道${arrivalEnd === 'upper' ? '上站' : '下站'}站台，双人安全下车！`
                );
              }
            } else if (norm < 0.22) {
              seg.motionState = 'accelerating';
            } else if (norm < 0.78) {
              seg.motionState = 'cruising';
            } else {
              seg.motionState = 'braking';
            }
          }
        }

        // 3. Position gondola along the live catenary curve (exact 0 sag at u=0 and u=1 -> flush with decks)
        sampleCatenaryPoint(seg.start, seg.end, seg.progress, seg.currentSag, seg.gondola.position);
        const inTransit =
          seg.motionState === 'accelerating' ||
          seg.motionState === 'cruising' ||
          seg.motionState === 'braking';
        seg.gondola.rotation.z = inTransit ? Math.sin(simTime * 2.1 + idx) * 0.032 : 0;
        seg.gondola.updateMatrixWorld(true);

        // 4. Update station status beacon colors
        const updateBeacon = (station: StationBeaconHandle, end: StationEnd) => {
          const dockedHere =
            (end === 'lower' && seg.motionState === 'docked_lower') ||
            (end === 'upper' && seg.motionState === 'docked_upper');
          if (!seg.powered) {
            station.lampMat.color.setHex(CLIFF_COLORS.signalAmber);
            station.lampMat.emissive.setHex(CLIFF_COLORS.signalAmber);
          } else if (dockedHere) {
            station.lampMat.color.setHex(CLIFF_COLORS.signalReady);
            station.lampMat.emissive.setHex(CLIFF_COLORS.signalReady);
          } else {
            station.lampMat.color.setHex(CLIFF_COLORS.signalCyan);
            station.lampMat.emissive.setHex(CLIFF_COLORS.signalCyan);
          }
        };
        updateBeacon(seg.lowerStation, 'lower');
        updateBeacon(seg.upperStation, 'upper');
      }

      summitBeacon.rotation.y += safeDt * (segments[2].powered ? 2.1 : 0.5);
      router.update();
    };

    const debugHandle: D11DebugHandle = {
      commandCompanion(targetId) {
        issueCompanionCommand(targetId);
      },
      fireTensionWinch(segmentIndex) {
        fireTensionWinch(segmentIndex);
      },
      callGondola(segmentIndex, end) {
        callGondolaToStation(segmentIndex, end);
      },
      boardGondola(segmentIndex, end) {
        return boardGondola(segmentIndex, end);
      },
      dismountGondola(arrivalEnd) {
        dismountGondola(arrivalEnd);
      },
      stepSimulation(
        dt,
        playerPos = new THREE.Vector3(0, 1.65, 32),
        playerForward = new THREE.Vector3(0, 0, -1)
      ) {
        stepCore(dt);
        companion.update(dt, {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 0,
          idleSeconds: 0
        });
      }
    };

    return {
      update(dt: number) {
        stepCore(dt);
      },
      getStateSnapshot() {
        return {
          companionStageReady,
          seg1Powered: segments[0].powered,
          seg2Powered: segments[1].powered,
          seg3Powered: segments[2].powered,
          seg1Tension: Number(segments[0].tension.toFixed(2)),
          seg2Tension: Number(segments[1].tension.toFixed(2)),
          seg3Tension: Number(segments[2].tension.toFixed(2)),
          seg1State: segments[0].motionState,
          seg2State: segments[1].motionState,
          seg3State: segments[2].motionState,
          winchFireCount,
          ridingSegIndex,
          playerAttachedToVehicle,
          companionAttached: companion.getAttachedFrame?.() !== null,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },
      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const advance = (frames: number, pos: THREE.Vector3, onFrame?: () => void) => {
          for (let i = 0; i < frames; i++) {
            debugHandle.stepSimulation(1 / 30, pos);
            onFrame?.();
          }
        };

        // 1. Verify initial slack catenary sag & counterweight raised position
        const seg1 = segments[0];
        const initialSag = seg1.currentSag;
        const initialWeightY = seg1.counterweight.getWeightY();
        const slackVerified = initialSag >= 1.8 && seg1.tension === 0 && !seg1.powered;
        steps.push(`initial_slack=${slackVerified}(sag=${initialSag.toFixed(2)})`);

        // 2. Command companion for Segment 1 brake, fire winch, verify tension & sag reduction (and NO cascade to Seg 2)
        debugHandle.commandCompanion('d11_cmd_s1');
        advance(260, new THREE.Vector3(5.4, 3.85, 26));
        debugHandle.fireTensionWinch(0);
        advance(45, new THREE.Vector3(5.4, 3.85, 26));
        const tautSag = seg1.currentSag;
        const tautWeightY = seg1.counterweight.getWeightY();
        const tensionVerified =
          seg1.powered &&
          seg1.tension >= 0.99 &&
          tautSag < initialSag * 0.3 &&
          tautWeightY < initialWeightY - 1.5;
        const independentSegVerified = !segments[1].powered && !segments[2].powered;
        steps.push(
          `seg1_tension=${tensionVerified}(t=${seg1.tension.toFixed(2)},sag=${tautSag.toFixed(2)},independent=${independentSegVerified})`
        );

        // 3. Board Segment 1 from lower station: verify player attachToVehicle & companion attachToFrame
        const boarded = debugHandle.boardGondola(0, 'lower');
        const playerAttachVerified = boarded && playerAttachedToVehicle && attachVehicleCalls >= 1;
        const companionAttachVerified = companion.getAttachedFrame?.() === seg1.gondola;
        steps.push(`board_coop=player:${playerAttachVerified},companion:${companionAttachVerified}`);

        // 4. Ride Segment 1 uphill, observing state transitions (accelerating -> cruising -> braking -> docked_upper)
        const observedStates = new Set<GondolaMotionState>([seg1.motionState]);
        advance(165, new THREE.Vector3(-5.4, 9.85, 5.6), () => {
          observedStates.add(seg1.motionState);
        });
        const motionStatesVerified =
          observedStates.has('accelerating') &&
          observedStates.has('cruising') &&
          observedStates.has('braking') &&
          seg1.motionState === 'docked_upper';
        const dwellVerified = seg1.dwellTimer > 0 && seg1.dwellTimer <= STATION_DWELL_SEC;
        const arrivalCompanionPos = companion.getWorldPosition?.() ?? companion.root.position;
        const arrivalHorizDist = Math.hypot(
          arrivalCompanionPos.x - seg1.upperStation.companionStandPoint.x,
          arrivalCompanionPos.z - seg1.upperStation.companionStandPoint.z
        );
        const dismountVerified =
          ridingSegIndex === -1 &&
          !playerAttachedToVehicle &&
          detachVehicleCalls >= 1 &&
          companion.getAttachedFrame?.() === null &&
          arrivalHorizDist < 3.0 &&
          arrivalCompanionPos.y >= 5.5;
        steps.push(
          `ride_and_dismount=states:${motionStatesVerified},dwell:${dwellVerified}(${seg1.dwellTimer.toFixed(2)}s),dismount:${dismountVerified}`
        );

        // 5. Bidirectional call: recall Segment 1 back from upper station to lower station
        debugHandle.callGondola(0, 'lower');
        advance(165, new THREE.Vector3(5.4, 3.85, 26));
        const recallVerified = seg1.motionState === 'docked_lower' && seg1.progress === 0;
        steps.push(`bidirectional_recall=${recallVerified}`);

        // 6. Independently activate Segment 2 & Segment 3
        debugHandle.commandCompanion('d11_cmd_s2');
        advance(320, new THREE.Vector3(0, 7.65, 6));
        debugHandle.fireTensionWinch(1);
        advance(45, new THREE.Vector3(0, 7.65, 6));
        const seg2Verified = segments[1].powered && segments[1].tension >= 0.99 && !segments[2].powered;
        steps.push(`seg2=${seg2Verified}`);

        debugHandle.commandCompanion('d11_cmd_s3');
        advance(380, new THREE.Vector3(0, 13.65, -22));
        debugHandle.fireTensionWinch(2);
        advance(45, new THREE.Vector3(0, 13.65, -22));
        const seg3Verified = segments[2].powered && segments[2].tension >= 0.99;
        steps.push(`seg3=${seg3Verified}`);

        const passed =
          slackVerified &&
          tensionVerified &&
          independentSegVerified &&
          playerAttachVerified &&
          companionAttachVerified &&
          motionStatesVerified &&
          dwellVerified &&
          dismountVerified &&
          recallVerified &&
          seg2Verified &&
          seg3Verified &&
          winchFireCount > 0;

        return {
          passed,
          steps,
          details: {
            slackVerified,
            tensionVerified,
            independentSegVerified,
            playerAttachVerified,
            companionAttachVerified,
            motionStatesVerified,
            dwellVerified,
            dismountVerified,
            recallVerified,
            seg1Powered: segments[0].powered,
            seg2Powered: segments[1].powered,
            seg3Powered: segments[2].powered,
            seg1SlackSag: Number(initialSag.toFixed(2)),
            seg1TautSag: Number(tautSag.toFixed(2)),
            seg1DwellTimer: Number(seg1.dwellTimer.toFixed(2)),
            attachVehicleCalls,
            detachVehicleCalls,
            winchFireCount
          }
        };
      },
      dispose() {
        dismountGondola();
        ctx.audio.stopAmbience();
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.('d11_cmd_s1');
        ctx.unregisterCommandTarget?.('d11_cmd_s2');
        ctx.unregisterCommandTarget?.('d11_cmd_s3');
        for (const id of registeredStationIds) {
          ctx.unregisterInteractable(id);
        }
        router.cancel();
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d11CliffsideCableway;
