import * as THREE from 'three';
import type { DioramaBlueprint } from '../../engine/blueprint';
import {
  CompanionWaypointRouter,
  CrosshairCommandController,
  DirectionalMirrorPortal,
  type CrosshairCommandTarget,
  type PortalCrossingEvent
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

export type MirrorRealm = 'shared' | 'summer' | 'dream';

export interface D31DebugHandle {
  rotatePortal: (which?: 'primary' | 'upper') => void;
  triggerCompanionCommand: (targetId?: string) => void;
  triggerFinale: () => void;
  stepSimulation: (dt: number, playerPos: THREE.Vector3, playerForward?: THREE.Vector3) => void;
  getPrimaryPortal: () => DirectionalMirrorPortal;
  getUpperPortal: () => DirectionalMirrorPortal;
}

const MIRROR_COLORS = {
  galleryIvory: 0xf2ece1,
  galleryBorder: 0xd9cbb8,
  summerGold: 0xffc966,
  summerPeach: 0xffa673,
  summerFloor: 0xf7e7cc,
  dreamCyan: 0x76d6ff,
  dreamIndigo: 0x5c6bc0,
  dreamFloor: 0xccd8f0,
  brassFrame: 0xc99c48,
  padIdle: 0xe6b86e,
  padActive: 0x7ef2c8,
  bridgeGlow: 0x9ceeff,
  barrierRose: 0xff82a9
} as const;

const blueprint = blueprintData as unknown as DioramaBlueprint;

const SKIP_BLUEPRINT_IDS = ['d31_portal_primary', 'd31_portal_upper'];

const SUMMER_WING_PREFIX = 'd31_ward_';
const DREAM_WING_IDS = new Set([
  'd31_dream_colonnade_east',
  'd31_dream_colonnade_north',
  'd31_dream_cloud_stairs',
  'd31_dream_hourglass',
  'd31_dream_wish_well',
  'd31_dream_chime_tower',
  'd31_dream_balloon',
  'd31_dream_paper_plane'
]);

const terrainHeight = (x: number, z: number): number => {
  if (Math.abs(x) > 18) return -0.5;
  if (z <= -14 && Math.abs(x) <= 14) return 3.0;
  return 0.0;
};

/**
 * Clones materials on all descendant meshes of `group` so per-wing `clippingPlanes`
 * never mutate shared materials belonging to the corridor or skybox.
 */
function collectIsolatedMaterials(group: THREE.Object3D): THREE.Material[] {
  const mats: THREE.Material[] = [];
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      const cloned = obj.material.map((m) => {
        const c = m.clone();
        mats.push(c);
        return c;
      });
      obj.material = cloned;
    } else if (obj.material) {
      const c = obj.material.clone();
      obj.material = c;
      mats.push(c);
    }
  });
  return mats;
}

function setMaterialsClippingPlanes(materials: readonly THREE.Material[], planes: THREE.Plane[]): void {
  for (const mat of materials) {
    mat.clippingPlanes = planes;
    mat.clipShadows = planes.length > 0;
  }
}

function buildMirrorPortalFrame(
  ctx: DioramaContext,
  width: number,
  height: number,
  depth: number,
  frontColor: number,
  backColor: number
): { group: THREE.Group; frontGlow: THREE.Mesh; backGlow: THREE.Mesh } {
  const group = new THREE.Group();
  const pillarW = 0.28;
  const innerHalfW = Math.max(0.75, width * 0.5 - pillarW * 0.5);

  const frameMat = ctx.materials.toon(MIRROR_COLORS.brassFrame, { surface: 'stone' });
  const frontRimMat = ctx.materials.glow(frontColor, 1.35);
  const backRimMat = ctx.materials.glow(backColor, 1.35);

  // Left and right standing frame pillars (center opening stays clear)
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(pillarW, height, depth), frameMat);
    pillar.position.set(side * innerHalfW, height * 0.5, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    group.add(pillar);

    // Warm front trim strip (+Z)
    const frontStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, height - 0.16, 0.08), frontRimMat);
    frontStrip.position.set(side * (innerHalfW - pillarW * 0.32), height * 0.5, depth * 0.5 + 0.02);
    group.add(frontStrip);

    // Cool back trim strip (-Z)
    const backStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, height - 0.16, 0.08), backRimMat);
    backStrip.position.set(side * (innerHalfW - pillarW * 0.32), height * 0.5, -depth * 0.5 - 0.02);
    group.add(backStrip);
  }

  // Top arch lintel
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.24, 0.34, depth + 0.1), frameMat);
  lintel.position.set(0, height + 0.14, 0);
  lintel.castShadow = true;
  group.add(lintel);

  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 0.1, 0.08), frontRimMat);
  frontHeader.position.set(0, height - 0.06, depth * 0.5 + 0.02);
  group.add(frontHeader);

  const backHeader = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 0.1, 0.08), backRimMat);
  backHeader.position.set(0, height - 0.06, -depth * 0.5 - 0.02);
  group.add(backHeader);

  // Translucent directional shimmer membranes (front warm / back cool)
  const frontVeilMat = ctx.materials.toon(frontColor, { transparent: true, opacity: 0.18 });
  frontVeilMat.side = THREE.FrontSide;
  frontVeilMat.depthWrite = false;
  const frontGlow = new THREE.Mesh(new THREE.PlaneGeometry(width - pillarW * 2, height - 0.15), frontVeilMat);
  frontGlow.position.set(0, height * 0.5, 0.04);
  group.add(frontGlow);

  const backVeilMat = ctx.materials.toon(backColor, { transparent: true, opacity: 0.2 });
  backVeilMat.side = THREE.FrontSide;
  backVeilMat.depthWrite = false;
  const backGlow = new THREE.Mesh(new THREE.PlaneGeometry(width - pillarW * 2, height - 0.15), backVeilMat);
  backGlow.rotation.y = Math.PI;
  backGlow.position.set(0, height * 0.5, -0.04);
  group.add(backGlow);

  // Circular brass hinge turntable base flush with floor
  const turntable = new THREE.Mesh(
    new THREE.CylinderGeometry(width * 0.56, width * 0.6, 0.06, 24),
    ctx.materials.matte(MIRROR_COLORS.galleryBorder, { surface: 'stone' })
  );
  turntable.position.set(0, 0.03, 0);
  turntable.receiveShadow = true;
  group.add(turntable);

  return { group, frontGlow, backGlow };
}

