import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { DioramaBlueprint } from '../../engine/blueprint';
import type {
  AtmosphereHandle,
  AtmosphereMood,
  AtmospherePreset,
  DioramaContext,
  DioramaInstance,
  DioramaModule
} from '../../engine/types';
import blueprintData from './blueprint.json';

type TimeSlot = 'afternoon' | 'sunset' | 'starlight';

interface TimePreset {
  label: string;
  mood: AtmosphereMood;
  skyZenith: number;
  skyHorizon: number;
  skyGround: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  exposure: number;
  elevationDeg: number;
  azimuthDeg: number;
  waterShallow: number;
  waterDeep: number;
  reflectorTint: number;
  fresnelBaseAlpha: number;
  celestialColor: number;
}

function solarArcPosition(elevationDeg: number, azimuthDeg: number, radius = 56): [number, number, number] {
  const el = THREE.MathUtils.degToRad(elevationDeg);
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const horiz = Math.cos(el) * radius;
  return [
    Number((Math.sin(az) * horiz).toFixed(2)),
    Number((Math.sin(el) * radius).toFixed(2)),
    Number((Math.cos(az) * horiz).toFixed(2))
  ];
}

const TIME_PRESETS: Record<TimeSlot, TimePreset> = {
  afternoon: {
    label: '午后晴空',
    mood: 'daytime',
    skyZenith: 0x5caee8,
    skyHorizon: 0xbce2fa,
    skyGround: 0xa6d2ec,
    fogColor: 0xe2f3fc,
    fogDensity: 0.0052,
    sunColor: 0xfff5d8,
    sunIntensity: 1.58,
    hemiSky: 0xe8f5fc,
    hemiGround: 0x8baad0,
    hemiIntensity: 1.0,
    exposure: 1.06,
    elevationDeg: 52,
    azimuthDeg: 38,
    waterShallow: 0x82c7eb,
    waterDeep: 0x5ba3d4,
    reflectorTint: 0xa4cee8,
    fresnelBaseAlpha: 0.22,
    celestialColor: 0xfff8dc
  },
  sunset: {
    label: '橘子黄昏',
    mood: 'sunset',
    skyZenith: 0x5c69a4,
    skyHorizon: 0xf6a17e,
    skyGround: 0x8b6782,
    fogColor: 0xf3bda6,
    fogDensity: 0.0064,
    sunColor: 0xffbf76,
    sunIntensity: 1.48,
    hemiSky: 0xffd7ba,
    hemiGround: 0x736b96,
    hemiIntensity: 0.88,
    exposure: 1.04,
    elevationDeg: 14,
    azimuthDeg: -72,
    waterShallow: 0xd999ad,
    waterDeep: 0x8f6b94,
    reflectorTint: 0xc9a0b4,
    fresnelBaseAlpha: 0.20,
    celestialColor: 0xffb86b
  },
  starlight: {
    label: '星夜极光',
    mood: 'twilight',
    skyZenith: 0x181f42,
    skyHorizon: 0x3b487d,
    skyGround: 0x1d203d,
    fogColor: 0x2d3663,
    fogDensity: 0.0076,
    sunColor: 0xc2d4ff,
    sunIntensity: 0.86,
    hemiSky: 0x6b7cb8,
    hemiGround: 0x2b2848,
    hemiIntensity: 0.78,
    exposure: 0.98,
    elevationDeg: 34,
    azimuthDeg: -155,
    waterShallow: 0x3c588d,
    waterDeep: 0x1d2b54,
    reflectorTint: 0x758ec0,
    fresnelBaseAlpha: 0.16,
    celestialColor: 0xdce8ff
  }
};

const TIME_ORDER: TimeSlot[] = ['afternoon', 'sunset', 'starlight'];

const STEPPING_STONE_COORDS: Array<{ x: number; z: number; r: number }> = Array.from({ length: 9 }, (_, i) => {
  const t = i / 8;
  return {
    x: Math.sin(t * Math.PI * 1.5) * 2.4,
    z: 12.2 - t * 11.2,
    r: 1.08
  };
});

const SHALLOW_BRINE_FLOOR_Y = -0.22;
const WATER_SURFACE_Y = -0.032;

