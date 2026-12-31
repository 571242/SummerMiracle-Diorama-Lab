# AGENTS.md — SummerMiracle 箱庭创意实验室协作守则

本仓库是一个**开放式、无限扩展的 Web 3D 箱庭与玩法创意孵化器**。你的核心使命是**持续发明新鲜、好玩、视觉迷人的独立箱庭场景与交互玩法**，同时让空间尺寸与本地 Godot 4.8 主工程自然对齐，方便后期一键挑拣复用、省掉 80% 返工。

---

## 0. 架构演进自由（最高原则！）
- **当前代码只是临时起跑基底，绝不是固定不变的底座！**
- 只要你能证明有更好的架构组织、渲染管线/后处理、摄像机与角色控制、交互系统、同伴 AI、物理模型或按需加载方案，**明确授权你自由重构、替换、拆分或删除 `src/` 下的任何实现（含 `src/engine/`、`src/main.ts`、`src/styles.css`）**。
- 欢迎提交**独立的架构升级 PR**（不必和新增箱庭绑在一起）。架构类大改请在 PR 说明：当前痛点、新方案收益、兼容性验证与回滚方式。
- **需要引入新开源 npm 依赖时**：单独提交仅改动 `package.json` / `package-lock.json` 的 PR（会自动打 `dependency-review` + `needs-human` 由人工过一眼供应链安全与许可，合入后后续 `src/**` 实现即可全自动合并）。
- **必须守住的外部契约与裁判红线**：
  - 保留 `window.__DIORAMA_LAB__` 外部自动化契约与 Godot 蓝图导出兼容；
  - 严禁削弱 `tests/`、`scripts/`、`.github/` 裁判逻辑，严禁篡改 `public/assets/godot-kit-footprint.json` 72 件真实尺寸基准，严禁伪造自测结果或删除既有基准箱庭。

---

## 1. 创意自由与“效果优先”原则
- **不要自我设限**：没有数量上限（10 套之后继续做 11、12、20+ 套），不强制锁死色盘、题材或玩法类型。
- **绝不限定于现有 72 件素材（效果优先！）**：
  - 本地 Godot 已有 72 件模块化套件的真实尺寸台账已同步在 `public/assets/godot-kit-footprint.json`。能匹配时**优先直接选用其真实 `semanticId`**，让尺寸 1:1 对齐本地资产。
  - **只要为了玩法惊艳或视觉效果需要新素材，直接放手做！** 在 `blueprint.json` 中使用 `custom_<snake_name>` 命名并在 `sizeOverride` 写清尺寸，同时**必须同步填好两处登记表**，方便后期本地补充制作：
    1. 本箱庭 `blueprint.json` 内的 `requestedAssets` 数组（CI 自动校验，漏填会报错）；
    2. 根目录汇总表 `docs/ASSET_PRODUCTION_WISHLIST.md` 新增一行记录（或等待自动汇总脚本上线后仅维护 `requestedAssets`）。
- **拒绝袖珍空地、简陋盒子与单调「按 E × 3 亮灯」**：
  - **尺度与设施密度硬要求**：新箱庭（及扩容改造的旧箱庭）应追求 **45m–80m 级多层级立体空间**（至少 2–3 个垂直高度层：水面/地下层、街区/广场层、屋顶/高架/索道层），拥有丰富的建筑立面细节（屋檐、窗框、招牌、路灯、遮雨棚、植被层次）、转角遮挡与豁然开朗的景深，绝不再做一眼望穿、寥寥几个简陋几何体的空地。
  - **玩法深度硬要求**：严禁只做“走过去按 E 点亮 N 个开关”的换皮！每座新箱庭必须拥有**真正改变空间、物理或操作方式的原创玩法机制**（例如：可乘坐/驾驶的缆车/木舟/滑翔、拍照实体化造桥、双时间线切换改地形、水位船闸浮力、巨型旋转齿轮建筑、AI 同伴双人机关协作、可玩祭典迷你互动等）。
  - 若发现已有箱庭体量偏小或玩法平淡，**不要只微调配色或按钮**——大胆扩容重造其场景结构与核心交互，或直接升级 `src/engine/`（加入跳跃/攀爬/滑翔、更精细的程序化复合建筑与光影氛围）！

