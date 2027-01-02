# D32 · 磁极浮桥港与雾灯塔协同（Magnetic Marina & Fog-Beam Co-op）

## 设计假设与目标
在既有 24 座箱庭中尚无「磁极排斥/吸引浮桥」与「同伴扫射菲涅尔雾灯光束」的非对称海港双人玩法，同时四套海滨扩充资产套件的综合利用率仅 10/48（20.8%）。`d32_magnetic_marina_beacon` 以完全自包含的箱庭目录（零修改 `src/engine/` 核心代码）验证以下核心假设：
1. 在局域 2D 磁偶极子弹簧阻尼求解器上叠加 `src/engine/hydrology.ts` 的 `createBuoyantBodyState()`/`stepBuoyantBody()` 浮力摇曳，并绑定 `CollisionWorld.addWalkable(..., { attachable: true })` 与 `updateMovingPlatforms()`/`sampleSupportHeight()`，可以让玩家安全站立在磁力移动的浮桥与玻璃底小艇甲板上平滑随行，不穿帮、不瞬移。
2. 主角 `[Q]` 切换并释放 **N（北极·珊瑚红）/ S（南极·海青蓝）** 磁力脉冲（或在南码头吊臂控制台操控 `marina_harbor_davit_crane` 磁力吊臂），搭配 AI 同伴 `[F]` 扫射 `lh_fresnel_beacon_turret` 驱散浓雾、敲响 `lh_brass_fog_bell_mount` 发射声呐波揭示被海蚀岩柱遮挡的锚点、以及升起 `lh_maritime_signal_flag_rack` 引导 `vista_coastal_ferry_vessel` 靠泊，形成清晰的 3 拍非对称海港协作闭环。

## 3 拍海港非对称解谜闭环
1. **Beat 1 · 菲涅尔雾灯扫射与南段磁力浮桥对接**：
   - 初始状态下厚重海雾笼罩航道，三艘浮桥的磁极锁扣被海雾阻尼封锁。
   - 玩家瞄准灯塔观景台并按 `[F]`，AI 同伴沿 `CompanionWaypointRouter` 登上灯塔扫射 `lh_fresnel_beacon_turret`。光锥经 `evaluateMultiCone` + `createMeshOcclusionChecker`（对海蚀岩柱做真实射线遮挡判定）驱散光束内浓雾、点亮未遮挡的 `marina_beacon_buoy_lantern` 航标，并解锁浮桥磁极耦合。
   - 玩家按 `[Q]` 切换 `N`/`S` 极性发射磁力脉冲（或站在西侧 `marina_harbor_davit_crane` 控制台操控磁力吊臂），利用异极相吸、同极相斥将 `marina_pontoon_straight_6m` 拉入南航道泊位卡扣。
2. **Beat 2 · 黄铜雾钟声呐探测与 T 型浮桥/玻璃底小艇拼装**：
   - 西侧航标与中北段潜藏磁锚被海蚀岩柱遮挡在浓雾后方。
   - 玩家瞄准 `lh_brass_fog_bell_mount` 按 `[F]`，同伴敲响黄铜雾钟，通过 `SonarWaveEmitter` 发射穿透海雾的金色声呐环，高亮被岩柱遮挡的航标与磁力泊位，并回应远方 `vista_coastal_ferry_vessel` 与 `vista_fishing_trawler_boat` 剪影。
   - 玩家踏上已就位的南段浮桥（由 `CollisionWorld.sampleSupportHeight()` 平滑承载），继续以 `[Q]` 磁极脉冲将 `marina_pontoon_tee_6m` 与 `marina_glass_bottom_skiff` 吸附锁定成贯通全港的可行走浮桥；若浮桥因同极排斥漂偏，随时可反向切极或使用吊臂复位卡扣一键归位。
3. **Beat 3 · 航海信号旗放行与沿海渡轮入港**：
   - 玩家经磁力浮桥跨至北岸灯塔码头，按 `[F]` 指挥同伴升起 `lh_maritime_signal_flag_rack`（或交互 `[E]` 确认放行），灯塔光束进入庆典巡航，全港航标同步明灭，`vista_coastal_ferry_vessel` 缓缓驶入码头泊位完成通关。

## 四大海滨套件资产复用统计
本箱庭 `blueprint.json` 全部 39 处摆件 100% 采用 `public/assets/godot-expansion-footprint.json` 实测 `semanticId`（零 `custom_*`、零未知 ID），单场景激活 **28 件此前未使用的海滨资产**，将四套海滨套件综合利用率从 10/48（20.8%）提升至 **38/48（79.2%）**：
- `kit_g2_marina_floating_pier`：12/12（100%）— 含 `marina_harbor_davit_crane`、`marina_pontoon_tee_6m`、`marina_glass_bottom_skiff`、`marina_boat_slipway_ramp`、`marina_tide_gauge_post`、`marina_rope_cleat_pilings`、`marina_bell_arch_entrance`、`marina_cafe_terrace_railing`、`marina_pedal_swan_boat` 等。
- `kit_g2_seaside_lighthouse_interior`：12/12（100%）— 含 `lh_brass_fog_bell_mount`、`lh_coastal_entry_door_arch`、`lh_curved_stone_wall_window`、`lh_keeper_curved_desk`、`lh_maritime_signal_flag_rack`、`lh_nautical_chart_cabinet`、`lh_oil_lamp_storage_shelf`、`lh_radio_weather_console`、`lh_ship_wheel_wall_plaque` 等。
- `kit_vista_islands_vessels`：8/12（66.7%）— 含 `vista_coastal_ferry_vessel`、`vista_fishing_trawler_boat`、`vista_cargo_freighter_distant`、`vista_island_archipelago_chain`、`vista_island_twin_peaks`、`vista_cloud_bank_horizon_strip` 等。
- `kit_arch_seaside_villages`：6/12（50.0%）— 含 `arch_harbor_boathouse_shed`、`arch_whitewashed_archway_gate`、`arch_seaside_bakery_corner`、`arch_tiled_roof_gazebo_round` 等。

## Godot 4.8 无损迁移说明
- 严格遵循 `2.0 m` 主网格、`0.5 m` 次级对齐与底面中心枢轴；南码头 `Y = 0.0 m`、北灯塔码头 `Y = 0.0 m`、灯塔观景台 `Y = 4.0 m`、航道水面 `Y = -0.35 m`。
- 浮桥与远景船只显式标记 `"floating": true`，所有陆上结构稳稳贴合 `terrainHeight(x, z)`，零意外悬空。
