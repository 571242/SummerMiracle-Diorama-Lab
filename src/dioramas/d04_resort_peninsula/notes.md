# D04 无人海滨度假半岛 — 设计实验笔记

## 核心实验假设
1. **双层半岛拓扑（`dual_tier_peninsula`）+ 双路径防卡死**：下层海岸木栈道（`y = 0 m`）与上层崖顶无边泳池露台（`y = 8 m`）通过东侧山坡缆车与西侧 `2.0 m` 净宽连续阶梯缓坡双连通，既强化纵向视野落差，又确保玩家在任何潮汐或电力状态下都不会被困住。
2. **潮汐状态机驱动空间可达性**：参考《Outer Wilds》的环境变量解谜思路，将涨/退潮直接转化为海平面与地形采样高度的变化——退潮时露出东侧礁石堤道，引导玩家步行抵达离岸供电中继并唤醒缆车。
3. **机械载具纵览 + 黄昏氛围剧变作为情绪峰值**：供电恢复后启动 `funicular_car` 沿斜轨爬升，通过可选缆车观景视角俯瞰整座半岛；抵达崖顶后在 `projector_booth` 点亮黄昏露天影院，天空、雾效、太阳角度、无边泳池倒影色与放映体积光束同步转场，形成从“明快午后海岸”到“暖橘黄昏影院”的完整情绪弧线。

## 灵感来源
- **Outer Wilds**：潮汐涨落直接改变地形可达性，而非单纯视觉换皮。
- **A Short Hike**：出生点 3 秒内直视上下双层地标（斜轨、崖顶银幕框、棕榈剪影），鼓励自然探索。
- **Firewatch**：午后晴空到暖橘黄昏的光照与雾效剧变演出。

## 迁移回本地 Godot 4.8 复用建议
- **100% 套件尺寸对齐**：本蓝图已完整验证 `kit_d04_resort_peninsula` 全部 11 件资产（`infinity_pool_deck_hero`、`cinema_screen_frame_hero`、`vinyl_cafe_pavilion`、`funicular_track_4m`、`funicular_station`、`palm_tree_stylized`、`pool_lounger_umbrella`、`projector_booth`、`funicular_car`、`d04_pool_water_surface`、`d04_cinema_projector_beam`），可直接按 `blueprint.json` 导出坐标导入 Godot 4.8 场景树。
- **推荐保留机制**：潮汐水位插值 + 礁石堤道碰撞体/高度层切换、缆车 `PathFollow3D` 沿斜轨匀速插值及观景镜头切换、午后→黄昏 `WorldEnvironment` + `DirectionalLight3D` 平滑插值预设。
- **建议补充本地资产**：已在 `docs/ASSET_PRODUCTION_WISHLIST.md` 登记 `custom_tide_gate_wheel`（海岸潮汐闸轮标桩）与 `custom_reef_causeway_slab`（潮间带礁石堤道踏板），建议在 Blender 中补做湿润礁石材质与黄铜舵轮动画。
