# Stitch Loop 接入与无限创意课题手册

## 1. 一键发布到 GitHub 并播种 10 套初始课题

确认本地 `gh auth status` 已登录账号 `571242` 后，在仓库根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/publish-to-github.ps1
```

该脚本会自动完成：
1. 创建 Public 仓库 `571242/SummerMiracle-Diorama-Lab` 并推送 `main`。
2. 打开 GitHub Actions 写入与自动 PR 权限提示，并启用 GitHub Pages（GitHub Actions 部署源）。
3. 创建 **10 个差异化箱庭玩法创意 Issues + 1 个长期无限创意主线 Issue**，作为 Stitch Loop 的初始燃料池。

## 2. 绑定 Google Stitch Loop

1. 打开浏览器登录 [stitch.withgoogle.com/loop](https://stitch.withgoogle.com/loop)。
2. 在 GitHub App (`google-labs-stitch`) 授权列表勾选 `571242/SummerMiracle-Diorama-Lab`。
3. 配置两个常驻 Loop Objective（建议复制使用）：

- **Loop A（持续发明新箱庭与新玩法）**：
  > Continuously invent and ship brand-new playable 3D dioramas under `src/dioramas/dXX_<name>/` with genuinely original interactive mechanics (no reskins). Draw inspiration from `docs/DESIGN_INSPIRATIONS.md`, implement `runHeadlessSelfTest()`, write honest `notes.md` lessons for Godot porting, and verify zero console/WebGL errors.

- **Loop B（反平庸质量评估与大胆重构）**：
  > Critically playtest existing dioramas as a game designer. Do NOT waste cycles on tiny cosmetic tweaks to boring rooms; instead identify flat mechanics, boldly upgrade interactivity, spatial sightlines, companion AI reactions, and sensory feedback, or propose stronger rival prototypes.

## 3. 安全急停与人工接管

- 给任意 PR 打上 `hold` 或 `do-not-merge` 标签即可阻止自动合并。
- 任何触碰 `src/engine/`、`package.json`、`.github/`、`tests/` 的 PR 都会自动打上 `needs-human` 标签暂停，由你复核后决定是否合并。
