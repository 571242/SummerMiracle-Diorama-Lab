import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  MacroMicroFrameGraph,
  type FrameHandoffResult,
  type PortalAlignmentResult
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

const blueprint = blueprintData as unknown as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = [
  'd22_puzzle_dome_6m',
  'd22_star_projector_core',
  'd22_outer_ring_console',
  'd22_louver_brake_lever'
];

const NON_BLOCKING_MICRO_PROP_IDS = [
  'd22_micro_brass_globe',
  'd22_micro_ship_in_bottle',
  'd22_micro_lighthouse_snowglobe',
  'd22_micro_vintage_books',
  'd22_micro_open_notebook',
  'd22_micro_ceramic_mug'
];

const CMD_TARGET_DRAWER_HANDOFF = 'd22_cmd_drawer_handoff';
const CMD_TARGET_INTERNAL_LATCH = 'd22_cmd_internal_latch';
const CMD_TARGET_INNER_HANDOFF = 'd22_cmd_inner_handoff';
const CMD_TARGET_STAR_PROJECTOR = 'd22_cmd_star_projector';

const PUZZLE_FLOOR_Y = 0.35;
const OUTER_RING_INITIAL_ANGLE = Math.PI / 2; // 90 deg (misaligned)
const DRAWER_MAX_SLIDE_M = 2.0;
const LOUVER_OPEN_ANGLE_RAD = THREE.MathUtils.degToRad(45);
const CHUTE_TILT_ANGLE_RAD = THREE.MathUtils.degToRad(25);

const OUTER_RING_START_LOCAL = new THREE.Vector3(2.15, 0, 0.35);
const DRAWER_LATCH_LOCAL = new THREE.Vector3(0.45, 0, -0.35);
const DRAWER_ENTRY_LOCAL = new THREE.Vector3(-0.35, 0, 0.2);
const INNER_PROJECTOR_LOCAL = new THREE.Vector3(0.85, 0, 0.0);

function normalizeAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a;
}

function isAngleNear(rad: number, targetRad: number, tolRad = 0.12): boolean {
  const diff = Math.abs(normalizeAngleRad(rad - targetRad));
  return Math.min(diff, Math.PI * 2 - diff) <= tolRad;
}

export interface D22DebugHandle {
  rotateOuterRingByDeg: (deg: number) => void;
  setDrawerOffset: (offsetM: number) => void;
  toggleLouver: (open?: boolean) => void;
  rotateInnerRingByDeg: (deg: number) => void;
  toggleChute: (tilted?: boolean) => void;
  triggerCompanionCommand: (info?: CompanionCommandInfo) => void;
  triggerInspectionPulse: () => void;
  getOuterDrawerAlignment: () => PortalAlignmentResult;
  getDrawerInnerAlignment: () => PortalAlignmentResult;
  getCompanionLocalPosition: () => THREE.Vector3;
  getCompanionWorldPosition: () => THREE.Vector3;
  getCompanionRotation: () => THREE.Euler;
  getAttachedFrameId: () => string | null;
  getLastHandoff: () => FrameHandoffResult | null;
  stepSimulation: (dt: number, playerPos?: THREE.Vector3, playerForward?: THREE.Vector3) => void;
}

const terrainHeight = (x: number, z: number): number => {
  // 26m x 26m coastal observatory courtyard
  if (Math.abs(x) <= 13.5 && Math.abs(z) <= 13.5) return 0.0;
  return -0.5;
};