function saltLakeHeight(x: number, z: number): number {
  // South stone dock (dry, above brine)
  if (Math.hypot(x, z - 16.5) <= 4.35) {
    return 0.08;
  }
  // Central Bell Tower Island (dry, above brine)
  if (Math.hypot(x, z + 4.5) <= 5.85) {
    return 0.12;
  }
  // West photo vantage arch stone plinth (dry, above brine)
  if (Math.hypot(x + 8.3, z - 4.3) <= 2.6) {
    return 0.06;
  }
  // Raised salt-crust stepping stones connecting dock to island
  for (const s of STEPPING_STONE_COORDS) {
    if (Math.hypot(x - s.x, z - s.z) <= s.r) {
      return 0.05;
    }
  }
  // Shallow ankle-deep brine lakebed
  return SHALLOW_BRINE_FLOOR_Y;
}

function isInShallowBrine(x: number, z: number): boolean {
  return saltLakeHeight(x, z) < WATER_SURFACE_Y - 0.04;
}

const BRINE_FRESNEL_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const BRINE_FRESNEL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallowColor;
  uniform vec3 uDeepColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uFresnelPower;
  uniform float uBaseAlpha;
  uniform vec2 uRippleCenter;
  uniform float uRippleTime;
  uniform float uRippleStrength;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vec2 p = vWorldPos.xz;
    float w1 = sin(p.x * 1.4 + uTime * 0.85) * cos(p.y * 1.3 - uTime * 0.65);
    float w2 = sin((p.x + p.y) * 2.1 - uTime * 1.1) * 0.5;
    vec3 normal = normalize(vec3((w1 + w2) * 0.018, 1.0, (w1 - w2) * 0.018));

    float rDist = length(p - uRippleCenter);
    float ringWave = sin(rDist * 9.0 - uRippleTime * 6.5) * exp(-rDist * 0.72) * uRippleStrength;
    vec2 rDir = rDist > 0.001 ? (p - uRippleCenter) / rDist : vec2(0.0);
    normal = normalize(normal + vec3(rDir.x * ringWave * 0.14, 0.0, rDir.y * ringWave * 0.14));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float ndotv = max(dot(normal, viewDir), 0.0);
    float fresnel = clamp(pow(1.0 - ndotv, uFresnelPower), 0.0, 1.0);

    float radial = clamp(length(p) / 30.0, 0.0, 1.0);
    vec3 brineTint = mix(uShallowColor, uDeepColor, radial * 0.62);
    brineTint = mix(brineTint, uHorizonColor, fresnel * 0.55);

    vec3 reflDir = reflect(-normalize(uSunDir), normal);
    float spec = pow(max(dot(reflDir, viewDir), 0.0), 42.0);
    vec3 finalColor = brineTint + uSunColor * spec * (0.45 + fresnel * 0.55);

    float ringCrest = max(0.0, ringWave) * 0.55;
    finalColor += vec3(0.95, 0.98, 1.0) * ringCrest;

    float alpha = clamp(uBaseAlpha + fresnel * 0.34 + spec * 0.28 + ringCrest * 0.45, 0.08, 0.78);
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