export const d31MirrorThresholdCoop: DioramaModule = {
  meta: {
    id: 'd31_mirror_threshold_coop',
    title: 'D31 · 镜廊折界协同（Mirror Threshold Co-op）',
    subtitle:
      '穿过同一扇立镜的正反两面踏入盛夏衣帽间与暮光梦境柱廊，按 [Q] 旋转铰链镜框、[F] 派 AI 同伴穿越对侧镜面踩下配重板开启折叠天桥。',
    theme: '非欧镜廊 · 双面空间折叠协同',
    mechanics: ['双面非欧镜门', '局部裁剪预览', '铰链旋镜 [Q]', '同伴对侧配重 [F]', '空间体积切换'],
    tags: ['co-op', 'non-euclidean', 'mirror-portal', 'wardrobe', 'dream', 'expansion-assets'],
    inspirations: ['Antichamber', 'Manifold Garden', 'It Takes Two'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0, 14],
    spawnLookAt: [0, 1.8, 4],
    boundsRadius: 42
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(terrainHeight);
    ctx.audio.startAmbience('bells');

    const atmosphere = ctx.applyAtmosphere?.('daytime', {
      shadowFrustumExtent: 40,
      practicalLights: [
        { position: [-6, 3.2, 0], color: MIRROR_COLORS.summerGold, intensity: 2.0, distance: 18 },
        { position: [7, 3.4, 0], color: MIRROR_COLORS.dreamCyan, intensity: 2.0, distance: 18 },
        { position: [0, 6.2, -21], color: MIRROR_COLORS.bridgeGlow, intensity: 2.3, distance: 20 }
      ]
    });

    const root = new THREE.Group();
    root.name = 'd31_root';
    ctx.scene.add(root);

    // Apply blueprint with auto-colliders, excluding dynamic portals owned by DirectionalMirrorPortal
    const built = ctx.applyBlueprint(blueprint, SKIP_BLUEPRINT_IDS, {
      autoCollide: true,
      excludeCollisionIds: [...SKIP_BLUEPRINT_IDS]
    });

    // Organize wing groups for per-wing local THREE.Plane clipping (never global clipping!)
    const summerWingGroup = new THREE.Group();
    summerWingGroup.name = 'd31_summer_wing';
    root.add(summerWingGroup);

    const dreamWingGroup = new THREE.Group();
    dreamWingGroup.name = 'd31_dream_wing';
    root.add(dreamWingGroup);

    for (const [id, obj] of built.objectsById.entries()) {
      if (id.startsWith(SUMMER_WING_PREFIX)) {
        summerWingGroup.attach(obj);
      } else if (DREAM_WING_IDS.has(id)) {
        dreamWingGroup.attach(obj);
      }
    }

    // === Shared Mirror Gallery & Upper Mezzanine Geometry ===
    const ivoryMat = ctx.materials.matte(MIRROR_COLORS.galleryIvory, { surface: 'stone' });
    const borderMat = ctx.materials.matte(MIRROR_COLORS.galleryBorder, { surface: 'stone' });
    const summerFloorMat = ctx.materials.toon(MIRROR_COLORS.summerFloor, { surface: 'timber' });
    const dreamFloorMat = ctx.materials.toon(MIRROR_COLORS.dreamFloor, { surface: 'stone' });

    // Lower gallery deck (Y = 0)
    const lowerDeck = new THREE.Mesh(new THREE.BoxGeometry(34, 1.2, 30), ivoryMat);
    lowerDeck.position.set(0, -0.6, 3);
    lowerDeck.receiveShadow = true;
    root.add(lowerDeck);
    ctx.collision?.addWalkable({
      id: 'd31_walk_gallery_lower',
      kind: 'box',
      center: [0, -1.2, 3],
      size: [34, 1.2, 30]
    });

    // Upper mezzanine deck (Y = 3.0)
    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(28, 4.2, 14), borderMat);
    upperDeck.position.set(0, 0.9, -20);
    upperDeck.receiveShadow = true;
    upperDeck.castShadow = true;
    root.add(upperDeck);
    ctx.collision?.addWalkable({
      id: 'd31_walk_mezzanine_upper',
      kind: 'box',
      center: [0, -1.2, -20],
      size: [28, 4.2, 14]
    });

    // Folded wing floor inlays (clipped per-wing!)
    const summerRug = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.06, 17), summerFloorMat);
    summerRug.position.set(-7.5, 0.03, 0);
    summerRug.receiveShadow = true;
    summerWingGroup.add(summerRug);

    const dreamTile = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.06, 17), dreamFloorMat);
    dreamTile.position.set(8.5, 0.03, 0);
    dreamTile.receiveShadow = true;
    dreamWingGroup.add(dreamTile);

    // === Realm-Specific Walkable, Blocking, Climbable & Updraft Volumes ===
    // 1. Summer-only catwalk ramp, curtain blocker, and ribbon climbable
    const summerCatwalkMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.24, 5.0), summerFloorMat);
    summerCatwalkMesh.position.set(-3.8, 0.9, -10.5);
    summerCatwalkMesh.rotation.x = 0.28;
    summerCatwalkMesh.castShadow = true;
    summerWingGroup.add(summerCatwalkMesh);

    ctx.collision?.addWalkable({
      id: 'd31_summer_catwalk',
      kind: 'ramp',
      center: [-3.8, 0, -10.5],
      size: [3.4, 1.5, 5.0],
      rampAxis: '-z',
      enabled: false
    });

    const summerBarrierMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 2.2, 0.35),
      ctx.materials.toon(MIRROR_COLORS.summerPeach, { transparent: true, opacity: 0.72 })
    );
    summerBarrierMesh.position.set(3.8, 1.1, -4.0);
    summerWingGroup.add(summerBarrierMesh);
    ctx.collision?.addBlocker({
      id: 'd31_summer_curtain_blocker',
      center: [3.8, 0, -4.0],
      size: [2.2, 2.2, 0.45],
      enabled: false
    });

    const summerLadderMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 3.0, 0.18),
      ctx.materials.glow(MIRROR_COLORS.summerGold, 0.75)
    );
    summerLadderMesh.position.set(-8.0, 1.5, -13.4);
    summerWingGroup.add(summerLadderMesh);
    ctx.collision?.addClimbable({
      id: 'd31_summer_ribbon_climb',
      center: [-8.0, 0, -13.4],
      size: [1.3, 3.0, 0.6],
      climbSpeed: 3.6,
      enabled: false
    });

    // 2. Dream-only cloud bridge, twilight veil blocker, and levitation updraft
    const dreamBridgeMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.24, 5.0), dreamFloorMat);
    dreamBridgeMesh.position.set(3.8, 0.9, -10.5);
    dreamBridgeMesh.rotation.x = 0.28;
    dreamBridgeMesh.castShadow = true;
    dreamWingGroup.add(dreamBridgeMesh);

    ctx.collision?.addWalkable({
      id: 'd31_dream_cloud_bridge',
      kind: 'ramp',
      center: [3.8, 0, -10.5],
      size: [3.4, 1.5, 5.0],
      rampAxis: '-z',
      enabled: false
    });

    const dreamBarrierMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 2.2, 0.35),
      ctx.materials.toon(MIRROR_COLORS.dreamIndigo, { transparent: true, opacity: 0.72 })
    );
    dreamBarrierMesh.position.set(-3.8, 1.1, -4.0);
    dreamWingGroup.add(dreamBarrierMesh);
    ctx.collision?.addBlocker({
      id: 'd31_dream_veil_blocker',
      center: [-3.8, 0, -4.0],
      size: [2.2, 2.2, 0.45],
      enabled: false
    });

    const dreamUpdraftMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.25, 3.6, 16, 1, true),
      ctx.materials.toon(MIRROR_COLORS.dreamCyan, { transparent: true, opacity: 0.22 })
    );
    dreamUpdraftMesh.position.set(8.0, 1.8, -11.0);
    dreamWingGroup.add(dreamUpdraftMesh);
    ctx.collision?.addUpdraft({
      id: 'd31_dream_updraft',
      center: [8.0, 0, -11.0],
      size: [2.6, 4.0, 2.6],
      liftSpeed: 5.2,
      maxHeight: 4.0,
      enabled: false
    });

    // Isolate cloned wing materials for per-wing THREE.Plane local clipping
    const summerClippedMaterials = collectIsolatedMaterials(summerWingGroup);
    const dreamClippedMaterials = collectIsolatedMaterials(dreamWingGroup);
    const summerClipPlane = new THREE.Plane();
    const dreamClipPlane = new THREE.Plane();

    // === Hero Mirror Portals (DirectionalMirrorPortal) ===
    const primaryVisual = buildMirrorPortalFrame(
      ctx,
      2.4,
      3.3,
      0.65,
      MIRROR_COLORS.summerGold,
      MIRROR_COLORS.dreamCyan
    );
    primaryVisual.group.name = 'd31_portal_primary_frame';
    primaryVisual.group.position.set(0, 0, 4);
    root.add(primaryVisual.group);

    const portalPrimary = new DirectionalMirrorPortal({
      id: 'd31_primary',
      frameObject: primaryVisual.group,
      frontRealmId: 'summer',
      backRealmId: 'dream',
      frameWidth: 2.4,
      apertureWidth: 1.8,
      apertureHeight: 2.9,
      frameDepth: 0.65,
      hysteresisM: 0.18,
      cooldownSec: 0.25,
      angularSpeedRad: Math.PI * 2.2
    });
    if (ctx.collision) {
      portalPrimary.attachColliders(ctx.collision);
    }

    const upperVisual = buildMirrorPortalFrame(
      ctx,
      2.0,
      2.9,
      0.65,
      MIRROR_COLORS.summerGold,
      MIRROR_COLORS.dreamCyan
    );
    upperVisual.group.name = 'd31_portal_upper_frame';
    upperVisual.group.position.set(0, 3.0, -16);
    root.add(upperVisual.group);

    const portalUpper = new DirectionalMirrorPortal({
      id: 'd31_upper',
      frameObject: upperVisual.group,
      frontRealmId: 'summer',
      backRealmId: 'dream',
      frameWidth: 2.0,
      apertureWidth: 1.44,
      apertureHeight: 2.6,
      frameDepth: 0.65,
      hysteresisM: 0.18,
      cooldownSec: 0.25,
      angularSpeedRad: Math.PI * 2.2
    });
    if (ctx.collision) {
      portalUpper.attachColliders(ctx.collision);
    }

    // === Co-op Folded Skybridge & Counterweight Pads ===
    const foldedBridgeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.24, 6.4),
      ctx.materials.glow(MIRROR_COLORS.bridgeGlow, 0.85)
    );
    foldedBridgeMesh.position.set(0, 1.5, -11.0);
    foldedBridgeMesh.rotation.x = Math.atan2(3.0, 6.0);
    foldedBridgeMesh.visible = false;
    root.add(foldedBridgeMesh);

    ctx.collision?.addWalkable({
      id: 'd31_folded_bridge',
      kind: 'ramp',
      center: [0, 0, -11.0],
      size: [3.2, 3.0, 6.4],
      rampAxis: '-z',
      enabled: false
    });

    const bridgeBarrierMesh = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 2.2, 0.24),
      ctx.materials.glow(MIRROR_COLORS.barrierRose, 0.9)
    );
    bridgeBarrierMesh.position.set(0, 1.1, -8.0);
    root.add(bridgeBarrierMesh);
    ctx.collision?.addBlocker({
      id: 'd31_bridge_barrier',
      center: [0, 0, -8.0],
      size: [3.6, 2.2, 0.4],
      enabled: true
    });

    const pad1Mat = ctx.materials.glow(MIRROR_COLORS.padIdle, 0.8);
    const counterweightPad1 = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.14, 20), pad1Mat);
    counterweightPad1.position.set(-4.5, 0.07, 4.0);
    root.add(counterweightPad1);

    const pad2Mat = ctx.materials.glow(MIRROR_COLORS.padIdle, 0.8);
    const counterweightPad2 = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.14, 20), pad2Mat);
    counterweightPad2.position.set(4.0, 3.07, -20.0);
    root.add(counterweightPad2);

    // Finale Resonance Halo around Celestial Orrery
    const finaleHaloMat = ctx.materials.glow(MIRROR_COLORS.summerGold, 1.4);
    const finaleHalo = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.09, 10, 32), finaleHaloMat);
    finaleHalo.rotation.x = Math.PI / 2;
    finaleHalo.position.set(0, 5.1, -23);
    finaleHalo.visible = false;
    root.add(finaleHalo);

    // === AI Companion, Router & Crosshair Command Controller ===
    const companion = ctx.createCompanion([2.4, 0, 11.5]);
    companion.setSafeAnchor?.(new THREE.Vector3(2.4, 0, 11.5));
    const router = new CompanionWaypointRouter(companion);

    const baseHint =
      '穿过镜门正反两面切换盛夏/暮光空间 · [Q] 铰链旋镜 90° · [F] 派同伴穿越对侧镜面踩配重 · [E] 机关交互';

    const crosshair = new CrosshairCommandController({
      parent: root,
      materials: ctx.materials,
      hud: ctx.hud,
      defaultHint: baseHint,
      raycast: ctx.raycast,
      router,
      companion
    });

    // === Gameplay State ===
    let activeRealm: MirrorRealm = 'shared';
    let frontCrossCount = 0;
    let backCrossCount = 0;
    let portalRotateCount = 0;
    let companionCrossedOppositeFace = false;
    let counterweight1Pressed = false;
    let counterweight2Pressed = false;
    let upperPortalCrossed = false;
    let finaleAwakened = false;
    let simTime = 0;
    let lastPlayerPos = new THREE.Vector3(0, 1.65, 14);

    const updateWingClipping = () => {
      portalPrimary.updateClippingPlane('front', summerClipPlane);
      portalPrimary.updateClippingPlane('back', dreamClipPlane);

      if (finaleAwakened) {
        setMaterialsClippingPlanes(summerClippedMaterials, []);
        setMaterialsClippingPlanes(dreamClippedMaterials, []);
        return;
      }

      if (activeRealm === 'summer') {
        setMaterialsClippingPlanes(summerClippedMaterials, []);
        setMaterialsClippingPlanes(dreamClippedMaterials, [dreamClipPlane]);
      } else if (activeRealm === 'dream') {
        setMaterialsClippingPlanes(summerClippedMaterials, [summerClipPlane]);
        setMaterialsClippingPlanes(dreamClippedMaterials, []);
      } else {
        setMaterialsClippingPlanes(summerClippedMaterials, [summerClipPlane]);
        setMaterialsClippingPlanes(dreamClippedMaterials, [dreamClipPlane]);
      }
    };

    const applyRealmState = (nextRealm: MirrorRealm) => {
      activeRealm = nextRealm;
      const isSummer = nextRealm === 'summer' || finaleAwakened;
      const isDream = nextRealm === 'dream' || finaleAwakened;

      ctx.collision?.setWalkableEnabled('d31_summer_catwalk', isSummer);
      ctx.collision?.setBlockerEnabled('d31_summer_curtain_blocker', nextRealm === 'summer' && !finaleAwakened);
      ctx.collision?.setClimbableEnabled('d31_summer_ribbon_climb', isSummer);

      ctx.collision?.setWalkableEnabled('d31_dream_cloud_bridge', isDream);
      ctx.collision?.setBlockerEnabled('d31_dream_veil_blocker', nextRealm === 'dream' && !finaleAwakened);
      ctx.collision?.setUpdraftEnabled('d31_dream_updraft', isDream);

      summerBarrierMesh.visible = nextRealm === 'summer' && !finaleAwakened;
      dreamBarrierMesh.visible = nextRealm === 'dream' && !finaleAwakened;
      dreamUpdraftMesh.visible = isDream;

      updateWingClipping();
    };

    const unlockFoldedBridge = () => {
      if (counterweight1Pressed) return;
      counterweight1Pressed = true;
      pad1Mat.color.setHex(MIRROR_COLORS.padActive);
      pad1Mat.emissive.setHex(MIRROR_COLORS.padActive);
      foldedBridgeMesh.visible = true;
      bridgeBarrierMesh.visible = false;
      ctx.collision?.setWalkableEnabled('d31_folded_bridge', true);
      ctx.collision?.setBlockerEnabled('d31_bridge_barrier', false);
      ctx.audio.playChime(2);
      ctx.hud.showToast('同伴穿过对侧镜面踩下配重板！通往二层夹层的镜面折叠天桥已展开。');
      refreshHud();
    };

    const activateCounterweight2 = () => {
      if (counterweight2Pressed) return;
      counterweight2Pressed = true;
      pad2Mat.color.setHex(MIRROR_COLORS.padActive);
      pad2Mat.emissive.setHex(MIRROR_COLORS.padActive);
      ctx.audio.playChime(3);
      ctx.hud.showToast('同伴已站稳二层配重板！现在可按 [E] 启动天球仪终章共鸣。');
      refreshHud();
    };

    const awakenFinale = () => {
      if (finaleAwakened) return;
      if (!counterweight1Pressed) {
        ctx.hud.showToast('请先旋转主镜框并派同伴 [F] 踩下底层配重板展开天桥！');
        return;
      }
      finaleAwakened = true;
      finaleHalo.visible = true;
      applyRealmState(activeRealm);
      ctx.audio.playAwakenChord();
      companion.say('盛夏衣帽间和暮光柱廊终于在镜子里重合成同一个世界啦！', 4.5);
      ctx.hud.showToast('镜廊折界共鸣完成！盛夏与暮光双重空间已彻底交融。', 5000);
      refreshHud();
    };

    const rotatePortal = (which?: 'primary' | 'upper') => {
      const targetPortal =
        which === 'upper' || (!which && lastPlayerPos.z < -10) ? portalUpper : portalPrimary;
      targetPortal.rotateBy(Math.PI / 2);
      portalRotateCount++;
      ctx.audio.playInteract();
      const deg = Math.round(THREE.MathUtils.radToDeg(targetPortal.getTargetAngleRad())) % 360;
      ctx.hud.showToast(
        `${targetPortal === portalPrimary ? '主镜门' : '二层浮空门廊'}已铰链旋转至 ${deg}°，两侧碰撞立柱与裁剪平面已同步！`
      );
      refreshHud();
    };

    const dispatchCompanionToPad1 = () => {
      const approach = portalPrimary.getFaceWaypoint('front', 2.2);
      const exitThroughOpposite = portalPrimary.getFaceWaypoint('back', 2.2);
      const padPos = new THREE.Vector3(-4.5, 0, 4.0);
      router.setRoute(
        [
          {
            id: 'd31_wp_portal_entry',
            position: approach,
            toleranceM: 0.75,
            speech: '收到！我从镜门另一面穿过去踩住配重板！'
          },
          {
            id: 'd31_wp_portal_exit',
            position: exitThroughOpposite,
            toleranceM: 0.75
          },
          {
            id: 'd31_wp_pad1',
            position: padPos,
            toleranceM: 0.85,
            onArrive: () => {
              unlockFoldedBridge();
            }
          }
        ],
        { holdAtEnd: true }
      );
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }
      refreshHud();
    };

    const dispatchCompanionToPad2 = () => {
      const upperEntry = portalUpper.getFaceWaypoint('front', 1.8);
      const upperExit = portalUpper.getFaceWaypoint('back', 1.8);
      const pad2Pos = new THREE.Vector3(4.0, 3.0, -20.0);
      router.setRoute(
        [
          {
            id: 'd31_wp_upper_entry',
            position: upperEntry,
            toleranceM: 0.8,
            speech: '我去穿过二层浮空门廊，帮你压住天球仪配重！'
          },
          {
            id: 'd31_wp_upper_exit',
            position: upperExit,
            toleranceM: 0.8
          },
          {
            id: 'd31_wp_pad2',
            position: pad2Pos,
            toleranceM: 0.9,
            onArrive: () => {
              activateCounterweight2();
            }
          }
        ],
        { holdAtEnd: true }
      );
      if (ctx.audio.playCommandDispatch) {
        ctx.audio.playCommandDispatch();
      } else {
        ctx.audio.playInteract();
      }
      refreshHud();
    };

    const getCommandTargets = (): CrosshairCommandTarget[] => [
      {
        id: 'd31_cmd_counterweight_1',
        position: counterweightPad1.position.clone(),
        object: counterweightPad1,
        actionVerb: '穿镜踩下底层配重板',
        label: '镜廊配重 1',
        enabled: !counterweight1Pressed,
        onDispatch: dispatchCompanionToPad1
      },
      {
        id: 'd31_cmd_counterweight_2',
        position: counterweightPad2.position.clone(),
        object: counterweightPad2,
        actionVerb: '穿门踩下二层配重板',
        label: '天球仪配重 2',
        enabled: counterweight1Pressed && !counterweight2Pressed,
        onDispatch: dispatchCompanionToPad2
      }
    ];

    const issueCompanionCommand = (explicitTargetId?: string) => {
      const targets = getCommandTargets();
      if (explicitTargetId) {
        const match = targets.find((t) => t.id === explicitTargetId);
        if (match) {
          crosshair.dispatch(match);
          return;
        }
      }
      const hovered = crosshair.getHoveredTarget();
      if (hovered && hovered.enabled !== false) {
        crosshair.dispatch(hovered);
        return;
      }
      const nextEnabled = targets.find((t) => t.enabled !== false);
      if (nextEnabled) {
        crosshair.dispatch(nextEnabled);
      }
    };

    const handlePortalCrossing = (ev: PortalCrossingEvent) => {
      if (ev.actorId === 'player') {
        const nextRealm = ev.targetRealmId as MirrorRealm;
        if (ev.portalId === 'd31_primary') {
          if (ev.face === 'front') {
            frontCrossCount++;
            ctx.hud.showToast('穿过暖金正面镜面 → 折入盛夏衣帽间（Summer Atelier）！');
          } else {
            backCrossCount++;
            ctx.hud.showToast('穿过冷青背面镜面 → 折入暮光梦境柱廊（Dream Colonnade）！');
          }
        } else if (ev.portalId === 'd31_upper') {
          upperPortalCrossed = true;
          ctx.hud.showToast('穿过二层浮空镜门，抵达天球仪共鸣圣殿！');
        }
        applyRealmState(nextRealm);
        ctx.audio.playChime(ev.face === 'front' ? 0 : 1);
        refreshHud();
      } else if (ev.actorId === 'companion') {
        companionCrossedOppositeFace = true;
        ctx.audio.playChime(1);
        refreshHud();
      }
    };

    const refreshHud = () => {
      const realmLabel =
        finaleAwakened
          ? '双界共鸣'
          : activeRealm === 'summer'
            ? '盛夏衣帽间'
            : activeRealm === 'dream'
              ? '暮光梦境柱廊'
              : '共享镜廊';
      ctx.hud.setStatusBadge(`当前折界：${realmLabel}`);
      ctx.hud.setObjectives([
        { id: 'front_cross', label: '穿过主镜门正面进入盛夏衣帽间', done: frontCrossCount > 0 },
        { id: 'back_cross', label: '绕行穿过主镜门背面进入暮光梦境柱廊', done: backCrossCount > 0 },
        {
          id: 'rotate_and_pad1',
          label: '按 [Q] 旋转主镜框并按 [F] 派同伴踩下配重展开天桥',
          done: portalRotateCount > 0 && counterweight1Pressed
        },
        { id: 'finale', label: '登上二层夹层启动天球仪双界共鸣', done: finaleAwakened }
      ]);

      const actions: CustomActionButton[] = [
        {
          id: 'd31_act_rotate_primary',
          label: '铰链旋转主镜框 90°',
          active: portalRotateCount % 2 === 1,
          onClick: () => rotatePortal('primary')
        },
        {
          id: 'd31_act_command_companion',
          label: counterweight1Pressed ? '派同伴踩二层配重' : '派同伴穿镜踩配重',
          active: router.isRouting(),
          onClick: () => issueCompanionCommand()
        },
        {
          id: 'd31_act_rotate_upper',
          label: '旋转二层浮空门廊',
          onClick: () => rotatePortal('upper')
        }
      ];
      ctx.hud.setCustomActions(actions);
    };

    // === Input Hooks & Interactables ===
    const unsubTool = ctx.onActiveToolUse?.((_info: ActiveToolUseInfo) => {
      rotatePortal();
    });

    const unsubCompanion = ctx.onCompanionCommand?.((_info: CompanionCommandInfo) => {
      issueCompanionCommand();
    });

    ctx.registerInteractable({
      id: 'd31_interact_hinge',
      label: '铰链旋转主镜门 90°',
      object: primaryVisual.group,
      radius: 4.2,
      onInteract: () => rotatePortal('primary')
    });

    ctx.registerInteractable({
      id: 'd31_interact_counterweight',
      label: '指派同伴穿越对侧镜面踩下配重板',
      object: counterweightPad1,
      radius: 4.5,
      onInteract: () => {
        if (!counterweight1Pressed) {
          dispatchCompanionToPad1();
        } else if (!counterweight2Pressed) {
          dispatchCompanionToPad2();
        } else {
          awakenFinale();
        }
      }
    });

    const orreryObj = built.objectsById.get('d31_dream_orrery') ?? finaleHalo;
    ctx.registerInteractable({
      id: 'd31_interact_orrery',
      label: '启动天球仪双界共鸣',
      object: orreryObj,
      radius: 4.8,
      onInteract: () => awakenFinale()
    });

    applyRealmState('shared');
    ctx.hud.setHint(baseHint);
    refreshHud();

    const _compPos = new THREE.Vector3();

    const stepCore = (dt: number, playerPos: THREE.Vector3, playerForward: THREE.Vector3) => {
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      simTime += safeDt;
      lastPlayerPos.copy(playerPos);

      portalPrimary.step(safeDt);
      portalUpper.step(safeDt);
      updateWingClipping();

      // Evaluate directional mirror portal crossings for both player and AI companion
      const p1 = portalPrimary.evaluateActor('player', playerPos, safeDt);
      if (p1.crossing) handlePortalCrossing(p1.crossing);

      const p2 = portalUpper.evaluateActor('player', playerPos, safeDt);
      if (p2.crossing) handlePortalCrossing(p2.crossing);

      const compPos = companion.getWorldPosition
        ? companion.getWorldPosition(_compPos)
        : _compPos.copy(companion.root.position);
      const c1 = portalPrimary.evaluateActor('companion', compPos, safeDt);
      if (c1.crossing) handlePortalCrossing(c1.crossing);

      const c2 = portalUpper.evaluateActor('companion', compPos, safeDt);
      if (c2.crossing) handlePortalCrossing(c2.crossing);

      crosshair.update(safeDt, playerPos, playerForward, getCommandTargets());
      router.update();

      // Subtle living motion on shimmer veils & finale halo
      primaryVisual.frontGlow.scale.y = 1 + Math.sin(simTime * 2.2) * 0.015;
      primaryVisual.backGlow.scale.y = 1 + Math.cos(simTime * 2.2) * 0.015;
      if (finaleAwakened) {
        finaleHalo.rotation.z += safeDt * 0.9;
      }
    };

    const debugHandle: D31DebugHandle = {
      rotatePortal,
      triggerCompanionCommand: issueCompanionCommand,
      triggerFinale: awakenFinale,
      stepSimulation(dt, playerPos, playerForward = new THREE.Vector3(0, 0, -1)) {
        const state: RuntimeState = {
          elapsed: simTime,
          cameraMode: 'first-person',
          playerPosition: playerPos,
          playerForward,
          playerSpeed: 3.0,
          idleSeconds: 0
        };
        stepCore(dt, playerPos, playerForward);
        companion.update(dt, state);
      },
      getPrimaryPortal: () => portalPrimary,
      getUpperPortal: () => portalUpper
    };

    return {
      update(dt: number, state: RuntimeState) {
        stepCore(dt, state.playerPosition, state.playerForward);
      },

      getStateSnapshot() {
        return {
          activeRealm,
          frontCrossCount,
          backCrossCount,
          portalRotateCount,
          primaryPortalAngleDeg: Math.round(THREE.MathUtils.radToDeg(portalPrimary.getAngleRad())),
          companionCrossedOppositeFace,
          counterweight1Pressed,
          counterweight2Pressed,
          upperPortalCrossed,
          finaleAwakened,
          companionState: companion.getState(),
          _debug: debugHandle
        };
      },

      runHeadlessSelfTest(): SelfTestResult {
        const steps: string[] = [];
        const dt = 1 / 30;
        portalPrimary.resetActor('player');
        portalUpper.resetActor('player');

        // 1. Walk across warm front face (+Z -> -Z) into sunlit Summer Wardrobe Atelier
        const frontPath = [
          new THREE.Vector3(0, 1.65, 6.2),
          new THREE.Vector3(0, 1.65, 4.8),
          new THREE.Vector3(0, 1.65, 4.0),
          new THREE.Vector3(0, 1.65, 3.4),
          new THREE.Vector3(0, 1.65, 2.2)
        ];
        for (const p of frontPath) {
          debugHandle.stepSimulation(dt, p, new THREE.Vector3(0, 0, -1));
        }
        const summerEntered = activeRealm === 'summer' && frontCrossCount >= 1;
        steps.push(`front_face_summer=${summerEntered}`);

        // 2. Walk around outside frame (no false crossing), then step through cool back face (-Z -> +Z) into Twilight Dream Colonnade
        for (let i = 0; i < 10; i++) {
          debugHandle.stepSimulation(dt, new THREE.Vector3(0, 1.65, 2.2), new THREE.Vector3(0, 0, 1));
        }
        const backPath = [
          new THREE.Vector3(0, 1.65, 2.4),
          new THREE.Vector3(0, 1.65, 3.6),
          new THREE.Vector3(0, 1.65, 4.0),
          new THREE.Vector3(0, 1.65, 4.6),
          new THREE.Vector3(0, 1.65, 5.8)
        ];
        for (const p of backPath) {
          debugHandle.stepSimulation(dt, p, new THREE.Vector3(0, 0, 1));
        }
        const dreamEntered = activeRealm === 'dream' && backCrossCount >= 1;
        steps.push(`back_face_dream=${dreamEntered}`);

        // 3. Press [Q] to hinge-rotate primary mirror portal by 90 degrees and verify synced pillar colliders
        rotatePortal('primary');
        for (let i = 0; i < 35; i++) {
          debugHandle.stepSimulation(dt, new THREE.Vector3(0, 1.65, 6.2), new THREE.Vector3(0, 0, -1));
        }
        const rotatedNormal = portalPrimary.getWorldFrontNormal();
        const rotationSynced = Math.abs(rotatedNormal.x - 1) < 0.05 && Math.abs(rotatedNormal.z) < 0.05;
        const centerPassable = ctx.collision
          ? !ctx.collision.resolveHorizontalBlockers(0, 4, 0, 4, 0).collided
          : true;
        const rotatedPillarBlocks = ctx.collision
          ? ctx.collision.resolveHorizontalBlockers(0, 5.05, 0, 5.05, 0).collided
          : true;
        steps.push(`q_rotation_synced=${rotationSynced && centerPassable && rotatedPillarBlocks}`);

        // 4. Press [F] to send AI companion through opposite portal face onto counterweight pad 1
        issueCompanionCommand('d31_cmd_counterweight_1');
        for (let i = 0; i < 240; i++) {
          debugHandle.stepSimulation(dt, new THREE.Vector3(0, 1.65, 6.2), new THREE.Vector3(0, 0, -1));
          if (counterweight1Pressed) break;
        }
        const bridgeUnlocked = counterweight1Pressed && companionCrossedOppositeFace;
        steps.push(`f_companion_counterweight=${bridgeUnlocked}`);

        // 5. Cross upper portal, send companion to pad 2, and awaken finale
        const upperPath = [
          new THREE.Vector3(0, 4.65, -14.2),
          new THREE.Vector3(0, 4.65, -16.0),
          new THREE.Vector3(0, 4.65, -17.8)
        ];
        for (const p of upperPath) {
          debugHandle.stepSimulation(dt, p, new THREE.Vector3(0, 0, -1));
        }
        issueCompanionCommand('d31_cmd_counterweight_2');
        for (let i = 0; i < 320; i++) {
          debugHandle.stepSimulation(dt, new THREE.Vector3(0, 4.65, -19.5), new THREE.Vector3(0, 0, -1));
          if (counterweight2Pressed) break;
        }
        awakenFinale();
        steps.push(`finale_awakened=${finaleAwakened}`);

        const passed =
          summerEntered &&
          dreamEntered &&
          rotationSynced &&
          centerPassable &&
          rotatedPillarBlocks &&
          bridgeUnlocked &&
          upperPortalCrossed &&
          finaleAwakened;

        return {
          passed,
          steps,
          details: {
            activeRealm,
            frontCrossCount,
            backCrossCount,
            portalRotateCount,
            rotationSynced,
            centerPassable,
            rotatedPillarBlocks,
            companionCrossedOppositeFace,
            counterweight1Pressed,
            counterweight2Pressed,
            upperPortalCrossed,
            finaleAwakened
          }
        };
      },

      dispose() {
        ctx.audio.stopAmbience();
        unsubTool?.();
        unsubCompanion?.();
        router.cancel();
        crosshair.dispose();
        if (ctx.collision) {
          portalPrimary.detachColliders(ctx.collision);
          portalUpper.detachColliders(ctx.collision);
        }
        ctx.hud.setCustomActions([]);
        ctx.hud.setHint('');
        atmosphere?.dispose();
        disposeObjectTree(root);
        ctx.scene.remove(root);
      }
    };
  }
};

export default d31MirrorThresholdCoop;