export const d22MacroMicroCoop: DioramaModule = {
  meta: {
    id: 'd22_macro_micro_coop',
    title: 'D22 · 巨型沙盘机关盒（Macro-Micro Puzzle Box Co-op）',
    subtitle: '主角绕 6m 天文机关盒外部旋环、拉抽屉、开天窗、倾滑槽，[F] 指挥盒内 AI 同伴跨帧穿行与内卡外转。',
    theme: '海滨天文工坊 · 宏观微观协同',
    mechanics: ['父级刚体随行', '外环旋转', '抽屉跨帧交接', '天窗引光', '内卡外转', '重力滑槽'],
    tags: ['co-op', 'macro-micro', 'puzzle-box', 'expansion-assets', 'it-takes-two'],
    inspirations: ['It Takes Two', 'Maquette', 'The Room'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 12],
    spawnLookAt: [0, 2.2, 0],
    boundsRadius: 36
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);

    const atmosphere = ctx.applyAtmosphere?.('coastal', {
      shadowFrustumExtent: 38,
      practicalLights: [
        { position: [0, 4.4, 0], color: 0xffdf9a, intensity: 1.8, distance: 14 },
        { position: [-11.5, 3.6, 11.5], color: 0xffcb82, intensity: 1.4, distance: 12 },
        { position: [11.5, 3.6, -8.5], color: 0xffcb82, intensity: 1.4, distance: 12 }
      ]
    });

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Build static surrounding observatory courtyard assets from blueprint.json
    ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [
        ...SKIP_BLUEPRINT_IDS,
        ...NON_BLOCKING_MICRO_PROP_IDS,
        'd22_east_watchmaker_desk',
        'd22_south_maquette_box',
        'd22_citrus_trellis_south'
      ]
    });

    // === Materials ===
    const stoneMat = ctx.materials.matte(0xe8e0d2, { surface: 'stone' });
    const oakMat = ctx.materials.matte(0xb98b5b, { surface: 'timber' });
    const walnutMat = ctx.materials.matte(0x6d4a31, { surface: 'timber' });
    const brassMat = ctx.materials.matte(0xd9ae55);
    const creamMat = ctx.materials.toon(0xf4efe4, { surface: 'plaster' });
    const tealMat = ctx.materials.toon(0x5d8ea8);
    const glassMat = ctx.materials.glass(0x9bd2e8, 0.34);
    const waterMat = ctx.materials.water(0x3a7ca5, 0.86, { surface: 'water' });
    const glowGoldMat = ctx.materials.glow(0xffd275, 1.25);
    const glowTealMat = ctx.materials.glow(0x6be0d8, 1.15);

    // === Coastal Sea & Observatory Courtyard ===
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), waterMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -0.42;
    sea.receiveShadow = true;
    root.add(sea);

    const courtyard = new THREE.Mesh(new THREE.BoxGeometry(27, 0.8, 27), stoneMat);
    courtyard.position.set(0, -0.4, 0);
    courtyard.receiveShadow = true;
    root.add(courtyard);

    ctx.collision?.addWalkable({
      id: 'd22_walk_courtyard',
      kind: 'box',
      center: [0, -0.8, 0],
      size: [27, 0.8, 27]
    });

    // Decorative compass ring inlay on courtyard floor around the 6m puzzle box
    const compassInlay = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.7, 48), brassMat);
    compassInlay.rotation.x = -Math.PI / 2;
    compassInlay.position.y = 0.015;
    root.add(compassInlay);

    // === Central 6m Puzzle Box Plinth & Exterior Blocker ===
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.3, PUZZLE_FLOOR_Y, 32), walnutMat);
    plinth.position.set(0, PUZZLE_FLOOR_Y * 0.5, 0);
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    root.add(plinth);

    // Keep exterior player cleanly outside the 6m puzzle box (walkways around it are >= 3.0m wide)
    ctx.collision?.addBlocker({
      id: 'd22_puzzle_box_core_blocker',
      center: [0, 0, 0],
      size: [5.4, 4.2, 5.4]
    });

    // === Articulated Puzzle Box Frames ===
    const frameGraph = new MacroMicroFrameGraph();

    // 1. Outer Rotating Ring (ring_outer)
    const outerRingGroup = new THREE.Group();
    outerRingGroup.position.set(0, PUZZLE_FLOOR_Y, 0);
    root.add(outerRingGroup);

    const outerFloor = new THREE.Mesh(new THREE.RingGeometry(1.72, 2.95, 36), oakMat);
    outerFloor.rotation.x = -Math.PI / 2;
    outerFloor.position.y = 0.01;
    outerFloor.receiveShadow = true;
    outerRingGroup.add(outerFloor);

    // Cutaway arched brass ribs around outer ring (leaves clear viewing windows + East doorway at +X)
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      // Leave wide doorway gap at angle 0 (+X, outer_east portal)
      if (i === 0) continue;
      const wallSeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.55, 1.35), i % 2 === 0 ? creamMat : walnutMat);
      wallSeg.position.set(Math.cos(ang) * 2.86, 0.78, Math.sin(ang) * 2.86);
      wallSeg.rotation.y = -ang;
      wallSeg.castShadow = true;
      outerRingGroup.add(wallSeg);

      const windowPane = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.86), glassMat);
      windowPane.position.set(Math.cos(ang) * 2.88, 1.05, Math.sin(ang) * 2.88);
      windowPane.rotation.y = -ang;
      outerRingGroup.add(windowPane);
    }

    // Glowing East Portal Arch on outer ring (+X)
    const outerPortalBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.06, 10, 24, Math.PI), glowTealMat);
    outerPortalBeacon.position.set(2.8, 1.15, 0);
    outerPortalBeacon.rotation.y = Math.PI / 2;
    outerRingGroup.add(outerPortalBeacon);

    // 2. Sliding Drawer Compartment (drawer_atelier)
    const drawerGroup = new THREE.Group();
    drawerGroup.position.set(2.0, PUZZLE_FLOOR_Y, 0);
    root.add(drawerGroup);

    const drawerFloor = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 2.3), oakMat);
    drawerFloor.position.set(0, -0.06, 0);
    drawerFloor.receiveShadow = true;
    drawerFloor.castShadow = true;
    drawerGroup.add(drawerFloor);

    // Drawer side walls (cutaway front/top for clear exterior visibility, open -X portal facing outer ring)
    const drawerBackWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 2.3), walnutMat);
    drawerBackWall.position.set(1.12, 0.75, 0);
    drawerBackWall.castShadow = true;
    drawerGroup.add(drawerBackWall);

    const drawerNorthWall = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.25, 0.12), creamMat);
    drawerNorthWall.position.set(0, 0.62, -1.12);
    drawerGroup.add(drawerNorthWall);

    const drawerBrassHandle = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.05, 8, 18, Math.PI), brassMat);
    drawerBrassHandle.position.set(1.22, 0.75, 0);
    drawerBrassHandle.rotation.z = -Math.PI / 2;
    drawerGroup.add(drawerBrassHandle);

    // Internal brass latch inside drawer_atelier
    const latchBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 16), brassMat);
    latchBase.position.set(DRAWER_LATCH_LOCAL.x, 0.06, DRAWER_LATCH_LOCAL.z);
    drawerGroup.add(latchBase);

    const latchPinMat = ctx.materials.glow(0xf2a65a, 0.75);
    const latchPin = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.72, 12), latchPinMat);
    latchPin.position.set(DRAWER_LATCH_LOCAL.x, 0.42, DRAWER_LATCH_LOCAL.z);
    drawerGroup.add(latchPin);

    // 3. Inner Rotating Ring (ring_inner) housing obs_mechanical_star_projector
    const innerRingGroup = new THREE.Group();
    innerRingGroup.position.set(0, PUZZLE_FLOOR_Y, 0);
    root.add(innerRingGroup);

    const innerFloor = new THREE.Mesh(new THREE.CylinderGeometry(1.68, 1.68, 0.08, 28), creamMat);
    innerFloor.position.y = -0.02;
    innerFloor.receiveShadow = true;
    innerRingGroup.add(innerFloor);

    // Inner ring low brass balustrade with doorway opening at -X (rotates to +X at 180 deg)
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      if (Math.abs(Math.cos(ang) + 1) < 0.2) continue; // open doorway at -X
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 1.25), brassMat);
      rail.position.set(Math.cos(ang) * 1.62, 0.38, Math.sin(ang) * 1.62);
      rail.rotation.y = -ang;
      innerRingGroup.add(rail);
    }

    const innerPortalArch = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.05, 10, 20, Math.PI), glowGoldMat);
    innerPortalArch.position.set(-1.58, 1.05, 0);
    innerPortalArch.rotation.y = Math.PI / 2;
    innerRingGroup.add(innerPortalArch);

    // Mechanical Star Projector centerpiece inside innerRingGroup
    const projectorPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.52, 0.9, 16), walnutMat);
    projectorPedestal.position.set(0, 0.45, 0);
    innerRingGroup.add(projectorPedestal);

    const projectorSphereMat = ctx.materials.glow(0x7ec8e3, 0.55);
    const projectorSphere = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), projectorSphereMat);
    projectorSphere.position.set(0, 1.35, 0);
    innerRingGroup.add(projectorSphere);

    const projectorRing = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.04, 10, 28), brassMat);
    projectorRing.position.set(0, 1.35, 0);
    projectorRing.rotation.x = Math.PI / 3;
    innerRingGroup.add(projectorRing);

    // 4. Roof Skylight Louver (louver_roof)
    const louverGroup = new THREE.Group();
    louverGroup.position.set(3.2, 2.85, 0);
    root.add(louverGroup);

    const louverBlade = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 1.8), brassMat);
    louverBlade.castShadow = true;
    louverGroup.add(louverBlade);

    // Sunbeam shaft activated when louver opens
    const sunbeamMat = ctx.materials.glow(0xffe7a8, 1.0);
    sunbeamMat.transparent = true;
    sunbeamMat.opacity = 0.28;
    const sunbeamShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.85, 2.5, 16, 1, true), sunbeamMat);
    sunbeamShaft.position.set(3.55, 1.55, -0.2);
    sunbeamShaft.visible = false;
    root.add(sunbeamShaft);

    // 5. Tilted Gravity Chute (chute_delivery) + Star-Core Orb
    const chuteGroup = new THREE.Group();
    chuteGroup.position.set(0, 2.55, -2.6);
    root.add(chuteGroup);

    const chuteTrack = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 2.6), brassMat);
    chuteTrack.castShadow = true;
    chuteGroup.add(chuteTrack);

    const starCoreOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 1), glowGoldMat);
    starCoreOrb.position.set(0, 0.24, -0.95);
    chuteGroup.add(starCoreOrb);

    // 6. Parting 6m Slotted Observatory Dome Shell (obs_slotted_dome_shell_6m) + Brass Support Frame
    const domeCollar = new THREE.Mesh(new THREE.TorusGeometry(3.04, 0.08, 10, 48), brassMat);
    domeCollar.rotation.x = Math.PI / 2;
    domeCollar.position.set(0, 2.65, 0);
    root.add(domeCollar);

    for (let i = 0; i < 4; i++) {
      const colAngle = Math.PI / 4 + (i * Math.PI) / 2;
      const colH = 2.65 - PUZZLE_FLOOR_Y;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, colH, 10), brassMat);
      col.position.set(Math.cos(colAngle) * 3.04, PUZZLE_FLOOR_Y + colH * 0.5, Math.sin(colAngle) * 3.04);
      col.castShadow = true;
      root.add(col);
    }

    const domeLeft = new THREE.Group();
    const domeRight = new THREE.Group();
    domeLeft.position.set(0, 2.65, 0);
    domeRight.position.set(0, 2.65, 0);
    root.add(domeLeft, domeRight);

    const domeShellGeoL = new THREE.SphereGeometry(3.02, 24, 14, 0, Math.PI, 0, Math.PI * 0.5);
    const domeShellGeoR = new THREE.SphereGeometry(3.02, 24, 14, Math.PI, Math.PI, 0, Math.PI * 0.5);
    const domeMeshL = new THREE.Mesh(domeShellGeoL, tealMat);
    const domeMeshR = new THREE.Mesh(domeShellGeoR, tealMat);
    domeMeshL.castShadow = true;
    domeMeshR.castShadow = true;
    domeLeft.add(domeMeshL);
    domeRight.add(domeMeshR);

    // Finale constellation halo above dome
    const constellationHalo = new THREE.Group();
    constellationHalo.position.set(0, 5.4, 0);
    constellationHalo.visible = false;
    root.add(constellationHalo);
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.06, 10, 48), glowGoldMat);
    haloRing.rotation.x = Math.PI / 2;
    constellationHalo.add(haloRing);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), glowGoldMat);
      star.position.set(Math.cos(a) * 2.4, Math.sin(a * 2) * 0.25, Math.sin(a) * 2.4);
      constellationHalo.add(star);
    }

    // Active Inspection Pulse visuals (expanding macro-ping ring + companion locator beacon)
    const pulseRingMat = ctx.materials.glow(0x6be0d8, 1.45);
    pulseRingMat.transparent = true;
    pulseRingMat.opacity = 0;
    pulseRingMat.side = THREE.DoubleSide;
    const pulseRingMesh = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.92, 48), pulseRingMat);
    pulseRingMesh.rotation.x = -Math.PI / 2;
    pulseRingMesh.position.set(0, PUZZLE_FLOOR_Y + 0.08, 0);
    pulseRingMesh.visible = false;
    root.add(pulseRingMesh);

    const companionBeaconMat = ctx.materials.glow(0xffd275, 1.35);
    companionBeaconMat.transparent = true;
    companionBeaconMat.opacity = 0;
    companionBeaconMat.side = THREE.DoubleSide;
    const companionBeaconMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.34, 3.0, 16, 1, true),
      companionBeaconMat
    );
    companionBeaconMesh.position.set(0, PUZZLE_FLOOR_Y + 1.5, 0);
    companionBeaconMesh.visible = false;
    root.add(companionBeaconMesh);

    // === Exterior Control Consoles (Interactable Targets) ===
    const outerConsoleObj = new THREE.Group();
    outerConsoleObj.position.set(0, 0, 6);
    root.add(outerConsoleObj);
    const outerConsoleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.1, 16), walnutMat);
    outerConsoleBase.position.y = 0.55;
    outerConsoleObj.add(outerConsoleBase);
    const outerConsoleWheel = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 10, 24), brassMat);
    outerConsoleWheel.position.y = 1.25;
    outerConsoleWheel.rotation.x = Math.PI / 3;
    outerConsoleObj.add(outerConsoleWheel);

    const drawerConsoleObj = new THREE.Group();
    drawerConsoleObj.position.set(5.4, 0, 0);
    root.add(drawerConsoleObj);
    const drawerPost = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.15, 0.65), oakMat);
    drawerPost.position.y = 0.575;
    drawerConsoleObj.add(drawerPost);
    const drawerKnob = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), brassMat);
    drawerKnob.position.y = 1.28;
    drawerConsoleObj.add(drawerKnob);

    const louverConsoleObj = new THREE.Group();
    louverConsoleObj.position.set(-6, 0, 0);
    root.add(louverConsoleObj);
    const louverPost = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 1.1, 14), walnutMat);
    louverPost.position.y = 0.55;
    louverConsoleObj.add(louverPost);
    const louverLeverStick = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.85, 8), brassMat);
    louverLeverStick.position.set(0, 1.35, 0);
    louverConsoleObj.add(louverLeverStick);

    const innerConsoleObj = new THREE.Group();
    innerConsoleObj.position.set(4.5, 0, 4.5);
    root.add(innerConsoleObj);
    const innerPost = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.58, 1.1, 14), tealMat);
    innerPost.position.y = 0.55;
    innerConsoleObj.add(innerPost);
    const innerGear = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.06, 8, 16), brassMat);
    innerGear.position.y = 1.22;
    innerGear.rotation.x = Math.PI / 2;
    innerConsoleObj.add(innerGear);

    const chuteConsoleObj = new THREE.Group();
    chuteConsoleObj.position.set(0, 0, -5.6);
    root.add(chuteConsoleObj);
    const chutePost = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.1, 0.7), walnutMat);
    chutePost.position.y = 0.55;
    chuteConsoleObj.add(chutePost);
    const chuteBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.7, 0.14), brassMat);
    chuteBar.position.y = 1.35;
    chuteConsoleObj.add(chuteBar);

    // === Register Frames & Portals in MacroMicroFrameGraph ===
    frameGraph.addFrame({
      id: 'ring_outer',
      kind: 'ring',
      object: outerRingGroup,
      localFloorY: 0,
      safeLocalPoint: OUTER_RING_START_LOCAL,
      localBounds: { minX: -2.6, maxX: 2.6, minZ: -2.6, maxZ: 2.6 },
      initialAngleRad: OUTER_RING_INITIAL_ANGLE,
      angularSpeedRad: Math.PI * 1.8
    });

    frameGraph.addFrame({
      id: 'drawer_atelier',
      kind: 'drawer',
      object: drawerGroup,
      localFloorY: 0,
      safeLocalPoint: DRAWER_ENTRY_LOCAL,
      localBounds: { minX: -0.95, maxX: 0.95, minZ: -0.95, maxZ: 0.95 },
      slideAxis: new THREE.Vector3(1, 0, 0),
      initialSlideOffset: 0,
      minSlideOffset: 0,
      maxSlideOffset: DRAWER_MAX_SLIDE_M,
      slideSpeed: 2.6
    });

    frameGraph.addFrame({
      id: 'ring_inner',
      kind: 'ring',
      object: innerRingGroup,
      localFloorY: 0,
      safeLocalPoint: INNER_PROJECTOR_LOCAL,
      localBounds: { minX: -1.35, maxX: 1.35, minZ: -1.35, maxZ: 1.35 },
      initialAngleRad: 0,
      angularSpeedRad: Math.PI * 1.8
    });

    frameGraph.addFrame({
      id: 'louver_roof',
      kind: 'louver',
      object: louverGroup,
      initialAngleRad: 0,
      minAngleRad: 0,
      maxAngleRad: LOUVER_OPEN_ANGLE_RAD,
      angularSpeedRad: Math.PI * 1.5,
      tiltAxis: 'z'
    });

    frameGraph.addFrame({
      id: 'chute_delivery',
      kind: 'chute',
      object: chuteGroup,
      initialAngleRad: 0,
      minAngleRad: 0,
      maxAngleRad: CHUTE_TILT_ANGLE_RAD,
      angularSpeedRad: Math.PI * 1.4,
      tiltAxis: 'x'
    });

    frameGraph.addPortal({
      id: 'outer_east',
      frameId: 'ring_outer',
      localPosition: new THREE.Vector3(2.75, 0, 0),
      localNormal: new THREE.Vector3(1, 0, 0)
    });

    frameGraph.addPortal({
      id: 'drawer_west',
      frameId: 'drawer_atelier',
      localPosition: new THREE.Vector3(-1.15, 0, 0),
      localNormal: new THREE.Vector3(-1, 0, 0)
    });

    frameGraph.addPortal({
      id: 'inner_entry',
      frameId: 'ring_inner',
      localPosition: new THREE.Vector3(-1.55, 0, 0),
      localNormal: new THREE.Vector3(-1, 0, 0)
    });

    // === Spawn AI Companion & Attach Inside ring_outer ===
    const companion = ctx.createCompanion([0, PUZZLE_FLOOR_Y, 0]);
    frameGraph.handoffCompanion(companion, 'ring_outer', {
      preserveWorldPose: false,
      localPosition: OUTER_RING_START_LOCAL,
      targetLocalPos: OUTER_RING_START_LOCAL,
      speech: '我在机关盒外环里！帮我把外环转到东侧对齐抽屉吧！'
    });

    // === Gameplay Progression State ===
    let simTime = 0;
    let outerAligned = false;
    let drawerExtended = false;
    let companionInDrawer = false;
    let louverOpen = false;
    let internalLatchHeld = false;
    let innerRingAligned = false;
    let chuteTilted = false;
    let starCoreProgress = 0;
    let starCoreDelivered = false;
    let companionInInnerRing = false;
    let domeUnlocked = false;
    let domeOpenAmount = 0;
    let companionCmdCount = 0;
    let inspectionPulseCount = 0;
    let pulseTimer = 0;
    const PULSE_DURATION_SEC = 1.15;
    let pulseAligned = false;
    let lastHandoff: FrameHandoffResult | null = null;

    const scratchCompanionWorld = new THREE.Vector3();

    const getOuterDrawerAlignment = () =>
      frameGraph.arePortalsAligned('outer_east', 'drawer_west', {
        maxDistanceM: 0.85,
        minFacingDot: 0.75
      });

    const getDrawerInnerAlignment = () =>
      frameGraph.arePortalsAligned('drawer_west', 'inner_entry', {
        maxDistanceM: 1.5,
        minFacingDot: 0.75
      });

    const getFrameDisplayName = (frameId: string | null): string => {
      if (frameId === 'ring_outer') return '外环';
      if (frameId === 'drawer_atelier') return '抽屉工坊';
      if (frameId === 'ring_inner') return '内环';
      return '庭院';
    };

    const getActiveBeatAndAlignment = (): {
      beatNum: number;
      frameName: string;
      aligned: boolean;
      statusText: string;
      toastText: string;
    } => {
      const frameId = frameGraph.getCompanionFrameId();
      const frameName = getFrameDisplayName(frameId);
      const outerDrawerAlign = getOuterDrawerAlignment();
      const drawerInnerAlign = getDrawerInnerAlignment();

      if (domeUnlocked) {
        return {
          beatNum: 4,
          frameName,
          aligned: true,
          statusText: '星穹已启',
          toastText: '✨ 宏观探测脉冲：6m 天文穹顶已全频共振启幕！'
        };
      }
      if (!outerAligned) {
        return {
          beatNum: 1,
          frameName,
          aligned: false,
          statusText: '东门未对齐',
          toastText: `📡 探测脉冲：同伴位于${frameName} · 外环东门未对齐（请旋转南侧外环摇柄）`
        };
      }
      if (!companionInDrawer) {
        return {
          beatNum: 2,
          frameName,
          aligned: outerDrawerAlign.aligned,
          statusText: outerDrawerAlign.aligned ? '东门已对齐' : '抽屉待拉出',
          toastText: outerDrawerAlign.aligned
            ? `📡 探测脉冲：同伴位于${frameName} · 外环↔抽屉门洞已对齐，按 [F] 跨帧进入！`
            : `📡 探测脉冲：同伴位于${frameName} · 外环已就位，请拉出东侧 2m 抽屉对齐门洞`
        };
      }
      if (!innerRingAligned) {
        const ready = louverOpen && internalLatchHeld;
        return {
          beatNum: 3,
          frameName,
          aligned: ready,
          statusText: ready ? '内卡扣已按住' : louverOpen ? '待按住内卡扣' : '待开天窗引光',
          toastText: ready
            ? `📡 探测脉冲：同伴位于${frameName} · 内卡扣已按住，可从外部旋转内环！`
            : louverOpen
              ? `📡 探测脉冲：同伴位于${frameName} · 天窗已开，瞄准抽屉内卡扣按 [F] 按住！`
              : `📡 探测脉冲：同伴位于${frameName} · 请拨开西侧屋顶天窗照亮内部卡扣`
        };
      }
      const readyForFinale = starCoreDelivered && drawerInnerAlign.aligned;
      return {
        beatNum: 4,
        frameName,
        aligned: readyForFinale,
        statusText: readyForFinale ? '内环通道对齐' : starCoreDelivered ? '内环门待对齐' : '星核待送入',
        toastText: readyForFinale
          ? `📡 探测脉冲：同伴位于${frameName} · 星核已入内环，按 [F] 瞄准星象投影仪启幕！`
          : `📡 探测脉冲：同伴位于${frameName} · 内环门已对齐，请倾斜北侧重力滑槽送入星核`
      };
    };

    const syncHud = () => {
      const beatInfo = getActiveBeatAndAlignment();
      const beatLabel = domeUnlocked ? '已完成 4/4' : `Beat ${beatInfo.beatNum}/4`;
      ctx.hud.setStatusBadge(`${beatLabel} · 同伴:${beatInfo.frameName} · ${beatInfo.statusText}`);

      ctx.hud.setObjectives([
        { id: 'beat1', label: '① 旋转外环对齐东侧刻度（带盒内同伴平滑随行）', done: outerAligned },
        { id: 'beat2', label: '② 拉出 2m 抽屉并按 [F] 送同伴跨帧进入工坊', done: companionInDrawer },
        { id: 'beat3', label: '③ 开天窗引光 + [F] 按住内卡扣，外部旋动内环解锁', done: innerRingAligned },
        { id: 'beat4', label: '④ 倾斜重力滑槽送入星核，[F] 点亮星象穹顶', done: domeUnlocked }
      ]);

      const actions: CustomActionButton[] = [
        {
          id: 'd22_rotate_outer',
          label: '旋转外环 +90°',
          onClick: () => rotateOuterRingByDeg(-90)
        },
        {
          id: 'd22_toggle_drawer',
          label: drawerExtended ? '推回抽屉' : '拉出抽屉 (2m)',
          active: drawerExtended,
          onClick: () => setDrawerOffset(drawerExtended ? 0 : DRAWER_MAX_SLIDE_M)
        },
        {
          id: 'd22_toggle_louver',
          label: louverOpen ? '关闭天窗' : '拨开天窗引光',
          active: louverOpen,
          onClick: () => toggleLouver()
        },
        {
          id: 'd22_rotate_inner',
          label: '旋转内环 +90°',
          active: innerRingAligned,
          onClick: () => rotateInnerRingByDeg(90)
        },
        {
          id: 'd22_toggle_chute',
          label: chuteTilted ? '复位滑槽' : '倾斜重力滑槽',
          active: chuteTilted,
          onClick: () => toggleChute()
        },
        {
          id: 'd22_command_companion',
          label: '指挥盒内同伴 [F]',
          onClick: () => handleCompanionCommand()
        }
      ];
      ctx.hud.setCustomActions(actions);
      syncCommandTargets();
    };

    const rotateOuterRingByDeg = (deg: number) => {
      frameGraph.rotateRingBy('ring_outer', THREE.MathUtils.degToRad(deg));
      ctx.audio.playInteract();
      const targetAngle = frameGraph.getRingTargetAngle('ring_outer');
      if (isAngleNear(targetAngle, 0)) {
        companion.say('外环门洞对准东侧了！把抽屉拉出来我就能过去！', 3.5);
      } else {
        companion.say('哇，房间转起来啦！再转一下对准东侧刻度！', 2.8);
      }
      syncHud();
    };

    const setDrawerOffset = (offsetM: number) => {
      frameGraph.setDrawerTargetOffset('drawer_atelier', offsetM);
      ctx.audio.playInteract();
      if (offsetM >= DRAWER_MAX_SLIDE_M - 0.1) {
        companion.say('抽屉拉开啦！按 [F] 叫我跨过门洞进去！', 3.5);
      }
      syncHud();
    };

    const toggleLouver = (forceOpen?: boolean) => {
      const next = forceOpen !== undefined ? forceOpen : !louverOpen;
      louverOpen = next;
      frameGraph.setLouverTargetAngle('louver_roof', next ? LOUVER_OPEN_ANGLE_RAD : 0);
      ctx.audio.playInteract();
      if (next) {
        companion.say('阳光照到抽屉里的黄铜卡扣了！按 [F] 让我按住它！', 3.6);
      }
      syncHud();
    };

    const rotateInnerRingByDeg = (deg: number) => {
      if (!louverOpen || !internalLatchHeld) {
        ctx.audio.playInteract();
        ctx.hud.showToast('内环被内部卡扣锁死！请先开天窗并按 [F] 让同伴按住抽屉内卡扣。', 2600);
        companion.say('内环棘爪卡住了！先开天窗，再按 [F] 让我按住内部卡扣！', 3.5);
        return;
      }
      frameGraph.rotateRingBy('ring_inner', THREE.MathUtils.degToRad(deg));
      ctx.audio.playChime(2);
      const target = frameGraph.getRingTargetAngle('ring_inner');
      if (isAngleNear(target, Math.PI)) {
        companion.say('内环通道对齐了！快倾斜北侧重力滑槽把星核滚下来！', 3.8);
      }
      syncHud();
    };

    const toggleChute = (forceTilted?: boolean) => {
      const next = forceTilted !== undefined ? forceTilted : !chuteTilted;
      chuteTilted = next;
      frameGraph.setChuteTargetTilt('chute_delivery', next ? CHUTE_TILT_ANGLE_RAD : 0);
      ctx.audio.playInteract();
      if (next) {
        companion.say('星核顺着滑槽滚进内环了！按 [F] 送我进去装上它！', 3.6);
      }
      syncHud();
    };

    const triggerInspectionPulse = () => {
      inspectionPulseCount++;
      const beatInfo = getActiveBeatAndAlignment();
      pulseAligned = beatInfo.aligned;
      pulseTimer = PULSE_DURATION_SEC;

      const tintHex = pulseAligned ? 0x6be0d8 : 0xff9a5a;
      pulseRingMat.color.setHex(tintHex);
      pulseRingMat.emissive.setHex(tintHex);
      pulseRingMat.opacity = 0.85;
      pulseRingMesh.scale.setScalar(0.5);
      pulseRingMesh.visible = true;

      if (companion.getWorldPosition) {
        companion.getWorldPosition(scratchCompanionWorld);
      } else {
        companion.root.getWorldPosition(scratchCompanionWorld);
      }
      companionBeaconMat.color.setHex(pulseAligned ? 0xffd275 : 0xff9a5a);
      companionBeaconMat.emissive.setHex(pulseAligned ? 0xffd275 : 0xff9a5a);
      companionBeaconMat.opacity = 0.72;
      companionBeaconMesh.position.set(
        scratchCompanionWorld.x,
        Math.max(PUZZLE_FLOOR_Y, scratchCompanionWorld.y) + 1.5,
        scratchCompanionWorld.z
      );
      companionBeaconMesh.visible = true;

      ctx.audio.playChime(pulseAligned ? 2 : 0);
      ctx.hud.showToast(beatInfo.toastText, 2600);
      syncHud();
    };

    const dispatchDrawerHandoff = () => {
      const res = frameGraph.handoffCompanion(companion, 'drawer_atelier', {
        viaPortals: ['outer_east', 'drawer_west'],
        portalOptions: { maxDistanceM: 0.85, minFacingDot: 0.75 },
        targetLocalPos: DRAWER_ENTRY_LOCAL,
        speech: '门洞对齐了！我跨进抽屉工坊啦！'
      });
      lastHandoff = res;
      if (res.ok) {
        companionInDrawer = true;
        ctx.audio.playChime(1);
        ctx.hud.showToast('同伴已平滑跨帧进入抽屉工坊！', 2400);
      } else {
        ctx.audio.playInteract();
        companion.say('门洞还没对上呢！先把外环转到 0° 并拉出 2m 抽屉！', 3.2);
        ctx.hud.showToast('外环与抽屉门洞尚未对齐', 2000);
      }
      syncHud();
    };

    const dispatchInternalLatch = () => {
      companion.commandHold?.(
        DRAWER_LATCH_LOCAL,
        louverOpen
          ? '我按住内部卡扣了！现在从外面旋转内环吧！'
          : '我先站到卡扣旁，帮我拨开屋顶天窗照亮棘爪！',
        'local'
      );
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }
      syncHud();
    };

    const dispatchInnerRingHandoff = () => {
      if (!starCoreDelivered) {
        companion.say('内环门开了，但星核还没滚下来！先倾斜北侧重力滑槽吧！', 3.4);
        ctx.audio.playInteract();
        return;
      }
      const res = frameGraph.handoffCompanion(companion, 'ring_inner', {
        viaPortals: ['drawer_west', 'inner_entry'],
        portalOptions: { maxDistanceM: 1.5, minFacingDot: 0.75 },
        targetLocalPos: INNER_PROJECTOR_LOCAL,
        speech: '我进到内环了！马上把星核装进天文投影仪！'
      });
      lastHandoff = res;
      if (res.ok) {
        companionInInnerRing = true;
        ctx.audio.playChime(3);
      } else {
        companion.say('内环门洞还没对齐，请再转一下内环！', 3.0);
      }
      syncHud();
    };

    const dispatchStarProjector = () => {
      companion.commandHold?.(INNER_PROJECTOR_LOCAL, '星核就位，准备开启天文穹顶！', 'local');
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }
    };

    const handleCompanionCommand = (info?: CompanionCommandInfo) => {
      companionCmdCount++;
      const currentFrame = frameGraph.getCompanionFrameId();
      const aimedId = info?.targetId ?? ctx.getHoveredCommandTarget?.()?.id ?? null;

      // Prefer aimed registered command target when valid for current frame/beat
      if (aimedId === CMD_TARGET_DRAWER_HANDOFF && currentFrame === 'ring_outer') {
        dispatchDrawerHandoff();
        return;
      }
      if (aimedId === CMD_TARGET_INTERNAL_LATCH && currentFrame === 'drawer_atelier' && !innerRingAligned) {
        dispatchInternalLatch();
        return;
      }
      if (aimedId === CMD_TARGET_INNER_HANDOFF && currentFrame === 'drawer_atelier' && innerRingAligned) {
        dispatchInnerRingHandoff();
        return;
      }
      if (aimedId === CMD_TARGET_STAR_PROJECTOR && currentFrame === 'ring_inner' && !domeUnlocked) {
        dispatchStarProjector();
        return;
      }

      // Step 1: Companion in ring_outer -> cross into drawer_atelier once portals align
      if (currentFrame === 'ring_outer') {
        dispatchDrawerHandoff();
        return;
      }

      // Step 2: Companion in drawer_atelier -> hold internal latch (Beat 3) OR cross into ring_inner (Beat 4)
      if (currentFrame === 'drawer_atelier') {
        if (!innerRingAligned) {
          dispatchInternalLatch();
          return;
        }
        dispatchInnerRingHandoff();
        return;
      }

      // Step 3: Companion in ring_inner -> socket star core
      if (currentFrame === 'ring_inner' && !domeUnlocked) {
        dispatchStarProjector();
      }
    };

    // === Register Exterior [E] Interactables ===
    ctx.registerInteractable({
      id: 'd22_interact_outer_ring',
      label: '旋转外环摇柄 (+90°)',
      object: outerConsoleObj,
      radius: 3.2,
      hint: '转动 6m 机关盒外环，盒内同伴将随环平滑转动',
      onInteract: () => rotateOuterRingByDeg(-90)
    });

    ctx.registerInteractable({
      id: 'd22_interact_drawer',
      label: '推拉东侧抽屉隔间 (2m)',
      object: drawerConsoleObj,
      radius: 3.2,
      hint: '拉出 2.0m 抽屉对齐外环门洞',
      onInteract: () => setDrawerOffset(drawerExtended ? 0 : DRAWER_MAX_SLIDE_M)
    });

    ctx.registerInteractable({
      id: 'd22_interact_louver',
      label: '拨动西侧屋顶天窗拉杆',
      object: louverConsoleObj,
      radius: 3.2,
      hint: '打开屋顶天窗百叶照亮抽屉内部卡扣',
      onInteract: () => toggleLouver()
    });

    ctx.registerInteractable({
      id: 'd22_interact_inner_ring',
      label: '旋转内环棘爪齿轮 (+90°)',
      object: innerConsoleObj,
      radius: 3.2,
      hint: '需要同伴按住内部卡扣后才可旋转内环',
      onInteract: () => rotateInnerRingByDeg(90)
    });

    ctx.registerInteractable({
      id: 'd22_interact_chute',
      label: '倾斜北侧重力滑槽',
      object: chuteConsoleObj,
      radius: 3.2,
      hint: '倾斜滑槽将星核滚入内环',
      onInteract: () => toggleChute()
    });

    // === Register Static Command Targets Once at Setup ===
    ctx.registerCommandTarget?.({
      id: CMD_TARGET_DRAWER_HANDOFF,
      label: '东侧抽屉门洞',
      actionVerb: '指挥同伴跨入抽屉工坊',
      object: drawerGroup,
      position: new THREE.Vector3(3.6, 1.0, 0),
      ringPosition: new THREE.Vector3(3.6, 0.0, 0),
      companionState: 'sprint',
      radius: 2.2,
      ringRadius: 0.95,
      enabled: true
    });
    ctx.registerCommandTarget?.({
      id: CMD_TARGET_INTERNAL_LATCH,
      label: '抽屉内黄铜卡扣',
      actionVerb: '指挥同伴按住内部卡扣',
      object: latchPin,
      position: new THREE.Vector3(4.0, 1.0, 0),
      ringPosition: new THREE.Vector3(4.0, 0.0, 0),
      companionState: 'hold',
      radius: 2.2,
      ringRadius: 0.9,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: CMD_TARGET_INNER_HANDOFF,
      label: '内环入口门洞',
      actionVerb: '指挥同伴跨入内环星象室',
      object: innerRingGroup,
      position: new THREE.Vector3(1.5, 1.0, 0),
      ringPosition: new THREE.Vector3(1.5, 0.0, 0),
      companionState: 'sprint',
      radius: 2.0,
      ringRadius: 0.95,
      enabled: false
    });
    ctx.registerCommandTarget?.({
      id: CMD_TARGET_STAR_PROJECTOR,
      label: '天文星象投影仪',
      actionVerb: '指挥同伴装入星核点亮穹顶',
      object: projectorSphere,
      position: new THREE.Vector3(0, 1.5, 0),
      ringPosition: new THREE.Vector3(0, 0.0, 0),
      companionState: 'hold',
      radius: 2.0,
      ringRadius: 0.95,
      enabled: false
    });

    function syncCommandTargets(): void {
      const currentFrame = frameGraph.getCompanionFrameId();
      ctx.setCommandTargetEnabled?.(CMD_TARGET_DRAWER_HANDOFF, currentFrame === 'ring_outer' && !domeUnlocked);
      ctx.setCommandTargetEnabled?.(
        CMD_TARGET_INTERNAL_LATCH,
        currentFrame === 'drawer_atelier' && !innerRingAligned && !domeUnlocked
      );
      ctx.setCommandTargetEnabled?.(
        CMD_TARGET_INNER_HANDOFF,
        currentFrame === 'drawer_atelier' && innerRingAligned && !domeUnlocked
      );
      ctx.setCommandTargetEnabled?.(CMD_TARGET_STAR_PROJECTOR, currentFrame === 'ring_inner' && !domeUnlocked);
    }

    ctx.audio.startAmbience('bells');

    const unsubTool = ctx.onActiveToolUse?.((_info: ActiveToolUseInfo) => {
      triggerInspectionPulse();
    });
    const unsubCompanion = ctx.onCompanionCommand?.((info) => {
      handleCompanionCommand(info);
    });

    ctx.hud.setHint('按 [Q]/左键 发射宏观探测脉冲 · 绕机关盒操作 [E] 摇柄 · 瞄准门洞按 [F] 指挥盒内同伴');
    syncCommandTargets();
    syncHud();

    // === Core Simulation Step ===
    const stepCore = (dt: number, _state: RuntimeState) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;

      frameGraph.step(safeDt);

      // Beat 1 & 2 alignment checks
      const prevOuterAligned = outerAligned;
      const prevDrawerExtended = drawerExtended;
      outerAligned = isAngleNear(frameGraph.getRingAngle('ring_outer'), 0);
      drawerExtended = frameGraph.getDrawerOffset('drawer_atelier') >= DRAWER_MAX_SLIDE_M - 0.08;
      if (outerAligned !== prevOuterAligned || drawerExtended !== prevDrawerExtended) {
        syncHud();
      }

      // Update active inspection pulse animation
      let pulseBoost = 0;
      if (pulseTimer > 0) {
        pulseTimer = Math.max(0, pulseTimer - safeDt);
        const progress = 1 - pulseTimer / PULSE_DURATION_SEC;
        pulseBoost = Math.sin(progress * Math.PI) * 1.4;
        pulseRingMesh.scale.setScalar(THREE.MathUtils.lerp(0.5, 4.2, progress));
        pulseRingMat.opacity = (1 - progress) * 0.85;
        companionBeaconMat.opacity = (1 - progress) * 0.72;
        if (companion.getWorldPosition) {
          companion.getWorldPosition(scratchCompanionWorld);
        } else {
          companion.root.getWorldPosition(scratchCompanionWorld);
        }
        companionBeaconMesh.position.set(
          scratchCompanionWorld.x,
          Math.max(PUZZLE_FLOOR_Y, scratchCompanionWorld.y) + 1.5,
          scratchCompanionWorld.z
        );
        if (pulseTimer <= 0) {
          pulseRingMesh.visible = false;
          companionBeaconMesh.visible = false;
        }
      }

      // Update visual feedback for portals & skylight louver
      const outerDrawerAlign = getOuterDrawerAlignment();
      (outerPortalBeacon.material as THREE.MeshStandardMaterial).emissiveIntensity =
        (outerDrawerAlign.aligned ? 1.8 : 0.45) + pulseBoost;
      (innerPortalArch.material as THREE.MeshStandardMaterial).emissiveIntensity =
        (innerRingAligned ? 1.65 : 0.65) + pulseBoost * 0.85;

      const louverAngle = frameGraph.getLouverAngle('louver_roof');
      sunbeamShaft.visible = louverAngle > THREE.MathUtils.degToRad(20);
      louverLeverStick.rotation.z = louverAngle * 0.6;

      // Beat 3: Check if companion is holding internal latch inside drawer_atelier
      if (frameGraph.getCompanionFrameId() === 'drawer_atelier') {
        const distToLatch = Math.hypot(
          companion.root.position.x - DRAWER_LATCH_LOCAL.x,
          companion.root.position.z - DRAWER_LATCH_LOCAL.z
        );
        const nowHolding = companion.getState() === 'hold' && distToLatch <= 0.55;
        if (nowHolding !== internalLatchHeld) {
          internalLatchHeld = nowHolding;
          syncHud();
        }
      } else {
        internalLatchHeld = false;
      }

      latchPinMat.emissiveIntensity = (internalLatchHeld && louverOpen ? 1.8 : 0.45) + pulseBoost * 0.9;
      latchPin.position.y = internalLatchHeld ? 0.24 : 0.42;

      const innerNowAligned = isAngleNear(frameGraph.getRingAngle('ring_inner'), Math.PI);
      if (innerNowAligned && !innerRingAligned) {
        innerRingAligned = true;
        ctx.audio.playChime(3);
        syncHud();
      }

      // Beat 4: Gravity chute rolling Star-Core
      const chuteAngle = frameGraph.getChuteTilt('chute_delivery');
      if (chuteAngle > THREE.MathUtils.degToRad(15) && starCoreProgress < 1) {
        starCoreProgress = Math.min(1, starCoreProgress + safeDt * 1.4);
        starCoreOrb.position.z = THREE.MathUtils.lerp(-0.95, 1.05, starCoreProgress);
        starCoreOrb.rotation.x += safeDt * 5.0;
        if (starCoreProgress >= 1 && !starCoreDelivered) {
          starCoreDelivered = true;
          ctx.audio.playChime(4);
          syncHud();
        }
      }

      // Beat 4 Finale: Companion inside ring_inner reaches star projector with delivered Star-Core
      if (
        !domeUnlocked &&
        starCoreDelivered &&
        frameGraph.getCompanionFrameId() === 'ring_inner' &&
        companion.isAtTarget?.(0.65)
      ) {
        domeUnlocked = true;
        companion.setState('celebrate');
        companion.say('天文星象穹顶打开啦！我们配合得太棒了！', 6.0);
        ctx.audio.playAwakenChord();
        ctx.hud.showToast('✨ 6m 裂隙天文穹顶已启幕！星图投影点亮海滨！', 4500);
        syncHud();
      }

      // Animate parting slotted dome & rotating star projector
      if (domeUnlocked) {
        domeOpenAmount = Math.min(1, domeOpenAmount + safeDt * 0.9);
        domeLeft.position.x = -domeOpenAmount * 1.15;
        domeLeft.rotation.z = domeOpenAmount * 0.32;
        domeRight.position.x = domeOpenAmount * 1.15;
        domeRight.rotation.z = -domeOpenAmount * 0.32;
        constellationHalo.visible = true;
        constellationHalo.rotation.y += safeDt * 0.55;
        projectorSphereMat.emissiveIntensity = 1.65;
        projectorSphere.rotation.y += safeDt * 1.2;
        projectorRing.rotation.z += safeDt * 0.9;
      } else {
        projectorSphere.rotation.y += safeDt * 0.3;
      }

      outerConsoleWheel.rotation.z = frameGraph.getRingAngle('ring_outer');
      innerGear.rotation.z = frameGraph.getRingAngle('ring_inner');
    };

    const debugHandle: D22DebugHandle = {
      rotateOuterRingByDeg,
      setDrawerOffset,
      toggleLouver,
      rotateInnerRingByDeg,
      toggleChute,
      triggerCompanionCommand: (info?: CompanionCommandInfo) => handleCompanionCommand(info),
      triggerInspectionPulse,
      getOuterDrawerAlignment,
      getDrawerInnerAlignment,
      getCompanionLocalPosition: () => companion.root.position.clone(),
      getCompanionWorldPosition: () =>
        companion.getWorldPosition ? companion.getWorldPosition() : companion.root.position.clone(),
      getCompanionRotation: () => companion.root.rotation.clone(),
      getAttachedFrameId: () => frameGraph.getCompanionFrameId(),
      getLastHandoff: () => lastHandoff,
      stepSimulation(
        dt: number,
        playerPos = new THREE.Vector3(0, 1.65, 10),
        playerForward = new THREE.Vector3(0, 0, -1)
      ) {
        const st: RuntimeState = {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 0,
          idleSeconds: 0
        };
        stepCore(dt, st);
        companion.update(dt, st);
      }
    };

    return {
      update(dt: number, state: RuntimeState) {
        stepCore(dt, state);
      },

      getStateSnapshot() {
        return {
          attachedFrameId: frameGraph.getCompanionFrameId(),
          outerRingAngleDeg: Math.round(THREE.MathUtils.radToDeg(frameGraph.getRingAngle('ring_outer'))),
          outerAligned,
          drawerOffsetM: Number(frameGraph.getDrawerOffset('drawer_atelier').toFixed(2)),
          drawerExtended,
          companionInDrawer,
          louverOpen,
          internalLatchHeld,
          innerRingAngleDeg: Math.round(THREE.MathUtils.radToDeg(frameGraph.getRingAngle('ring_inner'))),
          innerRingAligned,
          chuteTilted,
          starCoreDelivered,
          companionInInnerRing,
          domeUnlocked,
          companionCmdCount,
          inspectionPulseCount,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const stepFrames = (count: number) => {
          for (let i = 0; i < count; i++) {
            debugHandle.stepSimulation(1 / 30);
          }
        };

        // Beat 1: Rotate outer ring from 90 deg -> 0 deg and verify zero-drift companion riding
        const localBeforeRotate = debugHandle.getCompanionLocalPosition();
        debugHandle.rotateOuterRingByDeg(-90);
        stepFrames(45);
        const localAfterRotate = debugHandle.getCompanionLocalPosition();
        const rotateDriftM = Math.hypot(
          localAfterRotate.x - localBeforeRotate.x,
          localAfterRotate.z - localBeforeRotate.z
        );
        const uprightAfterRotate =
          Math.abs(companion.root.rotation.x) < 1e-4 && Math.abs(companion.root.rotation.z) < 1e-4;
        const noVoidFall1 = debugHandle.getCompanionWorldPosition().y >= PUZZLE_FLOOR_Y - 0.05;
        steps.push(
          `beat1_outerAligned=${outerAligned},drift=${rotateDriftM.toFixed(4)}m,upright=${uprightAfterRotate}`
        );

        // Beat 2: Slide drawer 2.0m -> verify alignment -> [F] handoff into drawer_atelier
        debugHandle.setDrawerOffset(DRAWER_MAX_SLIDE_M);
        stepFrames(45);
        const portalsAligned = debugHandle.getOuterDrawerAlignment().aligned;
        debugHandle.triggerCompanionCommand();
        stepFrames(45);
        const inDrawer = frameGraph.getCompanionFrameId() === 'drawer_atelier';
        steps.push(`beat2_drawerExtended=${drawerExtended},aligned=${portalsAligned},inDrawer=${inDrawer}`);

        // Beat 3: Open louver + [F] hold internal latch -> rotate inner ring 180 deg ("内卡外转")
        debugHandle.toggleLouver(true);
        debugHandle.triggerCompanionCommand();
        stepFrames(45);
        const holdingLatch = internalLatchHeld;
        debugHandle.rotateInnerRingByDeg(180);
        stepFrames(60);
        steps.push(`beat3_louver=${louverOpen},latchHeld=${holdingLatch},innerAligned=${innerRingAligned}`);

        // Beat 4: Tilt gravity chute -> deliver Star-Core -> [F] enter ring_inner -> unlock slotted dome
        debugHandle.toggleChute(true);
        stepFrames(45);
        debugHandle.triggerCompanionCommand();
        stepFrames(65);
        const noVoidFallFinal = debugHandle.getCompanionWorldPosition().y >= PUZZLE_FLOOR_Y - 0.05;
        steps.push(
          `beat4_core=${starCoreDelivered},inInner=${companionInInnerRing},domeUnlocked=${domeUnlocked}`
        );

        const passed =
          outerAligned &&
          rotateDriftM < 0.02 &&
          uprightAfterRotate &&
          noVoidFall1 &&
          drawerExtended &&
          portalsAligned &&
          inDrawer &&
          louverOpen &&
          holdingLatch &&
          innerRingAligned &&
          starCoreDelivered &&
          companionInInnerRing &&
          domeUnlocked &&
          noVoidFallFinal;

        return {
          passed,
          steps,
          details: {
            outerAligned,
            rotateDriftM: Number(rotateDriftM.toFixed(5)),
            uprightAfterRotate,
            drawerExtended,
            portalsAligned,
            inDrawer,
            louverOpen,
            holdingLatch,
            innerRingAligned,
            starCoreDelivered,
            companionInInnerRing,
            domeUnlocked
          }
        };
      },

      dispose() {
        unsubTool?.();
        unsubCompanion?.();
        ctx.unregisterCommandTarget?.(CMD_TARGET_DRAWER_HANDOFF);
        ctx.unregisterCommandTarget?.(CMD_TARGET_INTERNAL_LATCH);
        ctx.unregisterCommandTarget?.(CMD_TARGET_INNER_HANDOFF);
        ctx.unregisterCommandTarget?.(CMD_TARGET_STAR_PROJECTOR);
        companion.detachFromFrame?.(ctx.scene);
        ctx.hud.setCustomActions([]);
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d22MacroMicroCoop;