const d02MirrorSaltLake: DioramaModule = {
  meta: {
    id: 'd02_mirror_saltlake',
    title: 'D02 天空之镜盐湖岛',
    subtitle: '黑胶日晷太阳弧 × 实时平面镜面盐湖 × 浅滩盐壳步石 × 星空倒影构图',
    theme: '镜面盐湖 / 平面反射光学 × 拍照构图',
    mechanics: ['黑胶日晷太阳弧时段切换', '实时平面镜面与菲涅尔盐湖', '浅滩涉水阻尼与波纹', '相机对准倒影构图解谜', '星夜浮空灯笼唤醒'],
    tags: ['3D', 'reflection', 'optics', 'time-slice', 'photography', 'companion'],
    inspirations: ['TOEM (拍照构图)', 'Monument Valley (镜面对称)', 'Gris (色彩情感转场)'],
    status: 'prototype',
    defaultCameraMode: 'first-person',
    spawnPosition: [0, 0.08, 17.5],
    spawnLookAt: [0, 3.2, -5],
    boundsRadius: 24
  },

  create(ctx: DioramaContext): DioramaInstance {
    ctx.setTerrainHeightSampler(saltLakeHeight);

    const root = new THREE.Group();
    ctx.scene.add(root);

    // Register full blueprint for Godot 1:1 export & audit
    ctx.setBlueprint(blueprintData as DioramaBlueprint);
    ctx.registerBlueprintColliders?.(blueprintData as DioramaBlueprint);

    // Dynamic shallow-brine wading drag volume (applies smooth viscous slowdown only off dry stones)
    const brineDragAnchor = new THREE.Object3D();
    brineDragAnchor.name = 'shallow_brine_drag_anchor';
    brineDragAnchor.position.set(0, SHALLOW_BRINE_FLOOR_Y - 0.1, 0);
    root.add(brineDragAnchor);
    ctx.collision?.addWalkable({
      id: 'shallow_brine_drag',
      kind: 'platform',
      center: [0, SHALLOW_BRINE_FLOOR_Y - 0.1, 0],
      size: [72, 0.1, 72],
      object: brineDragAnchor,
      attachable: true,
      enabled: true,
      tag: 'shallow_brine'
    });

    // Atmosphere management via ctx.applyAtmosphere with headless fallback
    let atmosphereHandle: AtmosphereHandle | null = null;
    let fallbackHemi: THREE.HemisphereLight | null = null;
    let fallbackSun: THREE.DirectionalLight | null = null;
    const currentSunPos = new THREE.Vector3();

    const applyAtmosphereForPreset = (preset: TimePreset) => {
      const sunPosition = solarArcPosition(preset.elevationDeg, preset.azimuthDeg, 56);
      currentSunPos.set(sunPosition[0], sunPosition[1], sunPosition[2]);

      const overrides: Partial<AtmospherePreset> = {
        mood: preset.mood,
        skyZenith: preset.skyZenith,
        skyHorizon: preset.skyHorizon,
        skyGround: preset.skyGround,
        fogColor: preset.fogColor,
        fogDensity: preset.fogDensity,
        sunColor: preset.sunColor,
        sunIntensity: preset.sunIntensity,
        sunPosition,
        hemiSkyColor: preset.hemiSky,
        hemiGroundColor: preset.hemiGround,
        hemiIntensity: preset.hemiIntensity,
        exposure: preset.exposure
      };

      if (ctx.applyAtmosphere) {
        atmosphereHandle = ctx.applyAtmosphere(overrides, {
          shadowFrustumExtent: 32,
          practicalLights: [
            { position: [0, 3.2, -4.5], color: ctx.palette.lampWarm, intensity: 1.5, distance: 12 },
            { position: [2.4, 1.5, 15.0], color: ctx.palette.lampWarm, intensity: 1.1, distance: 8 }
          ]
        });
      } else {
        ctx.scene.background = new THREE.Color(preset.skyHorizon);
        ctx.scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);
        if (!fallbackHemi) {
          fallbackHemi = new THREE.HemisphereLight(preset.hemiSky, preset.hemiGround, preset.hemiIntensity);
          root.add(fallbackHemi);
        } else {
          fallbackHemi.color.setHex(preset.hemiSky);
          fallbackHemi.groundColor.setHex(preset.hemiGround);
          fallbackHemi.intensity = preset.hemiIntensity;
        }
        if (!fallbackSun) {
          fallbackSun = new THREE.DirectionalLight(preset.sunColor, preset.sunIntensity);
          fallbackSun.castShadow = true;
          root.add(fallbackSun);
        } else {
          fallbackSun.color.setHex(preset.sunColor);
          fallbackSun.intensity = preset.sunIntensity;
        }
        fallbackSun.position.set(sunPosition[0], sunPosition[1], sunPosition[2]);
      }
    };

    // Visible solar / lunar disc moving along the true sky arc (reflected in the planar mirror)
    const celestialMat = new THREE.MeshBasicMaterial({
      color: TIME_PRESETS.afternoon.celestialColor,
      fog: false
    });
    const celestialBody = new THREE.Mesh(new THREE.SphereGeometry(3.4, 16, 12), celestialMat);
    celestialBody.name = 'celestial_arc_body';
    root.add(celestialBody);

    // Planar Reflector (browser WebGL) + Fresnel brine overlay shader + headless fallback
    const canUseWebGLReflector =
      typeof document !== 'undefined' && typeof WebGLRenderingContext !== 'undefined';

    let planarReflector: Reflector | null = null;
    if (canUseWebGLReflector) {
      try {
        const reflGeo = new THREE.CircleGeometry(30, 48);
        planarReflector = new Reflector(reflGeo, {
          color: TIME_PRESETS.afternoon.reflectorTint,
          textureWidth: 512,
          textureHeight: 512,
          clipBias: 0.003,
          multisample: 0
        });
        planarReflector.name = 'salt_lake_planar_reflector';
        planarReflector.rotation.x = -Math.PI / 2;
        planarReflector.position.y = -0.045;
        root.add(planarReflector);
      } catch {
        planarReflector = null;
      }
    }

    const fresnelUniforms = {
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color(TIME_PRESETS.afternoon.waterShallow) },
      uDeepColor: { value: new THREE.Color(TIME_PRESETS.afternoon.waterDeep) },
      uHorizonColor: { value: new THREE.Color(TIME_PRESETS.afternoon.skyHorizon) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() },
      uSunColor: { value: new THREE.Color(TIME_PRESETS.afternoon.sunColor) },
      uFresnelPower: { value: 2.8 },
      uBaseAlpha: { value: TIME_PRESETS.afternoon.fresnelBaseAlpha },
      uRippleCenter: { value: new THREE.Vector2(0, 10) },
      uRippleTime: { value: 0 },
      uRippleStrength: { value: 0 }
    };

    const brineOverlayMat = new THREE.ShaderMaterial({
      vertexShader: BRINE_FRESNEL_VERTEX,
      fragmentShader: BRINE_FRESNEL_FRAGMENT,
      uniforms: fresnelUniforms,
      transparent: true,
      depthWrite: false
    });
    const brineOverlay = new THREE.Mesh(new THREE.CircleGeometry(30, 48), brineOverlayMat);
    brineOverlay.name = 'salt_lake_fresnel_overlay';
    brineOverlay.rotation.x = -Math.PI / 2;
    brineOverlay.position.y = WATER_SURFACE_Y;
    brineOverlay.renderOrder = 2;
    root.add(brineOverlay);

    // Fallback water sheet & mirrored silhouette when WebGL Reflector is unavailable (headless Node)
    const fallbackWaterMat = ctx.materials.water(TIME_PRESETS.afternoon.waterShallow, 0.72, { surface: 'water' });
    const fallbackWater = new THREE.Mesh(new THREE.CircleGeometry(30, 48), fallbackWaterMat);
    fallbackWater.rotation.x = -Math.PI / 2;
    fallbackWater.position.y = -0.05;
    fallbackWater.receiveShadow = true;
    fallbackWater.visible = !planarReflector;
    root.add(fallbackWater);

    // Shallow salt-crystal lakebed underneath
    const lakeBed = new THREE.Mesh(
      new THREE.CircleGeometry(30, 48),
      ctx.materials.matte(0xcfe8f7, { surface: 'stone', overlayStrength: 0.45 })
    );
    lakeBed.rotation.x = -Math.PI / 2;
    lakeBed.position.y = -0.65;
    root.add(lakeBed);

    // Starting stone dock (top surface at y = +0.08, above shallow brine)
    const dock = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.6, 0.35, 16),
      ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' })
    );
    dock.position.set(0, -0.095, 16.5);
    dock.receiveShadow = true;
    root.add(dock);

    // Central Bell Tower Island (top surface at y = +0.12, above shallow brine)
    const island = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 6.2, 0.45, 20),
      ctx.materials.toon(ctx.palette.linenWhite, { surface: 'stone' })
    );
    island.position.set(0, -0.105, -4.5);
    island.receiveShadow = true;
    root.add(island);

    const bellTower = ctx.assets.createBellTower();
    bellTower.group.position.set(0, 0.12, -4.5);
    root.add(bellTower.group);

    // Mirrored inverted silhouette fallback (active only when WebGL planar Reflector is unavailable)
    const bellReflection = ctx.assets.createBellTower();
    bellReflection.group.position.set(0, -0.15, -4.5);
    bellReflection.group.scale.y = -0.82;
    bellReflection.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.userData?.isContactShadow) {
          obj.visible = false;
          return;
        }
        obj.material = ctx.materials.toon(0xdbe9ff, { transparent: true, opacity: 0.34 });
      }
    });
    bellReflection.group.visible = !planarReflector;
    root.add(bellReflection.group);

    // Raised salt-crust stepping stones connecting dock -> island (top at y = +0.05)
    const steppingStones: THREE.Mesh[] = [];
    const saltCrustRimMat = ctx.materials.toon(0xf5f9fc);
    for (const coord of STEPPING_STONE_COORDS) {
      const stone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.96, 1.12, 0.24, 10),
        ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' })
      );
      stone.position.set(coord.x, -0.07, coord.z);
      stone.receiveShadow = true;
      root.add(stone);
      steppingStones.push(stone);

      // Crystalline salt-crust collar right at the waterline
      const crustRing = new THREE.Mesh(
        new THREE.RingGeometry(0.96, 1.24, 12),
        saltCrustRimMat
      );
      crustRing.rotation.x = -Math.PI / 2;
      crustRing.position.set(coord.x, WATER_SURFACE_Y + 0.006, coord.z);
      root.add(crustRing);
    }

    // Vinyl Time Sundial on the east side of the dock
    const sundial = ctx.assets.createVinylSundial();
    sundial.group.position.set(2.4, 0.08, 15.0);
    root.add(sundial.group);

    // Starlight-only glowing floating sky lanterns (reflected in the planar mirror)
    const skyLanterns: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
    for (let i = 0; i < 20; i++) {
      const angle = (i / 20) * Math.PI * 2;
      const radius = 7.5 + (i % 4) * 3.5;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.52, 0.36),
        ctx.materials.glow(ctx.palette.lampWarm, 1.35)
      );
      const baseY = 1.6 + (i % 5) * 1.4;
      mesh.position.set(Math.cos(angle) * radius, baseY, -4.5 + Math.sin(angle) * radius);
      mesh.visible = false;
      root.add(mesh);
      skyLanterns.push({ mesh, baseY, phase: i * 0.7 });
    }

    // Photo vantage stone arch on a dry raised stone plinth (west side)
    const archPlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(2.35, 2.65, 0.32, 12),
      ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' })
    );
    archPlinth.position.set(-8.5, -0.10, 4.5);
    archPlinth.receiveShadow = true;
    root.add(archPlinth);

    const archGroup = new THREE.Group();
    archGroup.position.set(-8.5, 0.06, 4.5);
    archGroup.rotation.y = 0.65;
    for (const px of [-1.2, 1.2]) {
      const col = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 3.2, 0.28),
        ctx.materials.toon(ctx.palette.wallCream, { surface: 'stone' })
      );
      col.position.set(px, 1.6, 0);
      col.castShadow = true;
      archGroup.add(col);
    }
    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.28, 0.34),
      ctx.materials.toon(ctx.palette.hydrangeaBlue, { surface: 'stone' })
    );
    lintel.position.set(0, 3.2, 0);
    lintel.castShadow = true;
    archGroup.add(lintel);
    root.add(archGroup);

    // Expanding shallow-brine wading ripple ring pool
    interface WadingRipple {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      age: number;
      maxAge: number;
      active: boolean;
    }
    const wadingRipples: WadingRipple[] = [];
    for (let i = 0; i < 4; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const rMesh = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.28, 24), rMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.set(0, WATER_SURFACE_Y + 0.012, 0);
      rMesh.visible = false;
      rMesh.renderOrder = 3;
      root.add(rMesh);
      wadingRipples.push({ mesh: rMesh, mat: rMat, age: 0, maxAge: 1.35, active: false });
    }
    let nextRippleIdx = 0;
    let rippleSpawnCooldown = 0;
    let wadingTipShown = false;
    let isPlayerWading = false;
    const prevPlayerXZ = new THREE.Vector2(0, 17.5);
    let hasPrevPlayerXZ = false;

    let timeSlot: TimeSlot = 'afternoon';
    let visitedStarlight = false;
    let bellRung = false;
    let reflectionCaptured = false;
    let bellSwing = 0;

    const companion = ctx.createCompanion([-2.2, 0.08, 15.2]);

    const syncObjectives = () => {
      ctx.hud.setObjectives([
        { id: 'obj_time', label: '拨动黑胶日晷，切到「星夜极光」', done: visitedStarlight },
        { id: 'obj_bell', label: '踏过镜面石阶，敲响湖心钟楼', done: bellRung },
        { id: 'obj_photo', label: '星夜下将镜头对准钟楼与水面倒影并拍照（[P] → [F] 或快门）', done: reflectionCaptured }
      ]);
    };

    const applyTimeSlot = (slot: TimeSlot, silent = false) => {
      timeSlot = slot;
      const preset = TIME_PRESETS[slot];

      applyAtmosphereForPreset(preset);

      // Update visible solar/lunar disc along the sun-arc vector
      const arcDir = currentSunPos.clone().normalize();
      celestialBody.position.copy(arcDir).multiplyScalar(115);
      celestialMat.color.setHex(preset.celestialColor);

      // Update Fresnel brine shader & planar Reflector tint
      fresnelUniforms.uShallowColor.value.setHex(preset.waterShallow);
      fresnelUniforms.uDeepColor.value.setHex(preset.waterDeep);
      fresnelUniforms.uHorizonColor.value.setHex(preset.skyHorizon);
      fresnelUniforms.uSunDir.value.copy(arcDir);
      fresnelUniforms.uSunColor.value.setHex(preset.sunColor);
      fresnelUniforms.uBaseAlpha.value = preset.fresnelBaseAlpha;
      fallbackWaterMat.color.setHex(preset.waterShallow);

      if (planarReflector) {
        const reflMat = planarReflector.material as THREE.ShaderMaterial;
        const colorUniform = reflMat.uniforms?.color?.value as THREE.Color | undefined;
        if (colorUniform) {
          colorUniform.setHex(preset.reflectorTint);
        }
      }

      // Align vinyl sundial orientation to the active azimuth bearing
      sundial.group.rotation.y = THREE.MathUtils.degToRad(preset.azimuthDeg * 0.45);

      for (const stone of steppingStones) {
        const mat = stone.material as THREE.MeshToonMaterial;
        mat.emissive.setHex(slot === 'starlight' ? ctx.palette.lampWarm : 0x000000);
        mat.emissiveIntensity = slot === 'starlight' ? 0.35 : 0;
      }

      ctx.hud.setStatusBadge(`盐湖时段 · ${preset.label}`);
      if (slot === 'starlight') {
        visitedStarlight = true;
        if (!silent) {
          companion.say('星夜下的镜面湖水把整座钟楼都映出来了！快去敲响钟楼，再对准倒影拍张纪念照吧！', 4.8);
        }
      } else if (!silent) {
        companion.say(`切换到了「${preset.label}」，太阳高度和湖面反光都跟着变了呢。`, 3.5);
      }

      if (!silent) {
        ctx.audio.playInteract();
        ctx.hud.showToast(`时段已切换：${preset.label}（太阳仰角 ${preset.elevationDeg}°）`);
      }
      syncObjectives();
    };

    const cycleTimeSlot = () => {
      const idx = TIME_ORDER.indexOf(timeSlot);
      const next = TIME_ORDER[(idx + 1) % TIME_ORDER.length];
      applyTimeSlot(next);
    };

    const ringBell = () => {
      bellRung = true;
      bellSwing = 0.65;
      ctx.audio.playChime(0);
      ctx.audio.playChime(4);
      ctx.hud.showToast('湖心古钟悠悠回荡在盐湖上空');
      companion.say('钟声在水面上荡开了！如果现在是星夜，把镜头对准钟楼和倒影拍张照片一定绝美！', 4.8);
      syncObjectives();
    };

    const bellTowerFocus = new THREE.Vector3(0, 2.2, -4.5);
    const bellReflectionFocus = new THREE.Vector3(0, -2.0, -4.5);
    const mirrorAxisFocus = new THREE.Vector3(0, 0.2, -4.5);
    const tmpCamDir = new THREE.Vector3();
    const tmpToTower = new THREE.Vector3();
    const tmpToReflection = new THREE.Vector3();
    const tmpToAxis = new THREE.Vector3();

    const checkReflectionPhoto = (explicitCameraDir?: THREE.Vector3) => {
      if (timeSlot !== 'starlight') {
        ctx.hud.showToast('提示：先切到「星夜极光」再拍倒影才会触发极光共鸣！', 3800);
        return false;
      }

      // Always read camera forward direction (never default aligned = true)
      if (explicitCameraDir) {
        tmpCamDir.copy(explicitCameraDir).normalize();
      } else {
        ctx.camera.getWorldDirection(tmpCamDir).normalize();
      }

      const camPos = ctx.camera.position;
      const distXZ = Math.hypot(camPos.x - mirrorAxisFocus.x, camPos.z - mirrorAxisFocus.z);
      if (distXZ < 3.5) {
        ctx.hud.showToast('离钟楼太近啦，退后到石阶或西侧石拱处才能同时框进钟楼与倒影！', 3400);
        return false;
      }

      tmpToTower.subVectors(bellTowerFocus, camPos).normalize();
      tmpToReflection.subVectors(bellReflectionFocus, camPos).normalize();
      tmpToAxis.subVectors(mirrorAxisFocus, camPos).normalize();

      const alignAxis = tmpCamDir.dot(tmpToAxis);
      const alignTower = tmpCamDir.dot(tmpToTower);
      const alignReflection = tmpCamDir.dot(tmpToReflection);

      const aligned = alignAxis > 0.72 && alignTower > 0.55 && alignReflection > 0.55;
      if (!aligned) {
        ctx.hud.showToast('镜头再往湖心钟楼与水面倒影方向对准一点哦！', 3000);
        return false;
      }

      if (!reflectionCaptured) {
        reflectionCaptured = true;
        for (const l of skyLanterns) {
          l.mesh.visible = true;
        }
        ctx.audio.playAwakenChord();
        companion.setState('celebrate');
        companion.say('拍到了！满湖天灯全升起来了，连水里的倒影都在发光！', 5.5);
        ctx.hud.showToast('倒影构图成功！星夜盐湖已完全唤醒', 4800);
        syncObjectives();
      }
      return true;
    };

    ctx.registerInteractable({
      id: 'vinyl_sundial',
      label: '拨动黑胶日晷（切换午后/黄昏/星空）',
      object: sundial.group,
      radius: 4.5,
      onInteract: cycleTimeSlot
    });

    ctx.registerInteractable({
      id: 'lake_bell_tower',
      label: '敲响湖心钟楼',
      object: bellTower.group,
      radius: 5.5,
      onInteract: ringBell
    });

    ctx.registerInteractable({
      id: 'photo_vantage_arch',
      label: '在石拱取景框拍下钟楼倒影',
      object: archGroup,
      radius: 4.8,
      onInteract: () => {
        ctx.audio.playShutter();
        checkReflectionPhoto();
      }
    });

    const unsubPhoto = ctx.onPhotoTaken(({ cameraDir }) => {
      checkReflectionPhoto(cameraDir);
    });

    ctx.hud.setCustomActions([
      {
        id: 'cycle_time',
        label: '切换时段 (T)',
        hotkey: 'KeyT',
        onClick: cycleTimeSlot
      },
      {
        id: 'snap_reflection',
        label: '拍下盐湖倒影',
        onClick: () => {
          ctx.audio.playShutter();
          checkReflectionPhoto();
        }
      }
    ]);

    ctx.hud.setHint(
      'WASD 踏石阶或浅滩涉水 · 拖拽/IJKL 转视角对准倒影 · [E] 黑胶日晷/钟楼/石拱取景 · [P] 拍照模式 → [F] 快门'
    );
    ctx.audio.startAmbience('waves');
    applyTimeSlot('afternoon', true);
    companion.setState('follow');
    companion.say('这里的盐湖像镜子一样！先去右边拨动那台黑胶日晷，看看太阳弧线和湖面倒影的变化吧！', 5.0);

    return {
      update(dt, state) {
        fresnelUniforms.uTime.value = state.elapsed;
        sundial.disc.rotation.y += dt * 0.9;

        if (bellSwing > 0.001) {
          bellTower.bell.rotation.z = Math.sin(state.elapsed * 9) * bellSwing;
          bellSwing = Math.max(0, bellSwing - dt * 0.28);
        }

        for (const l of skyLanterns) {
          if (!l.mesh.visible) continue;
          l.mesh.position.y = l.baseY + Math.sin(state.elapsed * 0.9 + l.phase) * 0.6 + ((state.elapsed * 0.12) % 3.5);
          l.mesh.rotation.y += dt * 0.45;
        }

        // Shallow-brine wading detection, viscous slowdown, and ripple feedback
        const px = state.playerPosition.x;
        const pz = state.playerPosition.z;
        isPlayerWading = isInShallowBrine(px, pz) && state.isGrounded !== false;

        if (hasPrevPlayerXZ) {
          const dx = px - prevPlayerXZ.x;
          const dz = pz - prevPlayerXZ.y;
          const frameDisp = Math.hypot(dx, dz);

          if (isPlayerWading && state.playerSpeed > 0.25 && frameDisp > 0.002 && frameDisp < 0.8) {
            // Viscous brine resistance (~38% slowdown via dynamic walkable support delta)
            const dragX = THREE.MathUtils.clamp(-dx * 0.38, -0.14, 0.14);
            const dragZ = THREE.MathUtils.clamp(-dz * 0.38, -0.14, 0.14);
            brineDragAnchor.position.x = THREE.MathUtils.clamp(brineDragAnchor.position.x + dragX, -12, 12);
            brineDragAnchor.position.z = THREE.MathUtils.clamp(brineDragAnchor.position.z + dragZ, -12, 12);

            fresnelUniforms.uRippleCenter.value.set(px, pz);
            fresnelUniforms.uRippleTime.value = state.elapsed;
            fresnelUniforms.uRippleStrength.value = THREE.MathUtils.lerp(
              fresnelUniforms.uRippleStrength.value,
              1.0,
              Math.min(1, dt * 8)
            );

            rippleSpawnCooldown -= dt;
            if (rippleSpawnCooldown <= 0) {
              rippleSpawnCooldown = 0.36;
              const rip = wadingRipples[nextRippleIdx];
              nextRippleIdx = (nextRippleIdx + 1) % wadingRipples.length;
              rip.active = true;
              rip.age = 0;
              rip.mesh.visible = true;
              rip.mesh.position.set(px, WATER_SURFACE_Y + 0.012, pz);
              rip.mesh.scale.setScalar(1.0);
              rip.mat.opacity = 0.55;
            }

            if (!wadingTipShown) {
              wadingTipShown = true;
              ctx.hud.showToast('踏入浅滩卤水，步履变缓并荡起涟漪（沿盐壳石阶行走更快）', 3200);
            }
          } else {
            fresnelUniforms.uRippleStrength.value = THREE.MathUtils.lerp(
              fresnelUniforms.uRippleStrength.value,
              0.0,
              Math.min(1, dt * 3.2)
            );
          }
        }
        prevPlayerXZ.set(px, pz);
        hasPrevPlayerXZ = true;

        // Animate expanding wading ripple rings
        for (const rip of wadingRipples) {
          if (!rip.active) continue;
          rip.age += dt;
          if (rip.age >= rip.maxAge) {
            rip.active = false;
            rip.mesh.visible = false;
            rip.mat.opacity = 0;
          } else {
            const prog = rip.age / rip.maxAge;
            rip.mesh.scale.setScalar(1.0 + prog * 4.8);
            rip.mat.opacity = (1 - prog) * 0.52;
          }
        }
      },

      getStateSnapshot() {
        const preset = TIME_PRESETS[timeSlot];
        return {
          timeSlot,
          visitedStarlight,
          bellRung,
          reflectionCaptured,
          planarReflectionActive: Boolean(planarReflector),
          isPlayerWading,
          sunArc: {
            elevationDeg: preset.elevationDeg,
            azimuthDeg: preset.azimuthDeg,
            position: [
              Number(currentSunPos.x.toFixed(2)),
              Number(currentSunPos.y.toFixed(2)),
              Number(currentSunPos.z.toFixed(2))
            ]
          }
        };
      },

      runHeadlessSelfTest() {
        const steps: string[] = [];
        const savedCamPos = ctx.camera.position.clone();
        const savedCamQuat = ctx.camera.quaternion.clone();

        const afternoonSun = currentSunPos.clone();
        applyTimeSlot('sunset', true);
        const sunsetSun = currentSunPos.clone();
        const sunsetMoved = afternoonSun.distanceTo(sunsetSun) > 10;
        steps.push(`Switched to sunset (sun arc moved: ${sunsetMoved})`);

        applyTimeSlot('starlight', true);
        const starlightSun = currentSunPos.clone();
        const starlightMoved = sunsetSun.distanceTo(starlightSun) > 10;
        steps.push(`Switched to starlight (sun arc moved: ${starlightMoved})`);

        ringBell();
        steps.push('Rung lake bell');

        // Verify terrain height differentiation between raised stepping stones/dock and shallow brine
        const dockH = saltLakeHeight(0, 16.5);
        const stoneH = saltLakeHeight(STEPPING_STONE_COORDS[0].x, STEPPING_STONE_COORDS[0].z);
        const brineH = saltLakeHeight(8, 8);
        const terrainDifferentiated = dockH > WATER_SURFACE_Y && stoneH > WATER_SURFACE_Y && brineH < WATER_SURFACE_Y;
        steps.push(`Verified raised stones (${stoneH}m) vs shallow brine (${brineH}m): ${terrainDifferentiated}`);

        // Explicit camera-alignment verification from west photo arch vantage
        ctx.camera.position.set(-8.5, 1.71, 4.5);
        ctx.camera.lookAt(-18, 1.71, 14);
        ctx.camera.updateMatrixWorld(true);
        const misalignedNoArg = checkReflectionPhoto();
        const misalignedExplicit = checkReflectionPhoto(new THREE.Vector3(-1, 0, 1).normalize());
        steps.push(`Rejected misaligned camera framing: ${!misalignedNoArg && !misalignedExplicit}`);

        ctx.camera.lookAt(0, 0.2, -4.5);
        ctx.camera.updateMatrixWorld(true);
        const alignedOk = checkReflectionPhoto();
        steps.push(`Captured aligned reflection photo: ${alignedOk}`);

        // Restore camera state
        ctx.camera.position.copy(savedCamPos);
        ctx.camera.quaternion.copy(savedCamQuat);
        ctx.camera.updateMatrixWorld(true);

        const passed =
          visitedStarlight &&
          bellRung &&
          sunsetMoved &&
          starlightMoved &&
          terrainDifferentiated &&
          !misalignedNoArg &&
          !misalignedExplicit &&
          alignedOk &&
          reflectionCaptured;

        return {
          passed,
          steps,
          details: {
            timeSlot,
            visitedStarlight,
            bellRung,
            reflectionCaptured,
            sunsetMoved,
            starlightMoved,
            terrainDifferentiated,
            misalignedRejected: !misalignedNoArg && !misalignedExplicit
          }
        };
      },

      dispose() {
        unsubPhoto();
        if (planarReflector) {
          planarReflector.dispose();
          planarReflector = null;
        }
        atmosphereHandle?.dispose();
        atmosphereHandle = null;
      }
    };
  }
};

export default d02MirrorSaltLake;
