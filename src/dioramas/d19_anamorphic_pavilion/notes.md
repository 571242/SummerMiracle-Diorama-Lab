# D19 错视回廊亭（Anamorphic Pavilion）— 设计实验笔记

## 1. 核心命题与零引擎改动约束
- **设计问题**：此前画廊中已有的 9 座箱庭尚未将「视觉透视对齐造桥」作为核心空间动词；若在 `src/engine/runtime.ts` 中直接新增正交相机或强制投影切换，会带来全局渲染与操作风险。
- **本箱庭解法**：完全基于现有 `THREE.PerspectiveCamera` 与 `CollisionWorld`（零改动 `src/engine/`），在海岸阶梯中庭中布设 **3 座固定黄铜视窗观景站** 与 **3 座落地石砌旋转转盘**。玩家透过视窗环推演目标建筑剪影，按 `45°` 步进旋转悬浮石拱、分裂石阶与嵌套双环过梁，一旦转盘角度与固定视窗视线在容差内对齐，碎片即刻扣合并点亮镶金接缝，同时调用 `collision.setWalkableEnabled(id, true)` 解锁实体可行走通道。

## 2. 起承转合（Kishotenketsu）四幕空间节奏
1. **起（Ki · 下池单拱桥，Y = 0.0m）**：
   - 步入南侧石灰岩连拱中庭，透过 1 号黄铜视窗环直望下池中央 1 号转盘，旋转单组错视石拱残片至 `0°` 视线对齐，锁合 `causeway_1` 跨越海池裂隙。
2. **承（Sho · 东台分裂石阶，Y = 3.0m -> 6.0m）**：
   - 经 4m 宽东侧阶梯登上二层观景台，透过 2 号黄铜视窗环朝西观察 2 号转盘上分离的悬浮石阶雕塑；对齐后 `causeway_2`（`kind: 'stairs'`, `rampAxis: '-x'`）化为连续升阶通道，直通三层西廊。
3. **转（Ten · 双环嵌套天桥，Y = 6.0m）**：
   - 抵达三层北侧观景挑台，3 号转盘升级为**内外双环嵌套雕塑**——左台控制外环南过梁、右台控制内环北过梁，两环须同时与 3 号双圈黄铜视窗对齐，方能将两段悬空过梁合二为一，解锁 `causeway_3` 天桥。
4. **合（Ketsu · 海滨穹顶日晷钟，Y = 6.0m）**：
   - 踏过天桥步入海滨观景亭穹顶，敲响中央日晷铜钟 `belvedere_solar_bell`，触发醒世和弦与全庭三道金色透视光线贯通演出，AI 同伴欢呼庆贺，拍照模式（`[P]`）亦可触发海亭共鸣。

## 3. Moncage 推演防猜机制与双视角交互
- **清晰视觉引导**：每座固定观景站均配备 `custom_brass_sight_ring`（大口径可穿行黄铜取景环 + 准星刻度）与 `custom_viewing_station_pedestal`（铭刻目标剪影板 + 角度接近度暖金光环），随转盘逼近目标角度时指示环逐级增亮，让玩家依靠几何推演而非盲目试错。
- **第一人称与鸟瞰双模式流畅操作**：既可走近石座按 `[E]` 转动转盘，也可通过 HUD 底部 `setCustomActions` 按钮（快捷键 `1`–`4`）在第一人称或鸟瞰（`[V]`）视角下随时微调角度，锁定后无需维持特定视角即可自由漫步通行。

## 4. Godot 4.8 资产对齐与定制资产清单
- **复用 72 件标准套件**：`stepped_plaza_tile`、`stair_2m_1m`、`med_arcade_arch_4m`、`terracotta_roof_4m`、`railing_2m_iron`、`bench_cozy`、`lamp_post`、`shrub_round`、`wildflower_cluster`、`conservatory_dome_hero`，全程严守 `2.0m` 主网格与 `>= 2.0m` 通道净宽，所有转盘基座与连拱柱脚均落地至海池底面（`Y = -1.8m`）或对应层台面。
- **新增 5 项 `custom_*` 资产**（已同步登记于 `blueprint.json -> requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md`）：
  1. `custom_brass_sight_ring`
  2. `custom_perspective_turntable`
  3. `custom_anamorphic_arch_fragment`
  4. `custom_viewing_station_pedestal`
  5. `custom_belvedere_sundial_bell`
