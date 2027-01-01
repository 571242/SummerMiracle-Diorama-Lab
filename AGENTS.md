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

## 1. 创意自由、本地 725 件高精资产对齐与「《双人成行》级玩法优先」原则
- **不要自我设限**：没有数量上限，不强制锁死色盘、题材或玩法类型。
- **把精力从“硬拼简陋 Three.js 模型”转向“打磨真正惊艳的创意玩法”！**
  - 本地 Godot 4.8 工程已经用 Blender 5.3 批量建好并实机验通了 **725 件真实高精资产**：
    1. 基准 72 件：`public/assets/godot-kit-footprint.json`（保留不可篡改）
    2. 扩充 653 件（54 个主题套件）：`public/assets/godot-expansion-footprint.json`（人类/Agent 分类速查表见 **`docs/LOCAL_GODOT_EXPANSION_INDEX.md`**，已覆盖海滨城镇建筑、大尺度悬崖海堤、远景海岛船只、露营观星、日式缘侧、水上漂浮码头、复古书店咖啡馆、玻璃花房、山顶天文台、灯塔内部、夏日祭、治愈动物、拍照/音乐/衣帽间/桌面小游戏/杂物与解谜机关）。
  - `src/engine/blueprint.ts` 已原生识别全部 **725 件本地 `semanticId`** 并按实测 Godot 包围盒精准占位。**搭场景时请直接优先选用这 725 件真实 `semanticId`**，方便后期搬回 Godot 一键无损替换真高精模型——不要再浪费大量 PR 在 Three.js 里手工拼简陋积木建筑！
  - **只有当真正独创的新玩法机关在 725 件里找不到对应件时**，才使用 `custom_<snake_name>` 命名并同步登记到本箱庭 `blueprint.json -> requestedAssets` 和 `docs/ASSET_PRODUCTION_WISHLIST.md`。
- **彻底告别“按按钮/转镜子/走迷宫”的平庸解谜——追求《双人成行 It Takes Two》级高差异感创意玩法！**
  - **玩法差异化铁律**：每座新箱庭必须拥有一个**一句话就能让人眼前一亮的独特主动操作动词（Active Player Verb）+ 强反馈物理/时间/空间玩具机制**，尤其是**第一人称玩家 × AI 女主非对称双人协作**！
    - 标杆范例 1（**时停手电筒 × 双人成行**）：主角手持「时停手电筒」，光锥照向哪里、哪里的动态机关/落石/摆锤/海浪/塌陷石桥/闭合闸门就实时冻结在半空（配清晰的光锥视觉与时间冻结音效），同时用准星指令 `[F]` 让 AI 女主趁机跑过冻结的危险区、踏上被定格的摆锤、去对岸拉动联动机关；进阶阶段需要「松开解冻→等机关摆到最高点→再次照住定格→女主二段跳」的节奏接力，或由女主举起折射棱镜把你的时停光束一分为二同时定格两道闸门！
    - 标杆范例 2（**声呐实体化 × 和声锁定**）：主角发射定向声波让隐形声桥/音阶石台短暂现形，AI 女主用和声锚定锁定结构或变调切出隐藏高度层。
    - 标杆范例 3（**大小视角/外部操控 × 内部穿行**）：主角站在巨型微缩沙盘/钟表盒外部物理旋转、倾倒或抽拉模块，指挥在微缩内部奔跑的 AI 女主穿行机关并把钥匙送出。
  - **尺度与空间密度底线**：保持 45m–80m 多层立体空间与清晰视觉引导，但**玩法手感、反馈爽感、双人默契时刻的优先级永远高于堆砌无意义的静态盒子**！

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
