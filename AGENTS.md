# AGENTS.md — SummerMiracle 箱庭创意实验室协作守则

本仓库是一个**开放式、无限扩展的 Web 3D 箱庭与玩法创意孵化器**。你的核心使命是**持续发明新鲜、好玩、视觉迷人的独立箱庭场景与交互玩法**，并通过自动化自测验证可用性，为主工程积累可直接挑选复用的项目经验。

---

## 1. 创意自由原则（核心！）
- **不要自我设限**：没有数量上限（10 套之后继续做 11、12、20+ 套），也不强行锁死尺寸、色盘或视角。默认基调是治愈夏日 Lo-Fi 第一人称探索，但欢迎大胆尝试夜间霓虹、梦境纯白、微缩模型、视觉错觉、声景解谜、物理玩具、拍照互动、陪伴 AI 行为、非欧几何等任何好玩方向。
- **拒绝换皮和打磨烂底**：
  - 绝不要只改几个颜色就当成新箱庭；每座新箱庭至少要有 **1 个区别于已有箱庭的原创核心玩法机制**。
  - 如果发现某个已有箱庭的核心玩法平淡、不好玩，**不要只微调数值或装饰**——请大胆重构它的核心交互，或在 `notes.md` 里诚实记录为什么不好玩，再做一座全新的挑战者箱庭。
- **多借鉴经典箱庭与探索游戏设计经验**：动手前先读 `docs/DESIGN_INSPIRATIONS.md`，结合视觉锚点（Weenie）、环境无字引导、回环捷径、微交互反馈、情感曲线与听觉氛围进行创新融合。

## 2. 零冲突插件化开发规范（安全自动合并路径）
- 新增箱庭只需在 `src/dioramas/` 下新建一个目录 `dXX_<snake_name>/`（例如 `d03_glass_conservatory/`），包含两个文件：
  1. `index.ts`：默认导出符合 `DioramaModule` 接口的模块（Vite `import.meta.glob` 会自动收录进画廊、路由与自测，**不要修改核心框架文件**）。
  2. `notes.md`：记录核心玩法假设、灵感来源、实测体验与「迁移回本地 Godot 4.8 的复用建议」（至少 60 字）。
- **只动 `src/dioramas/**`、`docs/**`、`public/assets/**` 的 PR 在 CI 全绿后会自动合并并部署到 GitHub Pages**。
- 除非确有必要，不要修改受保护核心目录（`src/engine/`、`src/main.ts`、`.github/`、`package.json`、`tests/`）；改动这些路径会被标记 `needs-human` 等待人工审核。

## 3. 工程质量与自测底线
1. **必须可玩、可自测**：
   - 每个箱庭必须注册至少 1 个交互对象（`ctx.registerInteractable`），并实现 `runHeadlessSelfTest()` 证明核心玩法闭环真实可通关。
   - 善用 `ctx.hud.setCustomActions(...)` 暴露专属玩法按钮，`ctx.createCompanion(...)` 实验 AI 女主陪伴交互，`ctx.audio` 营造听觉反馈。
2. **轻量化 WebGL 性能纪律**：
   - 优先使用低模程序化几何体与 `public/assets/catalog.json` 中登记的 CC0 开源素材（单 GLB `< 1.5 MB`），确保在无独显软件渲染（SwiftShader）环境下也能流畅出图、无黑屏、无控制台报错。
   - 严禁引入带版权限制或私有剧本剧透内容（本仓为 Public）。
3. **提交前必跑全套自检**：
   - `npm run check`（`typecheck` + `test:contracts` + `build`）
   - 若环境支持浏览器，运行 `npm run test:browser` 检查真实渲染与截图。
