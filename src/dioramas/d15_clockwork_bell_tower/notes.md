# D15 巨型发条钟楼内部 — 设计实验笔记

## 空间布局与 30m × 25m 垂直同心螺旋结构
- **整体尺度**：`30m` 直径（半径 `15m`）× `25m` 总高的可进入式室内外复合机械钟楼。外筒采用半开放哥特拱廊与顶部采光天窗切口，既保证第一人称步入底层礼拜堂中庭时的纵深仰望震撼，也让上帝视角（`[V]`）与拍照模式（`[P]`）能够完整俯瞰三层巨型齿轮室与顶层钟摆。
- **2D `terrainHeightSampler(x, z)` 无歧义解算**：全塔采用**由外向内、逐层抬升的 4 级同心螺旋**，14 块步行平台、阶梯与齿轮廊桥在 `(x, z)` 平面上严格两两不相交，完全避免多层垂直重叠造成的高程歧义：
  - **底层礼拜堂中庭（`Y = 0.0m`）**：南侧入口拱门与广场、北侧 `stained_chapel_hero` 主体礼拜堂立面、四面落地 `stained_glass_window` 彩绘玻璃窗。
  - **1 层下层齿轮室（`Y = 3.0m`）**：由东侧 3 级 `stair_2m_1m` 登上东平台，操作 1 号发条摇柄 `crank_lower_gear` 旋转 `gear_chamber_1`（中心 `[8, 3, -3.5]`）。
  - **2 层中层擒纵齿轮室（`Y = 6.0m`）**：经北侧阶梯登上西北平台，操作 2 号发条摇柄 `crank_middle_gear` 旋转 `gear_chamber_2`（中心 `[-6, 6, -1]`）。
  - **3 层上层冠轮齿轮室（`Y = 9.0m`）**：经南内侧阶梯登上南内平台，操作 3 号发条摇柄 `crank_upper_gear` 旋转 `gear_chamber_3`（中心 `[4, 9, 0.5]`）。
  - **顶层中央钟室与发条尖塔（平台 `Y = 12.0m`，钟楼尖顶 `Y = 25.0m`）**：`6m × 6m` 宽敞中央平台，上方耸立 `13m` 高哥特黄铜尖塔拱架，核心悬挂 `bell_pendulum`。

## 90° 索引旋转状态与动态可行走性
- 3 座齿轮室均采用离散 4 档位索引（`stepIndex ∈ {0, 1, 2, 3}`，对应 `0° / 90° / 180° / 270°`），初始分别错位于 `270°`（1 步对齐）、`180°`（2 步对齐）、`90°`（3 步对齐）。
- 每次转动对应摇柄（或按 `[R]` 快捷试转下一座未对齐齿轮室），对应齿轮室与附带 `2.0m` 净宽廊桥在 `update(dt, state)` 中通过指数缓动平滑旋转 `90°`，并同步驱动曲柄动画与五声音阶音效。
- **确定性地形同步**：每当某层齿轮室锁定 `stepIndex === 0`（对齐状态），`setTerrainHeightSampler` 立即将该廊桥区域高程提升至对应层高（`3.0m / 6.0m / 9.0m`），同时点亮桥面金色符文导流带，玩家与 AI 同伴均可稳定通行；未对齐时廊桥区域回落至 `0.0m`。
- **顶层钟摆解锁与拍照共鸣**：3 座齿轮室全部对齐后，顶层 `belfry_bell_pendulum` 解锁。敲响大钟后触发阻尼简谐钟摆动画、暖金彩绘玻璃光照绽放、`AudioBridge` 醒世和弦与连续钟鸣，以及 AI 同伴欢呼；在拍照模式（`[P]`）下取景对齐后的钟摆与彩绘花窗会额外触发钟楼共鸣音与金尘微光。

## Godot 4.8 套件映射与 100% `kit_d03_salt_lake` 覆盖
- **补齐全部 3 件此前未使用的 `kit_d03_salt_lake` 资产**：
  1. `stained_chapel_hero`（`10.02 × 13.5 × 8.37 m`）：北侧底层礼拜堂主立面。
  2. `stained_glass_window`（`2.73 × 3.6 × 0.13 m`）：东、西、西北、东北 4 座彩绘玻璃窗位。
  3. `bell_pendulum`（`1.34 × 1.83 × 1.34 m`，`anim: script`）：中央钟室核心可交互钟摆。
- **通用模块 1:1 对齐 2.0m 网格**：`paver_2m`、`boardwalk_2m`、`stair_2m_1m`、`railing_2m_iron`、`arch_frame_2m`、`lamp_post`、`bench_cozy` 均保持 `>= 2.0m` 通道净宽与稳固落地支撑；3 座高空齿轮室在蓝图中均落在各自 `walkable` 垂直支撑柱（`custom_gear_drive_pillar`）顶面，零意外悬空。
- **待制作定制资产**：5 项 `custom_*` 资产（`custom_clockwork_gear_chamber`、`custom_gear_drive_pillar`、`custom_winding_crank_console`、`custom_belfry_spire_frame`、`custom_tower_clock_ring`）已完整同步登记于 `blueprint.json -> requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md`。