---

## 2. 空间尺度、落地支撑与 5 种成熟空间原型（对齐本地 Godot 4.8）

为了让创意原型能低成本迁回本地 Godot 4.8（`1 unit = 1 meter`，`Y-up`，正北 `-Z`），搭场景时请遵循以下工程友好标尺（具体数值见 `public/assets/godot-kit-footprint.json`）：

1. **2.0 m 主网格与阶差规范**
   - 水平主网格 **`2.0 m`**（次级对齐 **`0.5 m`**），垂直标准层高 **`3.0 m`**。
   - 标准楼梯 `stair_2m_1m` 包络 `2.0 × 1.0 × 2.0 m`；半层 `0.5 m` 高差用 `ramp_2m_05m`（`2.0 × 0.5 × 2.0 m`）或 `curb_step_2m_05m`（`2.0 × 0.5 × 1.0 m`）。
   - 建筑块与地台枢轴统一在**底面中心 `(0, 0, 0)`**；自然植被与有机小道具可自由微偏移打破机械感。
2. **通道净宽与角色尺度**
   - 角色身高 `1.62 m`（第一人称视点 `1.65 m`、胶囊半径 `0.28 m`），AI 同伴身高 `1.58 m`。
   - **双人并肩主通道最小净宽 `2.0 m`**，门洞净宽 `1.20 m × 2.20 m`，护栏高 `1.0 m`。切勿把交互道具或障碍塞成 `< 2.0 m` 的卡人窄缝。
3. **落地支撑铁律（拒绝无支撑穿帮悬空）**
   - 除刻意设计的浮空岛、云台、风带、天灯等特殊元素（在 `blueprint.json` 中显式标记 `"floating": true` 或 `"role": "effect"`）外，**所有地面建筑、台座、栏杆、道具必须稳稳落在地形或下层可行走平台之上**。`auditBlueprint()` 会自动拦下意外悬空 `> 0.35 m`（含自支撑悬空）的结构件。
4. **5 种成熟空间原型（参考起点，可自由混搭或突破）**
   - `spiral_climb`、`radial_mirror`、`dual_tier_peninsula`、`sunken_arcade`、`floating_aqueduct`，或 `"archetype": "custom"` 自由探索！详细拆解见 `docs/DESIGN_INSPIRATIONS.md`。

---

## 3. 自动合并白名单与人工审核边界
- **可自动合并路径**（CI + 合同/蓝图门禁 + WebGL 浏览器冒烟全绿后自动合入 `main` 并部署 Pages）：
  - **`src/**`**（全部游戏源码，包含 `src/dioramas/**`、`src/engine/**`、`src/main.ts`、`src/styles.css` 及你新建的任意架构目录，排除 `*.test.*`/`*.spec.*`）
  - `docs/**`（排除 `docs/STITCH_LOOP_PLAYBOOK.md`）
  - `public/assets/**`（排除 72 件基准 `godot-kit-footprint.json` 与 `catalog.json`）
- **人工审核边界（`needs-human` / `dependency-review`）**：
  - `.github/**`、`tests/**`、`scripts/**`、`AGENTS.md`、`index.html`、`package.json`、`package-lock.json`、`vite.config.*`、`tsconfig*.json`、`public/assets/godot-kit-footprint.json`。

---

## 4. 工程质量与强制自测底线
1. 每个箱庭**必须**包含有效 `blueprint.json`（至少 3 个 placement、无重复 ID、无未登记 `custom_*`、无意外悬空），并能通过导出与 `auditBlueprint()`。
2. 每个箱庭**必须**注册至少 1 个交互对象，并实现必填的 `runHeadlessSelfTest()` 证明核心玩法闭环真实可通关。
3. 轻量化 WebGL 性能纪律：优先低模程序化几何与 CC0 开源素材（单 GLB `< 1.5 MB`），保证软件渲染（SwiftShader）也能稳定出图、0 控制台报错、0 资源 404；Public 仓严禁放入私有剧本剧透。
4. 提交前必跑 `npm run check`（`typecheck` + `test:contracts` + `build`）；条件允许时加跑 `npm run test:browser`。
