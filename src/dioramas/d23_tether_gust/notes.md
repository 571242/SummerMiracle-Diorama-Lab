# D23 · 牵引风筝与海崖气流（Tether & Gust Co-op）

## 1. 设计定位与标杆补全
本箱庭完整落地 `docs/DESIGN_INSPIRATIONS.md` 第 0.5 节的第四大《双人成行》非对称双人协作标杆原型——**牵引风筝 × 风帆借力（Tether & Gust）**：
- **主角主动动词（Player Verb）**：手持牵引钩索（`[Q]` / 左键），拉动海岸风筝绞盘、持续压住配重滑轮升起挡风闸板、或偏转海崖导流风帆，在裂谷间实时制造与串联上升气流。
- **AI 同伴互补能力（Companion Verb）**：接收 `[F]` 指派后撑开遮阳伞借主角制造的上升气流滑翔越过断崖，抵达高台后放下攀爬绳梯（`ClimbableVolume`）、放下木栈桥或解锁观光缆车（`attachToVehicle`）接应主角登顶。
- **无软锁容错**：若主角在滑翔中途过早松开配重牵引导致气流中断，共享控制器 `UpdraftGlideController` 会立即接管并引导同伴乘余风平滑撤回安全崖台，绝不坠落卡死。

## 2. 四幕起承转合流程
1. **起（风筝绞盘气流 + 绳梯捷径）**：在海滨车站（`Y = 0m`）瞄准西侧风筝绞盘锚座按 `[Q]` 拉动，激活第一段海崖上升气流柱；按 `[F]` 派同伴撑伞滑翔至二层西岬（`Y = 3m`），同伴放下攀爬绳梯供主角登台。
2. **承（滑轮配重跨谷 + 安全撤回机制）**：在二层西岬用 `[Q]` 拉住滑轮配重升起挡风闸板，维持跨谷热流；按 `[F]` 派同伴飞越裂谷前往二层东崖并放下 2.6m 宽木栈桥。若中途松手，同伴自动安全撤回西岬。
3. **转（双风帆热流接力 + 缆车解锁）**：分别用 `[Q]`（或 `[E]`）将西、东两座海风导流风帆偏转至 `45°` / `-45°` 对齐山谷中央，串联两段空中热流柱；按 `[F]` 派同伴乘双段接力热流飞上三层观星山顶（`Y = 6m`），松开索道刹车并放下山顶绳梯。
4. **合（索道缆车登顶 + 海岸风筝庆典）**：主角乘观光缆车（`attachToVehicle`）或攀爬山顶绳梯登上观星营地，与同伴会合拉响山顶风筝信标，点亮黄金海岸暮光与漫天风筝庆典。

## 3. 本地 Godot 4.8 资产对齐
- 首次激活并高频复用 `kit_g2_beach_station_summer`、`kit_g2_stargazing_camp`、`kit_exp_mechanisms_world` 与 `kit_terrain_coastal_macro` 共 **36 处**实测本地资产（含 `summer_beach_parasol_loungers`、`camp_coastal_kite_reel_rack`、`exp_cableway_gondola_cabin`、`exp_cableway_pylon_tower` 等核心地标）。
- 仅对 3 类独创交互/特效机制登记 `custom_*`：`custom_tether_pulley_anchor`、`custom_wind_deflector_vane`、`custom_updraft_ribbon_column`。

## 4. 静音可玩性（Silent-Play Accessibility）
- **牵引张力光索**：瞄准与拉动时渲染动态发光牵引绳索与张力脉冲环。
- **螺旋风带柱**：每段上升气流激活后亮起多层旋转半透明风带与上升光尘，关闭时立刻收束熄灭。
- **风帆对齐光环 + HUD 状态徽章**：两座导流风帆对齐目标角度时底座切换为暖金色光环，顶部 HUD 实时展示 4 幕进度与张力/气流状态。
