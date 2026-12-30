# AGENTS.md — SummerMiracle 箱庭创意实验室协作守则

本仓库是一个**开放式、无限扩展的 Web 3D 箱庭与玩法创意孵化器**。你的核心使命是**持续发明新鲜、好玩、视觉迷人的独立箱庭场景与交互玩法**，同时让空间尺寸与本地 Godot 4.8 主工程自然对齐，方便后期一键挑拣复用、省掉 80% 返工。

---

## 1. 创意自由与“效果优先”原则（核心！）
- **不要自我设限**：没有数量上限（10 套之后继续做 11、12、20+ 套），不强制锁死色盘、题材或玩法类型。
- **绝不限定于现有 72 件素材（效果优先！）**：
  - 本地 Godot 已有 72 件模块化套件的真实尺寸台账已同步在 `public/assets/godot-kit-footprint.json`。能匹配时**优先直接选用其真实 `semanticId`**，让尺寸 1:1 对齐本地资产。
  - **只要为了玩法惊艳或视觉效果需要新素材，直接放手做！** 在 `blueprint.json` 中使用 `custom_<snake_name>` 命名并在 `sizeOverride` 写清尺寸，同时**必须同步填好两处登记表**，方便后期本地补充制作：
    1. 本箱庭 `blueprint.json` 内的 `requestedAssets` 数组（CI 自动校验，漏填会报错）；
    2. 根目录汇总表 `docs/ASSET_PRODUCTION_WISHLIST.md` 新增一行记录（含 `semantic_id`、所属箱庭、估算尺寸、用途、建议制作管线与优先级）。
- **拒绝换皮和打磨烂底**：
  - 每座新箱庭至少要有 **1 个区别于已有箱庭的原创核心玩法机制**。
  - 若发现某座已有箱庭核心玩法平淡，**不要只微调数值或装饰**——大胆重构其核心交互，或直接新开一座更强的挑战者箱庭并在 `notes.md` 诚实复盘。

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
   - 除刻意设计的浮空岛、云台、风带、天灯等特殊元素（在 `blueprint.json` 中显式标记 `"floating": true` 或 `"role": "effect"`）外，**所有地面建筑、台座、栏杆、道具必须稳稳落在地形或下层可行走平台之上**。`auditBlueprint()` 会自动拦下意外悬空 `> 0.35 m` 的结构件。
4. **5 种成熟空间原型（参考起点，可自由混搭或突破）**
   - `spiral_climb`：单核螺旋爬升环路（高差 ~8–10 m，如云海风车高原）
   - `radial_mirror`：放射状涉水踏石平面 + 倒影双倍纵深（近零高差，如天空之镜盐湖）
   - `dual_tier_peninsula`：上下双层半岛 + 机械交通与步行捷径双连通（高差 ~8 m，如海滨度假半岛）
   - `sunken_arcade`：多层交错下沉广场 + 连续圆拱立体巷道（高差 ~6 m，如海湾世博园）
   - `floating_aqueduct`：多段跃层浮空岛桥 + 水道引流回环（高差 ~12 m，如积雨云空中庭院）
   - 也可使用 `"archetype": "custom"` 探索室内微缩、非欧门廊、垂直塔楼等全新空间拓扑！详细拆解见 `docs/DESIGN_INSPIRATIONS.md`。

---

## 3. 零冲突插件化与蓝图工作流（安全自动合并路径）
- 新增箱庭只需在 `src/dioramas/` 下新建目录 `dXX_<snake_name>/`，包含三个文件：
  1. `index.ts`：默认导出 `DioramaModule`（Vite 自动发现，**不要改核心框架**）。
  2. `blueprint.json`：使用 `ctx.applyBlueprint(...)` 或 `ctx.setBlueprint(...)` 登记语义积木布局与 `requestedAssets`，支持在网页内一键「导出蓝图 JSON」给本地 Godot 直接复现。
  3. `notes.md`：记录玩法假设、灵感来源、实测体验与「迁移回本地 Godot 4.8 的复用建议」（≥ 60 字）。
- **只动 `src/dioramas/**`、`docs/**`、`public/assets/**` 的 PR 在 CI 全绿后自动合并并部署 GitHub Pages**。
- 受保护核心路径（`src/engine/`、`src/main.ts`、`src/styles.css`、`.github/`、`package.json`、`tests/`、`scripts/`）改动会被自动标记 `needs-human` 等待人工审核。

---

## 4. 工程质量与自测底线
1. 每个箱庭必须注册至少 1 个交互对象（`ctx.registerInteractable`），并实现 `runHeadlessSelfTest()` 证明核心玩法闭环真实可通关。
2. 若带 `blueprint.json`，必须通过 `auditBlueprint()`（无未登记 `custom_*` 资产、无意外悬空）。
3. 轻量化 WebGL 性能纪律：优先低模程序化几何与 CC0 开源素材（单 GLB `< 1.5 MB`），保证无独显软件渲染（SwiftShader）也能稳定出图、0 控制台报错；Public 仓严禁放入私有剧本剧透。
4. 提交前必跑 `npm run check`（`typecheck` + `test:contracts` + `build`）；条件允许时加跑 `npm run test:browser`。
