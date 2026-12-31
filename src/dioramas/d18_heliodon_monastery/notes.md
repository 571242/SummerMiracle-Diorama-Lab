# D18 日晷镜庭修道院 — 设计实验笔记

## 1. 核心理念与光影谜题定位
- **补全光影光学玩法维度**：此前 9 座箱庭均未将方向性日光、时段切换与真实建筑遮挡转化为可交互的空间机关状态。本箱庭以地中海/海岸石砌修道院为舞台，结合《The Witness》的建筑光影对齐思路与汉堡微缩景观世界（Miniatur Wunderland）的黎明—正午—暮光时段演出，让光线本身成为解锁地形与水力机关的钥匙。
- **零引擎侵入隔离实现**：全部建筑、光学射线追踪、碰撞体积切换与时段回退逻辑均封装于 `src/dioramas/d18_heliodon_monastery/` 内部，复用 `src/engine/palette.ts` 的 `ATMOSPHERE_PRESETS`（`sunset` / `daytime` / `twilight`）与 `src/engine/collision.ts` 的 `WalkableVolume` / `BlockingVolume`。

## 2. 空间布局与三层 3.0m 阶梯尺度
- **第一层：荫凉下庭院（`Y = 0.0m`，`Z ∈ [-2, 16]`）**
  - 玩家出生在南侧入口拱门内（`[0, 0, 14]`），正对中央干涸水池、日晷石座（`[0, 0, 8]`）、西侧 1 号屋檐定日镜（`[-6, 0, 4]`）与远处双联水钟闸门。
  - 东侧荫凉拱龛内设日光接收铜盆（`[10, 0, 4]`）与初始内缩的隐藏浮雕石阶（`[6, 0, 1]`，宽 `2.4m`，由 `Y = 0.0m` 爬升至 `Y = 3.0m`）。
- **第二层：上层拱廊平台（`Y = 3.0m`，`Z ∈ [-10, -2]`）**
  - 东西两侧分置 2 号定日镜（`[-6, 3, -6]`）与 3 号定日镜（`[6, 3, -6]`），中央跨越蓄水渠与圣所热能铜盆（`[0, 3, -12]`）。
  - 北侧两道 `2.6m` 宽门洞由西、东双联水钟闸门（`[-4, 3, -10]`、`[4, 3, -10]`）封锁，闸门后方为通往三层的双列标准阶梯（`stair_2m_1m`）。
- **第三层：海崖圣所与星盘观景台（`Y = 6.0m`，`Z ∈ [-24, -16]`）**
  - 俯瞰海岸崖壁与海面，中央矗立圣所星盘坛（`celestial_altar_hero` + `celestial_ring_orb`），边缘设 `1.0m` 铁艺观景栏杆。

## 3. 离散时段预设与实时射线遮挡（Raycast Occlusion）
- **中庭日晷石座（`[E]` 或 `[T]`）** 在三档既有氛围预设间切换，并通过 `THREE.Raycaster` 对真实修道院石墙、扶壁塔与拱廊山墙进行太阳直照与反射光束遮挡检测：
  1. **黎明金光（`sunset` 预设）**：1 号定日镜穿过西南采光高窗受直射阳光；2 号镜被西侧扶壁塔遮蔽；3 号镜被中央拱廊山墙遮蔽。
  2. **正午烈日（`daytime` 预设）**：1 号镜与 2 号镜同时受直射阳光；3 号镜被东侧扶壁柱遮蔽，必须由 2 号镜向东（`+X`）跨越水池串联反射至 3 号镜。
  3. **暮光微澜（`twilight` 预设）**：1 号与 2 号镜落入凉紫阴影，3 号镜承接西北暮光。
- **真实碰撞截断**：当任意定日镜朝向石墙或扶壁柱时，反射光束会在射线命中点精确截断并显现石面光斑，绝不穿透实心石墙。

## 4. 起承转合（Kishotenketsu）四步节奏
1. **起（Ki）**：黎明低斜暖光洒入荫凉下庭院，1 号屋檐定日镜熠熠生辉，中央水渠干涸、水钟闸门紧闭。
2. **承（Sho）**：旋转 1 号定日镜（45° 步进）将光束射入东侧拱龛铜盆，隐藏浮雕石阶逐级滑出并启用 `CollisionWorld` 阶梯 `WalkableVolume`，玩家登至二层。
3. **转（Ten）**：切换日晷至正午预设，旋转 2 号定日镜跨水池接力至 3 号定日镜，再由 3 号镜斜射圣所热能铜盆，双水钟闸门缓缓升起并解除 `BlockingVolume`，清泉注满水渠与中庭水池。
4. **合（Ketsu）**：汇聚的日光唤醒三层圣所浑天星盘，海崖观景台全面开放，并支持拍照模式（`[P]`）定格星盘与光束共鸣。

## 5. Godot 4.8 套件复用与定制资产清单
- 复用标准套件：`paver_2m`、`stair_2m_1m`、`med_arcade_arch_4m`、`puzzle_pedestal`、`fountain_basin_hero`、`cliff_terrace_4m`、`aqueduct_channel_4m`、`celestial_altar_hero`、`celestial_ring_orb`、`railing_2m_iron`、`stone_lantern_ruin`、`bench_cozy`、`wildflower_cluster`、`shrub_round`。
- 新增 4 项定制资产已同步登记于 `blueprint.json -> requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md`：`custom_roof_heliostat_mirror`、`custom_water_clock_gate`、`custom_hidden_masonry_steps`、`custom_sunbeam_receptor_basin`。
