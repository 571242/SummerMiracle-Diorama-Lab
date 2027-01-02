import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  createMeshOcclusionChecker,
  evaluateDirectionalCone,
  evaluateMultiCone,
  type ConeTargetSpec,
  type DirectionalConeQuery
} from '../../engine/coop-mechanics';
import { disposeObjectTree } from '../../engine/palette';
import type {
  ActiveToolUseInfo,
  CompanionCommandInfo,
  CustomActionButton,
  DioramaContext,
  DioramaInstance,
  DioramaModule,
  RuntimeState,
  SelfTestResult
} from '../../engine/types';
import blueprintData from './blueprint.json';

const THEATER_COLORS = {
  wallPlum: 0x3b2d3d,
  wallCream: 0xe9dec9,
  woodWalnut: 0x5c3c28,
  oakStage: 0x8e6340,
  pitFloor: 0x26202b,
  velvetCrimson: 0x8f2436,
  velvetTrim: 0xd9a84e,
  brass: 0xd6a952,
  iron: 0x3a404c,
  amberBeam: 0xffc864,
  sapphireBeam: 0x6ecbff,
  roseGel: 0xf07ca2,
  scrimWarm: 0xf7eed8,
  bridgeShadow: 0x322b52,
  bridgeGold: 0xffd778,
  flatCanvas: 0xcab89d
} as const;

const CONE_HALF_ANGLE_RAD = THREE.MathUtils.degToRad(20);
const CONE_MAX_RANGE = 22;

