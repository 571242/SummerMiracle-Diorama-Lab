# SummerMiracle · 箱庭玩法实验室 (Web 3D Diorama Lab)

> 为独立游戏《千夏所拒绝的那个奇迹》打造的**开放式 Web 3D 箱庭创意孵化器**。  
> 支持 Three.js 真 3D 第一人称漫游 / 上帝鸟瞰视角 / 拍照模式 / AI 陪伴占位体 / Web Audio 合成声景 / 全自动合约与浏览器冒烟自测。

## 本地启动与自测

```bash
npm install
npm run dev          # 本地热更新试玩 (http://localhost:5173)
npm run check        # 全套校验：TypeScript + Vitest 合约/通关自测 + 生产构建
npm run test:browser # Playwright 无头 WebGL 渲染 + 交互冒烟 + 自动截屏
```

## 插件化零冲突架构

只需在 `src/dioramas/` 新建目录 `dXX_<slug>/`，放入：
- `index.ts`（导出 `DioramaModule`）
- `notes.md`（设计假设、灵感、实测结论与 Godot 复用评估）

无需修改任何核心框架代码，画廊主页、路由切换、合约测试和浏览器冒烟脚本会自动发现并验证它。

## 自动化流水线（GitHub Actions + Stitch Loop）

- `ci.yml`：每次 PR 自动运行类型检查、无头逻辑/通关自测、构建、Playwright SwiftShader 真 3D 渲染冒烟并上传截图。
- `auto-merge.yml`：仅改动 `src/dioramas/**`、`docs/**`、`public/assets/**` 且 CI 全绿的 PR 自动 squash 合并，并触发 GitHub Pages 部署；改动核心引擎或门禁则自动标 `needs-human` 拦截。
- `deploy-pages.yml`：合入 `main` 后自动发布在线试玩站点。

详细接入 Stitch Loop 与 10+ 创意课题清单见 [docs/STITCH_LOOP_PLAYBOOK.md](docs/STITCH_LOOP_PLAYBOOK.md)。
