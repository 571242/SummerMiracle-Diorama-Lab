# D17 铰链剖面工坊联排屋（Cutaway Atelier）— 设计实验笔记

## 1. 设计动机与物理剖面机制（零引擎侵入）
- **核心痛点**：在不开启 Three.js `localClippingEnabled`、不改动 `src/engine/` 任何一行共享代码的前提下，如何在箱庭内实现“打开建筑外墙、窥见多层隐藏结构与机械管井”的剖面建筑模型（Architectural Dollhouse）体验？
- **物理铰链与抽屉解法**：借鉴实景微缩建筑模型与《前进！奇诺比奥队长》的箱庭机关，将南侧街面外墙设计为**双扇锻铁合页铰链墙板**（拉动黄铜门栓后平滑外开 `115°`），将二层中央楼板设计为**橡木滑轨抽拉楼板抽屉**（摇动曲柄后沿 `+Z` 平滑滑出 `4.0m`），全程由 `update(dt, state)` 中的角度/线性插值驱动，零裁剪平面依赖。

## 2. 三层工坊空间尺度、结构细节与净空校验
- **建筑体量与层高**：主体联排工坊占地 `12m × 8m`（`X ∈ [-6, +6]`，`Z ∈ [-4, +4]`），标准层高 **`3.0m`**（底层制图室 `Y = 0.0m`、二层机械与抽屉层 `Y = 3.0m`、三层阁楼与共鸣钟 `Y = 6.0m`、屋顶观景露台 `Y = 9.0m`），外围衔接 `48m` 尺度石板街区与园艺围墙。
- **结构与光影对比**：裸露的深橡木楼板托梁（Timber Joists）、四角与中轴砖石承重柱（Masonry Load Columns）在冷调北向天光（Cool Northern Daylight）与各层暖琥珀工坊灯池（Warm Studio Lantern Pools）的冷暖反差下层次分明。
- **安全净空保证（`>= 2.0m`）**：
  - 玩家出生点位于 `[0, 0, 12.5]`；两扇铰链外墙最远外摆半径达 `Z = +8.0m`（距出生点 `4.5m >= 2.0m`）；二层抽屉完全滑出后前沿位于 `Z = +6.0m`（距出生点 `6.5m >= 2.0m`）。
  - 东侧与西侧室内楼梯分别位于 `X = +5.0m` 与 `X = -5.0m`，完全避开中央 `X ∈ [-3.0, +3.0]` 的楼板抽屉行程带与南侧铰链墙板摆动扇区，全通道保持 `>= 2.0m` 净宽，杜绝卡墙或穿模。

## 3. 动态 `CollisionWorld` 碰撞体绑定
- **铰链外墙动态阻挡（`BlockingVolume`）**：左右两扇铰链墙板分别通过 `object` + `localOffset` 绑定至 `CollisionWorld`。闭合状态下阻挡玩家穿过南街面墙体；外开 `115°` 后阻挡体随墙板同步旋出，畅通进入底层制图室与观察室内托梁。
- **抽拉楼板动态可行走甲板（`WalkableVolume`）**：二层滑动抽屉通过 `object` + `localOffset`（`kind: 'platform'`, `attachable: true`）绑定至 `CollisionWorld`，随抽屉滑出 `4.0m` 实时更新可行走平台范围，玩家可稳步踏上延伸阳台俯瞰街区并操作货梯。
- **三层叠加楼板与楼梯**：各层楼板及东/西三段室内楼梯均注册标准 `WalkableVolume`（楼梯采用 `kind: 'stairs'`），支持无歧义逐层攀登至屋顶露台。

## 4. 起承转合（Kishotenketsu）四段式玩法闭环
1. **起（Ki）**：步入底层制图室，透过玻璃砖石竖槽发现被困住的黄铜配重球（`inspect_masonry_chase`）。
2. **承（Sho）**：拉动街面黄铜门栓（`facade_brass_latch`），双扇外墙沿锻铁合页外开 `115°`，露出承重木梁、暗藏竖槽与二层分流挡板，随后扳动二层分流开关（`floor2_diverter_latch`）。
3. **转（Ten）**：摇动二层橡木滑轨曲柄（`drawer_oak_crank`）将楼板抽屉滑出 `4.0m`，敞开二至三层货梯竖井空腔，再摇动手摇货梯（`dumbwaiter_hoist_crank`）使上下砖石轨道与黄铜溜槽精确对齐。
4. **合（Ketsu）**：拉下配重释放杆（`release_counterweight_lever`），黄铜配重球贯通三层滑落并撞响阁楼铜钟，屋顶观景露台折叠围栏与天窗花架随即展开，同伴欢呼并触发拍照共鸣。

## 5. Godot 4.8 资产映射与定制素材清单
- 复用标准 72 件套件：`stepped_plaza_tile`、`paver_2m`、`boardwalk_2m`、`stair_2m_1m`、`bell_pendulum`、`railing_2m_iron`、`lamp_post`、`bench_cozy`、`vintage_signpost`、`wildflower_cluster`、`shrub_round`。
- 新增 4 项定制资产均已同步登记至 `blueprint.json -> requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md`：`custom_hinged_facade_panel`、`custom_sliding_floor_drawer`、`custom_dumbwaiter_hoist`、`custom_masonry_chase_track`。