export interface D25DebugHandle {
  aimPrimarySpotlight: (aligned: boolean) => void;
  rotatePuppetStand: (step?: number) => void;
  pullCounterweightRope: () => void;
  shiftGelScreen: (shifted?: boolean) => void;
  triggerActiveToolAt: (origin: THREE.Vector3, direction: THREE.Vector3) => void;
  triggerCompanionCommandOn: (targetId: 'd25_cmd_puppet_stand' | 'd25_cmd_gel_screen') => void;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const terrainHeight = (x: number, z: number): number => {
  // Recessed stage trapdoor gap pit (X in [-3, +3], Z in [-4, +1])
  if (Math.abs(x) < 2.85 && z > -3.95 && z < 0.95) {
    return -1.0;
  }
  return 0.0;
};

const blueprint = blueprintData as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = [
  'd25_auditorium_floor_r0_c0',
  'd25_auditorium_floor_r0_c1',
  'd25_auditorium_floor_r0_c2',
  'd25_auditorium_floor_r0_c3',
  'd25_auditorium_floor_r0_c4',
  'd25_auditorium_floor_r1_c0',
  'd25_auditorium_floor_r1_c1',
  'd25_auditorium_floor_r1_c2',
  'd25_auditorium_floor_r1_c3',
  'd25_auditorium_floor_r1_c4',
  'd25_backstage_deck_r0_c0',
  'd25_backstage_deck_r0_c1',
  'd25_backstage_deck_r0_c2',
  'd25_backstage_deck_r0_c3',
  'd25_backstage_deck_r0_c4',
  'd25_backstage_deck_r1_c0',
  'd25_backstage_deck_r1_c1',
  'd25_backstage_deck_r1_c2',
  'd25_backstage_deck_r1_c3',
  'd25_backstage_deck_r1_c4',
  'd25_flyloft_catwalk_slab_n',
  'd25_flyloft_catwalk_slab_s',
  'd25_west_gallery_slab_n',
  'd25_west_gallery_slab_s',
  'd25_balcony_box_slab_c0',
  'd25_balcony_box_slab_c1',
  'd25_balcony_box_slab_c2',
  'd25_balcony_box_slab_c3',
  'd25_spotlight_apron',
  'd25_spotlight_flyloft',
  'd25_puppet_stand_bridge',
  'd25_blocking_flat',
  'd25_shadow_bridge',
  'd25_velvet_scrim',
  'd25_gel_screen_finale'
];

export const d25ShadowPuppetTheater: DioramaModule = {
  meta: {
    id: 'd25_shadow_puppet_theater',
    title: 'D25 · 幕后光影皮影剧场（Shadow Puppet Theater Co-op）',
    subtitle: '三层封闭剧场内操控聚光灯与配重拉绳，[F] 指挥 AI 同伴转动幕后皮影与滤光屏，投射光影桥并拉开终局丝绒大幕。',
    theme: '封闭暖光剧场 · 非对称皮影光影协作',
    mechanics: ['聚光灯锥瞄准', '景片遮挡判定', '同伴皮影旋转', '吊杆配重拉绳', '光影桥实体化', '双光束大幕终局'],
    tags: ['3D', 'interior', 'co-op', 'theater', 'shadow-puzzle', 'expansion-assets'],
    inspirations: ['It Takes Two', 'Shadowmatic', 'Contrast'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 11.5],
    spawnLookAt: [0, 2.2, -6],
    boundsRadius: 28
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('bells');

    const atmosphere = ctx.applyAtmosphere?.('twilight', {
      shadowFrustumExtent: 30,
      practicalLights: [
        {
          position: [-8.8, 3.8, 6.0],
          color: THEATER_COLORS.amberBeam,
          intensity: 3.0,
          distance: 16,
          decay: 1.6,
          backingPlane: { width: 1.8, height: 2.2, offset: [-0.25, 0, 0], rotationY: Math.PI / 2, color: THEATER_COLORS.wallPlum }
        },
        {
          position: [8.8, 3.8, 6.0],
          color: THEATER_COLORS.amberBeam,
          intensity: 3.0,
          distance: 16,
          decay: 1.6,
          backingPlane: { width: 1.8, height: 2.2, offset: [0.25, 0, 0], rotationY: -Math.PI / 2, color: THEATER_COLORS.wallPlum }
        },
        {
          position: [0, 5.4, -3.5],
          color: 0xffd599,
          intensity: 3.6,
          distance: 18,
          decay: 1.5,
          backingPlane: { width: 2.4, height: 1.2, offset: [0, 0.3, 0], rotationY: 0, color: THEATER_COLORS.woodWalnut }
        },
        {
          position: [0, 5.0, 12.2],
          color: THEATER_COLORS.amberBeam,
          intensity: 2.4,
          distance: 14,
          decay: 1.6,
          backingPlane: { width: 2.2, height: 1.8, offset: [0, 0, 0.25], rotationY: 0, color: THEATER_COLORS.wallPlum }
        }
      ]
    });

    const root = new THREE.Group();
    root.name = 'd25_shadow_puppet_theater_root';
    ctx.scene.add(root);

    // Apply Godot expansion blueprint with auto-colliders (excluding custom dynamic stagecraft & open catwalk envelopes)
    const built = ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        'd25_spiral_stair_west',
        'd25_east_balcony_stair_low',
        'd25_fly_rope_pulley'
      ]
    });

    // === Shared Materials ===
    const wallMat = ctx.materials.matte(THEATER_COLORS.wallPlum, { surface: 'plaster' });
    const wainscotMat = ctx.materials.toon(THEATER_COLORS.woodWalnut, { surface: 'timber' });
    const stageDeckMat = ctx.materials.toon(THEATER_COLORS.oakStage, { surface: 'timber' });
    const pitMat = ctx.materials.matte(THEATER_COLORS.pitFloor, { surface: 'stone' });
    const brassMat = ctx.materials.matte(THEATER_COLORS.brass);
    const ironMat = ctx.materials.matte(THEATER_COLORS.iron);
    const velvetMat = ctx.materials.toon(THEATER_COLORS.velvetCrimson);
    const goldTrimMat = ctx.materials.glow(THEATER_COLORS.velvetTrim, 0.45);
    const glassMat = ctx.materials.glass(0xdbeeff, 0.22);

    const addBox = (
      parent: THREE.Object3D,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      castShadow = true
    ): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };

    // =========================================================================
    // 1. ENCLOSED THREE-TIER THEATER ARCHITECTURE
    //    Tier 0 (Y = 0.0m): Auditorium, Stage Apron, Stage Pit, Backstage Deck
    //    Tier 1 (Y = +3.0m): Backstage Fly-Loft Catwalk
    //    Tier 2 (Y = +3.0m): Audience Balcony Box & West Connecting Gallery
    // =========================================================================
    const archGroup = new THREE.Group();
    archGroup.name = 'd25_theater_architecture';
    root.add(archGroup);

    // Foundation / Stage Pit Floor (Y = -1.0m)
    addBox(archGroup, 21.2, 0.6, 28.4, 0, -1.3, 1.5, pitMat, false);

    // Tier 0 Walkable Floor Decks (leaving central stage gap pit open at X: -3..+3, Z: -4..+1)
    // Auditorium & Front Apron (Z: +1..+15.4)
    addBox(archGroup, 20.8, 1.0, 14.4, 0, -0.5, 8.2, stageDeckMat, false);
    ctx.collision?.addWalkable({
      id: 'd25_walk_auditorium',
      kind: 'box',
      center: [0, -1.0, 8.2],
      size: [20.8, 1.0, 14.4]
    });

    // Backstage Puppet Deck (Z: -12.4..-4.0)
    addBox(archGroup, 20.8, 1.0, 8.4, 0, -0.5, -8.2, stageDeckMat, false);
    ctx.collision?.addWalkable({
      id: 'd25_walk_backstage',
      kind: 'box',
      center: [0, -1.0, -8.2],
      size: [20.8, 1.0, 8.4]
    });

    // West Stage Wing (X: -10.4..-3.0, Z: -4..+1, width 7.4m >= 2.0m)
    addBox(archGroup, 7.4, 1.0, 5.0, -6.7, -0.5, -1.5, stageDeckMat, false);
    ctx.collision?.addWalkable({
      id: 'd25_walk_wing_west',
      kind: 'box',
      center: [-6.7, -1.0, -1.5],
      size: [7.4, 1.0, 5.0]
    });

    // East Stage Wing (X: +3.0..+10.4, Z: -4..+1, width 7.4m >= 2.0m)
    addBox(archGroup, 7.4, 1.0, 5.0, 6.7, -0.5, -1.5, stageDeckMat, false);
    ctx.collision?.addWalkable({
      id: 'd25_walk_wing_east',
      kind: 'box',
      center: [6.7, -1.0, -1.5],
      size: [7.4, 1.0, 5.0]
    });

    // Warm red carpet aisle down auditorium center
    addBox(archGroup, 2.6, 0.03, 12.4, 0, 0.015, 8.8, velvetMat, false);

    // Enclosed Outer Theater Walls (X = ±10.4, Z = -12.4, Z = +15.4, height 7.8m)
    addBox(archGroup, 0.4, 7.8, 28.2, -10.4, 3.9, 1.5, wallMat);
    addBox(archGroup, 0.4, 7.8, 28.2, 10.4, 3.9, 1.5, wallMat);
    addBox(archGroup, 21.2, 7.8, 0.4, 0, 3.9, -12.4, wallMat);
    addBox(archGroup, 21.2, 7.8, 0.4, 0, 3.9, 15.4, wallMat);

    // Lower walnut wainscoting trim along walls
    addBox(archGroup, 0.14, 1.2, 27.6, -10.12, 0.6, 1.5, wainscotMat, false);
    addBox(archGroup, 0.14, 1.2, 27.6, 10.12, 0.6, 1.5, wainscotMat, false);
    addBox(archGroup, 20.4, 1.2, 0.14, 0, 0.6, 15.12, wainscotMat, false);

    // Static Wall Blockers
    ctx.collision?.addBlocker({ id: 'd25_wall_west', center: [-10.4, 0, 1.5], size: [0.5, 7.8, 28.2] });
    ctx.collision?.addBlocker({ id: 'd25_wall_east', center: [10.4, 0, 1.5], size: [0.5, 7.8, 28.2] });
    ctx.collision?.addBlocker({ id: 'd25_wall_north', center: [0, 0, -12.4], size: [21.2, 7.8, 0.5] });
    ctx.collision?.addBlocker({ id: 'd25_wall_south', center: [0, 0, 15.4], size: [21.2, 7.8, 0.5] });

    // Coffered Roof Perimeter + Overhead Fly-Loft Trusses + Central Glazed Skylight (for crisp orbit view)
    addBox(archGroup, 21.2, 0.3, 6.0, 0, 7.8, -9.5, wainscotMat, false);
    addBox(archGroup, 21.2, 0.3, 6.0, 0, 7.8, 12.5, wainscotMat, false);
    addBox(archGroup, 4.4, 0.3, 16.4, -8.4, 7.8, 1.5, wainscotMat, false);
    addBox(archGroup, 4.4, 0.3, 16.4, 8.4, 7.8, 1.5, wainscotMat, false);
    for (const tz of [-5.0, -1.0, 3.0, 7.0]) {
      addBox(archGroup, 20.2, 0.24, 0.26, 0, 7.55, tz, wainscotMat, false);
    }
    const skylight = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 16.2), glassMat);
    skylight.rotation.x = Math.PI / 2;
    skylight.position.set(0, 7.9, 1.5);
    archGroup.add(skylight);

    // Ornate Proscenium Arch Columns at Z = +2.4 (leaving wide 9.6m center opening & 2.6m side wings)
    addBox(archGroup, 0.9, 6.6, 0.8, -5.2, 3.3, 2.4, wainscotMat);
    addBox(archGroup, 0.9, 6.6, 0.8, 5.2, 3.3, 2.4, wainscotMat);
    addBox(archGroup, 11.6, 0.9, 0.9, 0, 6.4, 2.4, velvetMat);
    addBox(archGroup, 11.2, 0.16, 0.96, 0, 5.95, 2.4, goldTrimMat, false);
    ctx.collision?.addBlocker({ id: 'd25_proscenium_w', center: [-5.2, 0, 2.4], size: [0.9, 6.6, 0.8] });
    ctx.collision?.addBlocker({ id: 'd25_proscenium_e', center: [5.2, 0, 2.4], size: [0.9, 6.6, 0.8] });

    // === Tier 1: Backstage Fly-Loft Catwalk (Y = +3.0m) ===
    // West Fly-Loft Deck: X in [-9.8, -3.4], Z in [-11.0, -1.0] (width 6.4m)
    addBox(archGroup, 6.4, 0.28, 10.0, -6.6, 2.86, -6.0, wainscotMat);
    ctx.collision?.addWalkable({
      id: 'd25_walk_flyloft_catwalk',
      kind: 'platform',
      center: [-6.6, 2.72, -6.0],
      size: [6.4, 0.28, 10.0]
    });
    // Support posts under fly-loft catwalk
    for (const [px, pz] of [[-9.4, -10.4], [-3.8, -10.4], [-3.8, -1.6], [-9.4, -1.6]]) {
      addBox(archGroup, 0.26, 2.85, 0.26, px, 1.425, pz, ironMat);
    }

    // West Connecting Gallery Catwalk (Y = +3.0m): X in [-9.8, -6.2], Z in [-1.0, +9.0] (width 3.6m >= 2.0m)
    addBox(archGroup, 3.6, 0.28, 10.0, -8.0, 2.86, 4.0, wainscotMat);
    ctx.collision?.addWalkable({
      id: 'd25_walk_west_gallery',
      kind: 'platform',
      center: [-8.0, 2.72, 4.0],
      size: [3.6, 0.28, 10.0]
    });
    // Gallery safety rail along X = -6.3
    addBox(archGroup, 0.1, 1.0, 9.8, -6.3, 3.5, 4.0, brassMat, false);
    ctx.collision?.addBlocker({ id: 'd25_rail_west_gallery', center: [-6.3, 3.0, 4.0], size: [0.16, 1.0, 9.8] });

    // === Tier 2: Audience Balcony Box (Y = +3.0m) ===
    // X in [-9.8, +9.8], Z in [+9.0, +15.0]
    addBox(archGroup, 19.6, 0.32, 6.0, 0, 2.84, 12.0, wainscotMat);
    addBox(archGroup, 19.6, 0.24, 0.32, 0, 3.06, 9.05, goldTrimMat, false);
    ctx.collision?.addWalkable({
      id: 'd25_walk_balcony_box',
      kind: 'platform',
      center: [0, 2.68, 12.0],
      size: [19.6, 0.32, 6.0]
    });
    for (const bx of [-8.8, -3.2, 3.2, 8.8]) {
      addBox(archGroup, 0.28, 2.8, 0.28, bx, 1.4, 9.3, wainscotMat);
    }

    // Walkable Stair Volumes connecting Y = 0.0m <-> Y = +3.0m
    // West Backstage Stair (adjacent to bookcafe_iron_spiral_stair at X = -8, Z = -10)
    addBox(archGroup, 2.4, 0.2, 5.2, -8.2, 1.5, -7.8, stageDeckMat, false);
    ctx.collision?.addWalkable({
      id: 'd25_walk_west_stair',
      kind: 'stairs',
      center: [-8.2, 0, -7.8],
      size: [2.4, 3.0, 5.4],
      rampAxis: '+z'
    });
    // East Balcony Stair (X = +8, Z: +3..+9 ascending +z to balcony)
    ctx.collision?.addWalkable({
      id: 'd25_walk_east_stair',
      kind: 'stairs',
      center: [8.0, 0, 6.2],
      size: [2.4, 3.0, 5.6],
      rampAxis: '+z'
    });

    // =========================================================================
    // 2. HERO STAGECRAFT MECHANISMS
    // =========================================================================

    // --- Helper: Spotlight Carriage Builder ---
    const buildSpotlightCarriage = (
      x: number,
      y: number,
      z: number,
      beamColor: number
    ) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);

      // Wheeled wooden carriage base
      addBox(group, 1.0, 0.22, 1.1, 0, 0.2, 0, wainscotMat);
      for (const [wx, wz] of [[-0.42, -0.4], [0.42, -0.4], [-0.42, 0.4], [0.42, 0.4]]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 10), ironMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.14, wz);
        group.add(wheel);
      }

      // Pedestal post
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.25, 10), ironMat);
      post.position.y = 0.85;
      group.add(post);

      // Aimable lamp head pivot
      const headPivot = new THREE.Group();
      headPivot.position.set(0, 1.55, 0);
      group.add(headPivot);

      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.72, 12), brassMat);
      housing.rotation.x = Math.PI / 2;
      headPivot.add(housing);

      const lensMat = ctx.materials.glow(beamColor, 1.8);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.22, 12), lensMat);
      lens.position.z = -0.37;
      lens.rotation.y = Math.PI;
      headPivot.add(lens);

      // Volumetric light cone pointing along -Z in headPivot local space
      const beamLen = 13.5;
      const beamGeo = new THREE.ConeGeometry(2.4, beamLen, 16, 1, true);
      beamGeo.translate(0, -beamLen / 2, 0);
      beamGeo.rotateX(Math.PI / 2);
      const beamMat = new THREE.MeshBasicMaterial({
        color: beamColor,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const beamCone = new THREE.Mesh(beamGeo, beamMat);
      beamCone.position.z = -0.38;
      headPivot.add(beamCone);

      root.add(group);
      return { group, headPivot, beamCone, beamMat, lensMat };
    };

    // Spotlight #1 (Main Stage Apron, Amber Primary Beam)
    const spot1 = buildSpotlightCarriage(-2.0, 0.0, 4.0, THEATER_COLORS.amberBeam);
    // Spotlight #2 (Fly-Loft Catwalk, Sapphire/Rose Finale Beam)
    const spot2 = buildSpotlightCarriage(-4.0, 3.0, -2.0, THEATER_COLORS.sapphireBeam);

    // --- Articulated Puppet Cutout Stand #1 (Backstage at (0, 0, -5.0)) ---
    const puppetStandGroup = new THREE.Group();
    puppetStandGroup.position.set(0, 0, -5.0);
    addBox(puppetStandGroup, 1.4, 0.24, 0.85, 0, 0.12, 0, wainscotMat);
    const puppetTurntable = new THREE.Group();
    puppetTurntable.position.set(0, 0.24, 0);
    puppetStandGroup.add(puppetTurntable);

    const puppetRingMat = ctx.materials.glow(THEATER_COLORS.brass, 0.4);
    const puppetRing = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 8, 24), puppetRingMat);
    puppetRing.rotation.x = Math.PI / 2;
    puppetRing.position.y = 0.04;
    puppetTurntable.add(puppetRing);

    // Articulated frame + silhouetted bridge-arch cutout & amber gel pane
    addBox(puppetTurntable, 0.12, 1.9, 0.12, -0.64, 0.95, 0, wainscotMat);
    addBox(puppetTurntable, 0.12, 1.9, 0.12, 0.64, 0.95, 0, wainscotMat);
    addBox(puppetTurntable, 1.4, 0.14, 0.14, 0, 1.9, 0, brassMat);
    // Shadow bridge arch silhouette bars
    addBox(puppetTurntable, 1.16, 0.22, 0.08, 0, 0.92, 0, ironMat);
    addBox(puppetTurntable, 0.16, 0.65, 0.08, -0.38, 1.32, 0, ironMat);
    addBox(puppetTurntable, 0.16, 0.65, 0.08, 0.38, 1.32, 0, ironMat);
    const amberGelPane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.14, 1.65),
      new THREE.MeshBasicMaterial({
        color: THEATER_COLORS.amberBeam,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide
      })
    );
    amberGelPane.position.set(0, 1.05, 0);
    puppetTurntable.add(amberGelPane);
    root.add(puppetStandGroup);

    // --- Color Gel Filter Screen #2 (Lower Stage East at (4.0, 0, -6.0)) ---
    const gelScreenGroup = new THREE.Group();
    gelScreenGroup.position.set(4.0, 0, -6.0);
    addBox(gelScreenGroup, 1.6, 0.18, 0.6, 0, 0.09, 0, wainscotMat);
    addBox(gelScreenGroup, 0.1, 2.1, 0.1, -0.75, 1.1, 0, brassMat);
    addBox(gelScreenGroup, 0.1, 2.1, 0.1, 0.75, 1.1, 0, brassMat);
    addBox(gelScreenGroup, 1.6, 0.1, 0.1, 0, 2.15, 0, brassMat);
    const gelScreenMat = new THREE.MeshBasicMaterial({
      color: THEATER_COLORS.roseGel,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide
    });
    const gelScreenPane = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.9), gelScreenMat);
    gelScreenPane.position.set(0, 1.12, 0);
    gelScreenGroup.add(gelScreenPane);
    root.add(gelScreenGroup);

    // --- Blocking Scenic Flat (Starts lowered at (-2.0, 0.0, -6.0), occluding Spot #2 -> Scrim) ---
    const blockingFlatGroup = new THREE.Group();
    blockingFlatGroup.name = 'd25_blocking_flat_group';
    blockingFlatGroup.position.set(-2.0, 0.0, -6.0);
    const flatCanvasMat = ctx.materials.matte(THEATER_COLORS.flatCanvas, { surface: 'plaster' });
    const blockingFlatMesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.6, 0.36), flatCanvasMat);
    blockingFlatMesh.position.set(0, 1.8, 0);
    blockingFlatMesh.castShadow = true;
    blockingFlatMesh.receiveShadow = true;
    blockingFlatGroup.add(blockingFlatMesh);
    // Wooden frame trim & rigging ropes up to fly loft
    addBox(blockingFlatGroup, 3.3, 0.14, 0.42, 0, 3.62, 0, wainscotMat, false);
    addBox(blockingFlatGroup, 3.3, 0.14, 0.42, 0, 0.08, 0, wainscotMat, false);
    const ropeL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 3.8, 6), brassMat);
    ropeL.position.set(-1.3, 5.5, 0);
    const ropeR = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 3.8, 6), brassMat);
    ropeR.position.set(1.3, 5.5, 0);
    blockingFlatGroup.add(ropeL, ropeR);
    root.add(blockingFlatGroup);

    // --- 3D Shadow Projection Bridge (Spans stage pit X: -1.5..+1.5, Z: -4.1..+1.1) ---
    const shadowBridgeGroup = new THREE.Group();
    shadowBridgeGroup.position.set(0, 0, -1.5);
    const bridgeDeckMat = ctx.materials.toon(THEATER_COLORS.bridgeShadow, {
      emissive: THEATER_COLORS.bridgeGold,
      emissiveIntensity: 0.15,
      transparent: true,
      opacity: 0.22
    });
    const bridgeDeckMesh = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.28, 5.2), bridgeDeckMat);
    bridgeDeckMesh.position.y = -0.14;
    bridgeDeckMesh.receiveShadow = true;
    shadowBridgeGroup.add(bridgeDeckMesh);

    const bridgeEdgeMat = ctx.materials.glow(THEATER_COLORS.bridgeGold, 0.35);
    const bridgeEdgeL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 5.2), bridgeEdgeMat);
    bridgeEdgeL.position.set(-1.44, 0.02, 0);
    const bridgeEdgeR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 5.2), bridgeEdgeMat);
    bridgeEdgeR.position.set(1.44, 0.02, 0);
    shadowBridgeGroup.add(bridgeEdgeL, bridgeEdgeR);
    root.add(shadowBridgeGroup);

    // Dynamic WalkableVolume for the Shadow Bridge (starts DISABLED until Act 1 alignment!)
    const SHADOW_BRIDGE_WALK_ID = 'd25_walk_shadow_bridge';
    ctx.collision?.addWalkable({
      id: SHADOW_BRIDGE_WALK_ID,
      kind: 'platform',
      center: [0, -0.28, -1.5],
      size: [3.0, 0.28, 5.2],
      enabled: false
    });

    // --- Backstage Translucent Shadow Scrim & Grand Velvet Curtain (Z = -10.5) ---
    const scrimGroup = new THREE.Group();
    scrimGroup.position.set(0, 0, -10.5);
    // Frame pillars
    addBox(scrimGroup, 0.35, 5.4, 0.4, -5.0, 2.7, 0, wainscotMat);
    addBox(scrimGroup, 0.35, 5.4, 0.4, 5.0, 2.7, 0, wainscotMat);
    addBox(scrimGroup, 10.6, 0.45, 0.5, 0, 5.35, 0, wainscotMat);

    // Translucent luminous shadow scrim
    const scrimMat = ctx.materials.toon(THEATER_COLORS.scrimWarm, {
      emissive: THEATER_COLORS.amberBeam,
      emissiveIntensity: 0.28,
      transparent: true,
      opacity: 0.92
    });
    const scrimScreen = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 4.9), scrimMat);
    scrimScreen.position.set(0, 2.55, 0);
    scrimGroup.add(scrimScreen);

    // Projected finale silhouette emblem on the scrim (glows brightly when dual beams converge)
    const finaleEmblemMat = ctx.materials.glow(THEATER_COLORS.bridgeGold, 0.25);
    const finaleEmblem = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 10, 28), finaleEmblemMat);
    finaleEmblem.position.set(0, 2.45, 0.06);
    scrimGroup.add(finaleEmblem);

    // Grand Velvet Curtain Halves (part & rise on finale!)
    const curtainLeft = new THREE.Mesh(new THREE.BoxGeometry(4.8, 5.0, 0.22), velvetMat);
    curtainLeft.position.set(-2.4, 2.55, 0.35);
    const curtainRight = new THREE.Mesh(new THREE.BoxGeometry(4.8, 5.0, 0.22), velvetMat);
    curtainRight.position.set(2.4, 2.55, 0.35);
    scrimGroup.add(curtainLeft, curtainRight);
    root.add(scrimGroup);

    // =========================================================================
    // 3. STATE, OCCLUSION CHECKER, AND CONE TARGETING
    // =========================================================================
    const SPOT1_ORIGIN = new THREE.Vector3(-2.0, 1.55, 4.0);
    const SPOT2_ORIGIN = new THREE.Vector3(-4.0, 4.55, -2.0);
    const PUPPET_TARGET_POS = new THREE.Vector3(0.0, 1.55, -5.0);
    const SCRIM_FINALE_POS = new THREE.Vector3(0.0, 2.2, -10.5);

    const coneTargets: ConeTargetSpec[] = [
      { id: 'puppet_cutout', position: PUPPET_TARGET_POS, radius: 0.9 },
      { id: 'scrim_finale', position: SCRIM_FINALE_POS, radius: 1.1 }
    ];

    // Raycast adapter with headless Three.js fallback when ctx.raycast is omitted in unit tests
    const fallbackRaycaster = new THREE.Raycaster();
    const raycastFn = (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      targets?: THREE.Object3D | THREE.Object3D[],
      maxDist = 30
    ): THREE.Intersection[] => {
      if (ctx.raycast) {
        return ctx.raycast(origin, dir, targets, maxDist);
      }
      fallbackRaycaster.set(origin, dir);
      fallbackRaycaster.far = maxDist;
      const list = !targets ? [root] : Array.isArray(targets) ? targets : [targets];
      return fallbackRaycaster.intersectObjects(list, true);
    };

    const occlusionChecker = createMeshOcclusionChecker(raycastFn, [blockingFlatMesh]);

    // Interactive Gameplay State
    let spot1Aligned = false;
    let spot1CurrentYaw = THREE.MathUtils.degToRad(34); // starts aimed off-axis toward stage left
    let puppetStep = 0; // 0..3 (aligned at step === 2, i.e., 180° flush facing spotlight)
    let puppetCurrentRad = 0;
    let shadowBridgeSolidified = false;
    let blockingFlatLifted = false;
    let blockingFlatLiftProgress = 0;
    let gelScreenShifted = false;
    let gelScreenSlideProgress = 0;
    let finaleUnlocked = false;
    let curtainOpenProgress = 0;
    let lastSpot2Occluded = true;
    let activeToolUseCount = 0;
    let companionCommandCount = 0;
    let disposed = false;

    const companion = ctx.createCompanion([2.4, 0, 8.2]);
    companion.setState('follow');

    const getSpot1Direction = (): THREE.Vector3 => {
      // Aligned direction points from SPOT1_ORIGIN (-2, 1.55, 4) through PUPPET_TARGET_POS (0, 1.55, -5)
      const dir = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), spot1CurrentYaw);
      return dir.normalize();
    };

    const getSpot2Direction = (): THREE.Vector3 => {
      return new THREE.Vector3().subVectors(SCRIM_FINALE_POS, SPOT2_ORIGIN).normalize();
    };

    const SPOT1_ALIGNED_YAW = Math.atan2(
      SPOT1_ORIGIN.x - PUPPET_TARGET_POS.x,
      SPOT1_ORIGIN.z - PUPPET_TARGET_POS.z
    ); // ~ -0.2187 rad so local -Z points directly at (0, 1.55, -5)

    // Orient Spot #2 permanently toward the scrim finale receptor
    const spot2LookDir = getSpot2Direction();
    spot2.headPivot.lookAt(SPOT2_ORIGIN.clone().add(spot2LookDir.clone().multiplyScalar(-1)));

    const updateHud = () => {
      ctx.hud.setObjectives([
        { id: 'obj_bridge', label: '瞄准舞台聚光灯 [Q] 并指挥同伴 [F] 旋转皮影，实体化光影桥', done: shadowBridgeSolidified },
        { id: 'obj_rope', label: '登上 +3.0m 吊杆天桥，拉动配重拉绳吊起遮挡景片', done: blockingFlatLifted },
        { id: 'obj_finale', label: '指挥同伴 [F] 移位下层彩色滤光屏，双光束汇聚拉开丝绒大幕', done: finaleUnlocked }
      ]);

      const badge = finaleUnlocked
        ? '终局大幕已拉开 ✨'
        : blockingFlatLifted
          ? '天桥光路已畅通 · 待移位滤光屏'
          : shadowBridgeSolidified
            ? '光影桥已实体化 · 前往 +3m 天桥'
            : '剧场排演中 · [Q]聚光 / [F]同伴';
      ctx.hud.setStatusBadge(badge);

      const actions: CustomActionButton[] = [
        {
          id: 'd25_aim_spotlight',
          label: spot1Aligned ? '聚光灯已对准' : '瞄准台口聚光灯',
          active: spot1Aligned,
          onClick: () => togglePrimarySpotlight()
        },
        {
          id: 'd25_cmd_puppet',
          label: puppetStep === 2 ? '皮影已对齐' : '同伴旋转皮影 [F]',
          active: puppetStep === 2,
          onClick: () => commandRotatePuppet()
        },
        {
          id: 'd25_pull_rope',
          label: blockingFlatLifted ? '景片已吊起' : '拉动天桥配重绳',
          active: blockingFlatLifted,
          onClick: () => pullCounterweightRope()
        },
        {
          id: 'd25_cmd_gel',
          label: gelScreenShifted ? '滤光屏已就位' : '同伴移位滤光屏 [F]',
          active: gelScreenShifted,
          onClick: () => commandShiftGelScreen()
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    const togglePrimarySpotlight = (forceAligned?: boolean) => {
      spot1Aligned = forceAligned !== undefined ? forceAligned : !spot1Aligned;
      ctx.audio.playInteract();
      if (spot1Aligned) {
        ctx.hud.showToast('主舞台聚光灯已锁定幕后皮影立架！', 2200);
      } else {
        ctx.hud.showToast('聚光灯已偏转回侧幕位置。', 1800);
      }
      updateHud();
    };

    const commandRotatePuppet = (explicitStep?: number) => {
      companionCommandCount++;
      puppetStep = explicitStep !== undefined ? ((explicitStep % 4) + 4) % 4 : (puppetStep + 1) % 4;
      const arrival = new THREE.Vector3(1.4, 0, -5.0);
      companion.commandHold?.(
        arrival,
        puppetStep === 2 ? '皮影桥梁剪影已经对齐光轴啦！' : `旋转皮影立架至 ${puppetStep * 90}°！`
      );
      ctx.audio.playCommandDispatch?.();
      ctx.audio.playInteract();
      updateHud();
    };

    const pullCounterweightRope = () => {
      if (blockingFlatLifted) {
        ctx.hud.showToast('配重景片已经升入吊杆井，光路畅通！', 1800);
        return;
      }
      blockingFlatLifted = true;
      ctx.audio.playInteract();
      ctx.audio.playChime(1);
      ctx.hud.showToast('配重拉绳启动！幕后遮挡景片升入吊杆井。', 2600);
      updateHud();
    };

    const commandShiftGelScreen = (forceShifted?: boolean) => {
      companionCommandCount++;
      gelScreenShifted = forceShifted !== undefined ? forceShifted : !gelScreenShifted;
      const arrival = new THREE.Vector3(2.4, 0, -6.2);
      companion.commandHold?.(
        arrival,
        gelScreenShifted ? '彩色滤光屏已推入双光束交汇点！' : '已将彩色滤光屏移回侧翼。'
      );
      ctx.audio.playCommandDispatch?.();
      ctx.audio.playInteract();
      updateHud();
    };

    // =========================================================================
    // 4. REGISTER INTERACTABLES, COMMAND TARGETS ([F]), AND ACTIVE TOOL ([Q])
    // =========================================================================
    const INTERACTABLE_IDS = [
      'd25_int_spotlight_apron',
      'd25_int_fly_rope',
      'd25_int_puppet_stand',
      'd25_int_gel_screen'
    ];

    const flyRopeAnchor =
      built.objectsById.get('d25_fly_rope_pulley') ??
      (() => {
        const anchor = new THREE.Object3D();
        anchor.position.set(-6.0, 4.2, -6.0);
        root.add(anchor);
        return anchor;
      })();

    ctx.registerInteractable({
      id: 'd25_int_spotlight_apron',
      label: '调整台口聚光灯滑车 [E/Q]',
      object: spot1.group,
      radius: 3.2,
      onInteract: () => togglePrimarySpotlight()
    });

    ctx.registerInteractable({
      id: 'd25_int_fly_rope',
      label: '拉动吊杆配重滑轮绳 [E/Q]',
      object: flyRopeAnchor,
      radius: 3.2,
      onInteract: () => pullCounterweightRope()
    });

    ctx.registerInteractable({
      id: 'd25_int_puppet_stand',
      label: '转动幕后皮影立架 [E/F]',
      object: puppetStandGroup,
      radius: 2.8,
      onInteract: () => commandRotatePuppet()
    });

    ctx.registerInteractable({
      id: 'd25_int_gel_screen',
      label: '移位下层彩色滤光屏 [E/F]',
      object: gelScreenGroup,
      radius: 2.8,
      onInteract: () => commandShiftGelScreen()
    });

    const COMMAND_TARGET_IDS = ['d25_cmd_puppet_stand', 'd25_cmd_gel_screen'];

    ctx.registerCommandTarget?.({
      id: 'd25_cmd_puppet_stand',
      label: '关节皮影立架',
      actionVerb: '旋转皮影',
      object: puppetStandGroup,
      position: new THREE.Vector3(0, 1.1, -5.0),
      ringPosition: new THREE.Vector3(0, 0.04, -5.0),
      arrivalPoint: new THREE.Vector3(1.4, 0, -5.0),
      safeRetreatAnchor: new THREE.Vector3(2.4, 0, 5.0),
      radius: 1.8,
      speech: '交给我来转动皮影剪纸！',
      onCommand: () => commandRotatePuppet()
    });

    ctx.registerCommandTarget?.({
      id: 'd25_cmd_gel_screen',
      label: '彩色滤光屏',
      actionVerb: '移位滤光屏',
      object: gelScreenGroup,
      position: new THREE.Vector3(4.0, 1.1, -6.0),
      ringPosition: new THREE.Vector3(4.0, 0.04, -6.0),
      arrivalPoint: new THREE.Vector3(2.4, 0, -6.2),
      safeRetreatAnchor: new THREE.Vector3(4.5, 0, 4.0),
      radius: 1.8,
      speech: '我把彩色滤光屏推到光路里！',
      onCommand: () => commandShiftGelScreen(true)
    });

    const handleActiveTool = (info: ActiveToolUseInfo) => {
      activeToolUseCount++;
      // If player is on/near the fly-loft catwalk (Y >= 2.2) or aiming toward the counterweight pulley, pull rope
      const pulleyPos = new THREE.Vector3(-6.0, 4.0, -6.0);
      const toPulley = new THREE.Vector3().subVectors(pulleyPos, info.origin);
      const distPulley = toPulley.length();
      const aimedAtPulley =
        distPulley < 7.0 && toPulley.normalize().dot(info.direction) > 0.72;

      if (aimedAtPulley || (info.origin.y >= 2.4 && distPulley < 5.0)) {
        pullCounterweightRope();
      } else {
        togglePrimarySpotlight();
      }
    };

    const unsubActiveTool = ctx.onActiveToolUse?.(handleActiveTool);

    const handleCompanionCommand = (info: CompanionCommandInfo) => {
      if (info.targetId === 'd25_cmd_puppet_stand') {
        commandRotatePuppet();
        return;
      }
      if (info.targetId === 'd25_cmd_gel_screen') {
        commandShiftGelScreen(true);
        return;
      }
      // Fallback: if no specific target resolved, advance the next needed companion stagecraft action
      if (puppetStep !== 2) {
        commandRotatePuppet();
      } else if (!gelScreenShifted) {
        commandShiftGelScreen(true);
      }
    };

    const unsubCompanionCmd = ctx.onCompanionCommand?.(handleCompanionCommand);

    // =========================================================================
    // 5. SIMULATION & OPTICAL CONE EVALUATION LOOP
    // =========================================================================
    const evaluateOpticalStagecraft = () => {
      blockingFlatGroup.updateMatrixWorld(true);
      blockingFlatMesh.updateMatrixWorld(true);

      const spot1Query: DirectionalConeQuery = {
        origin: SPOT1_ORIGIN,
        direction: getSpot1Direction(),
        halfAngleRad: CONE_HALF_ANGLE_RAD,
        maxRange: CONE_MAX_RANGE,
        isOccluded: occlusionChecker
      };

      const spot2Query: DirectionalConeQuery = {
        origin: SPOT2_ORIGIN,
        direction: getSpot2Direction(),
        halfAngleRad: CONE_HALF_ANGLE_RAD,
        maxRange: CONE_MAX_RANGE,
        isOccluded: occlusionChecker
      };

      // Act 1: Single directional cone from Spotlight #1 -> Puppet Cutout
      const spot1Eval = evaluateDirectionalCone(spot1Query, coneTargets);
      const spot1HitsPuppet = spot1Eval.hitIds.has('puppet_cutout');
      const spot1HitsScrim = spot1Eval.hitIds.has('scrim_finale');

      if (!shadowBridgeSolidified && spot1Aligned && spot1HitsPuppet && puppetStep === 2) {
        shadowBridgeSolidified = true;
        ctx.collision?.setWalkableEnabled(SHADOW_BRIDGE_WALK_ID, true);
        ctx.audio.playChime(0);
        ctx.hud.showToast('光影对齐！3D 舞台光影桥已实体化，可以通行幕后！', 3000);
        updateHud();
      }

      // Act 2: Evaluate Spot #2 occlusion against the movable blocking scenic flat
      const spot2Eval = evaluateDirectionalCone(spot2Query, [coneTargets[1]]);
      lastSpot2Occluded = spot2Eval.occludedIds.has('scrim_finale');
      const spot2Clear = spot2Eval.hitIds.has('scrim_finale') && !lastSpot2Occluded;

      // Act 3: Dual-beam Multi-Cone convergence on the Scrim Finale Receptor
      const multiEval = evaluateMultiCone([spot1Query, spot2Query], coneTargets);
      const dualConverged =
        shadowBridgeSolidified &&
        blockingFlatLifted &&
        spot2Clear &&
        gelScreenShifted &&
        spot1HitsScrim &&
        multiEval.hitIds.has('scrim_finale');

      if (!finaleUnlocked && dualConverged) {
        finaleUnlocked = true;
        companion.setState('celebrate');
        companion.say('双光束汇聚成功！大幕拉开了，好美呀！', 5.0);
        ctx.audio.playAwakenChord();
        ctx.hud.showToast('✨ 终局双光束对齐！丝绒大幕缓缓升起！', 4000);
        updateHud();
      }
    };

    const stepVisualsAndLogic = (dt: number) => {
      const clampedDt = Math.min(dt, 0.1);

      // Smoothly steer Spotlight #1
      const targetYaw = spot1Aligned ? SPOT1_ALIGNED_YAW : THREE.MathUtils.degToRad(34);
      spot1CurrentYaw = THREE.MathUtils.lerp(spot1CurrentYaw, targetYaw, Math.min(1, clampedDt * 8));
      spot1.headPivot.rotation.y = spot1CurrentYaw;
      spot1.beamMat.opacity = spot1Aligned ? 0.24 : 0.12;

      // Smoothly rotate Puppet Stand #1
      const targetPuppetRad = puppetStep * (Math.PI / 2);
      puppetCurrentRad = THREE.MathUtils.lerp(puppetCurrentRad, targetPuppetRad, Math.min(1, clampedDt * 8));
      puppetTurntable.rotation.y = puppetCurrentRad;
      puppetRingMat.emissiveIntensity = puppetStep === 2 ? 1.4 : 0.35;

      // Smoothly lift Blocking Scenic Flat into Fly Loft (Y: 0.0 -> 4.6m)
      const targetLift = blockingFlatLifted ? 1 : 0;
      blockingFlatLiftProgress = THREE.MathUtils.lerp(
        blockingFlatLiftProgress,
        targetLift,
        Math.min(1, clampedDt * 4.5)
      );
      blockingFlatGroup.position.y = blockingFlatLiftProgress * 3.9;
      const ropeScale = Math.max(0.05, 1 - blockingFlatLiftProgress * 0.95);
      ropeL.scale.y = ropeScale;
      ropeR.scale.y = ropeScale;
      ropeL.position.y = 3.6 + 1.9 * ropeScale;
      ropeR.position.y = 3.6 + 1.9 * ropeScale;

      // Smoothly shift Color Gel Screen into dual-beam focus
      const targetGel = gelScreenShifted ? 1 : 0;
      gelScreenSlideProgress = THREE.MathUtils.lerp(
        gelScreenSlideProgress,
        targetGel,
        Math.min(1, clampedDt * 5.0)
      );
      gelScreenGroup.position.x = THREE.MathUtils.lerp(4.0, 1.8, gelScreenSlideProgress);
      gelScreenGroup.rotation.y = THREE.MathUtils.lerp(THREE.MathUtils.degToRad(-25), THREE.MathUtils.degToRad(18), gelScreenSlideProgress);
      spot2.beamMat.color.setHex(gelScreenShifted ? THEATER_COLORS.roseGel : THEATER_COLORS.sapphireBeam);
      spot2.beamMat.opacity = blockingFlatLifted ? 0.22 : 0.11;

      // Solidify 3D Shadow Bridge visuals
      bridgeDeckMat.opacity = THREE.MathUtils.lerp(
        bridgeDeckMat.opacity,
        shadowBridgeSolidified ? 0.94 : 0.22,
        Math.min(1, clampedDt * 6)
      );
      bridgeDeckMat.emissiveIntensity = shadowBridgeSolidified ? 0.65 : 0.12;
      bridgeEdgeMat.emissiveIntensity = shadowBridgeSolidified ? 1.5 : 0.3;

      // Part and raise Grand Velvet Curtain on Finale
      const targetCurtain = finaleUnlocked ? 1 : 0;
      curtainOpenProgress = THREE.MathUtils.lerp(
        curtainOpenProgress,
        targetCurtain,
        Math.min(1, clampedDt * 2.5)
      );
      curtainLeft.position.x = -2.4 - curtainOpenProgress * 2.5;
      curtainRight.position.x = 2.4 + curtainOpenProgress * 2.5;
      curtainLeft.position.y = 2.55 + curtainOpenProgress * 1.4;
      curtainRight.position.y = 2.55 + curtainOpenProgress * 1.4;
      scrimMat.emissiveIntensity = finaleUnlocked ? 0.95 : shadowBridgeSolidified ? 0.45 : 0.25;
      finaleEmblemMat.emissiveIntensity = finaleUnlocked ? 1.9 : 0.25;
      finaleEmblem.rotation.z += clampedDt * (finaleUnlocked ? 0.6 : 0.12);

      evaluateOpticalStagecraft();
    };

    // Initial HUD & evaluation
    ctx.hud.setHint('在剧场内使用 [Q]/点击瞄准聚光灯与配重绳，准星对准皮影/滤光屏按 [F] 指挥同伴协作');
    updateHud();
    evaluateOpticalStagecraft();

    let simElapsed = 0;
    const debugHandle: D25DebugHandle = {
      aimPrimarySpotlight: (aligned) => togglePrimarySpotlight(aligned),
      rotatePuppetStand: (step) => commandRotatePuppet(step),
      pullCounterweightRope: () => pullCounterweightRope(),
      shiftGelScreen: (shifted = true) => commandShiftGelScreen(shifted),
      triggerActiveToolAt: (origin, direction) =>
        handleActiveTool({
          source: 'key',
          origin,
          direction: direction.clone().normalize(),
          cameraMode: 'first-person',
          locked: false
        }),
      triggerCompanionCommandOn: (targetId) =>
        handleCompanionCommand({
          origin: new THREE.Vector3(0, 1.65, 6),
          direction: new THREE.Vector3(0, 0, -1),
          hit: null,
          hits: [],
          hitPoint: null,
          hitObject: null,
          cameraMode: 'first-person',
          targetId
        }),
      stepSimulation: (dt, playerPos, playerForward) => {
        simElapsed += dt;
        const rt: RuntimeState = {
          elapsed: simElapsed,
          cameraMode: 'first-person',
          playerPosition: playerPos ?? new THREE.Vector3(0, 1.65, 11.5),
          playerForward: playerForward ?? new THREE.Vector3(0, 0, -1),
          playerSpeed: 0,
          idleSeconds: 0
        };
        stepVisualsAndLogic(dt);
        companion.update(dt, rt);
      }
    };

    return {
      update(dt: number, state: RuntimeState) {
        if (disposed) return;
        stepVisualsAndLogic(dt);
        companion.update(dt, state);
      },

      getStateSnapshot() {
        return {
          spot1Aligned,
          puppetStep,
          shadowBridgeSolidified,
          blockingFlatLifted,
          lastSpot2Occluded,
          gelScreenShifted,
          finaleUnlocked,
          curtainOpenProgress: Number(curtainOpenProgress.toFixed(2)),
          activeToolUseCount,
          companionCommandCount,
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];

        // Verify initial state: shadow bridge disabled & blocking flat occluding Spot #2
        evaluateOpticalStagecraft();
        const initialBridgeSupport = ctx.collision?.sampleSupportHeight(0, -1.5, 0.2, 0.5, terrainHeight);
        const initialBridgeInactive = !shadowBridgeSolidified && (initialBridgeSupport?.height ?? -1) < -0.5;
        const initialOccluded = lastSpot2Occluded;
        steps.push(`init: bridgeInactive=${initialBridgeInactive}, spot2Occluded=${initialOccluded}`);

        // Act 1: Aim primary spotlight via [Q] active tool + companion [F] rotates puppet stand to step 2
        debugHandle.triggerActiveToolAt(new THREE.Vector3(0, 1.65, 8), new THREE.Vector3(0, 0, -1));
        while (puppetStep !== 2) {
          debugHandle.triggerCompanionCommandOn('d25_cmd_puppet_stand');
        }
        for (let i = 0; i < 30; i++) {
          debugHandle.stepSimulation(1 / 30);
        }
        const activeBridgeSupport = ctx.collision?.sampleSupportHeight(0, -1.5, 0.2, 0.5, terrainHeight);
        const bridgeReady = shadowBridgeSolidified && (activeBridgeSupport?.height ?? -1) >= -0.05;
        steps.push(`act1: spot1Aligned=${spot1Aligned}, puppetStep=${puppetStep}, bridgeSolidified=${bridgeReady}`);

        // Act 2: Pull fly-loft counterweight rope -> lift blocking flat -> clear mesh occlusion
        debugHandle.triggerActiveToolAt(new THREE.Vector3(-5.5, 4.4, -4.5), new THREE.Vector3(-0.3, -0.2, -0.9));
        for (let i = 0; i < 45; i++) {
          debugHandle.stepSimulation(1 / 30);
        }
        const occlusionCleared = blockingFlatLifted && !lastSpot2Occluded;
        steps.push(`act2: flatLifted=${blockingFlatLifted}, spot2Occluded=${lastSpot2Occluded}`);

        // Act 3: Companion [F] shifts lower-stage color gel screen -> dual beams converge -> grand curtain finale
        debugHandle.triggerCompanionCommandOn('d25_cmd_gel_screen');
        for (let i = 0; i < 45; i++) {
          debugHandle.stepSimulation(1 / 30);
        }
        const curtainRaised = finaleUnlocked && curtainOpenProgress > 0.5;
        steps.push(`act3: gelShifted=${gelScreenShifted}, finaleUnlocked=${finaleUnlocked}, curtainOpen=${curtainOpenProgress.toFixed(2)}`);

        const passed = initialBridgeInactive && initialOccluded && bridgeReady && occlusionCleared && curtainRaised;
        return {
          passed,
          steps,
          details: {
            initialBridgeInactive,
            initialOccluded,
            bridgeReady,
            occlusionCleared,
            curtainRaised,
            curtainOpenProgress: Number(curtainOpenProgress.toFixed(2))
          }
        };
      },

      dispose() {
        if (disposed) return;
        disposed = true;
        unsubActiveTool?.();
        unsubCompanionCmd?.();
        for (const id of INTERACTABLE_IDS) {
          ctx.unregisterInteractable(id);
        }
        for (const id of COMMAND_TARGET_IDS) {
          ctx.unregisterCommandTarget?.(id);
        }
        ctx.hud.setCustomActions([]);
        ctx.hud.setCompanionSpeech(null);
        ctx.audio.stopAmbience();
        atmosphere?.dispose();
        ctx.scene.remove(root);
        disposeObjectTree(root);
      }
    };
  }
};

export default d25ShadowPuppetTheater;
