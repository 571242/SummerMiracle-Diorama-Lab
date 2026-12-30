# D05 积雨云空中庭院 — 设计实验笔记

## 零自定义素材方案与权衡（Zero-Custom-Asset Tradeoff）
本版本采用**零 `custom_*` 资产策略**（`requestedAssets: []`），完整覆盖 `public/assets/godot-kit-footprint.json` 中 `kit_d05_sky_courtyard` 全部 11 件既定套件（`sky_aqueduct_arch_6m`、`aqueduct_channel_4m`、`celestial_altar_hero`、`floating_ruin_island_6m`、`cumulus_platform_a`、`cumulus_platform_b`、`stone_lantern_ruin`、`broken_column_pair`、`celestial_ring_orb`、`d05_waterfall_ribbon_sheet`、`d05_aqueduct_water_flow`），并复用 `kit_common`（`puzzle_pedestal`、`stair_2m_1m`、`paver_2m`）与 `kit_d03_salt_lake`（`causeway_riser_stone`）完成「东西双水渠闸门 → 高空水流与 14m 瀑布激活 → 中央浮石桥升起 → 唤醒天球祭坛」核心玩法闭环。

- **设计权衡**：用双侧对称 `puzzle_pedestal` 闸门控制台替代定制液压水车机关，避免了新增建模与动画管线阻塞，以最低工程成本率先验证 `floating_aqueduct` 原型的 ~12m 垂直纵深、2.0m 净宽云阶爬升与双瀑布视觉反馈。

## 迁移回本地 Godot 4.8 的复用收益
- **零资产愿望单积压**：`blueprint.json` 内所有节点 100% 命中本地 Godot 现有 72 件真实尺寸套件（`2.0m` 主网格、`Y-up`、正北 `-Z`），导入本地 Godot 4.8 主工程时无需等待任何新模型生产，可直接一键替换 `glb+tscn` 与着色器特效。
- **清晰的状态机与高度分层**：下层积雨云出生台（`Y=0m`）→ 左右浮空水闸岛（`Y=4m`）→ 高架水渠拱顶（`Y=10m`）与中央天球祭坛（`Y=8m`，天球仪顶高 `~12m`），所有悬空件显式标注 `floating: true` 或 `role: effect`，可直接映射为 Godot 场景树层级。

## 后续演进路径（迈向 GitHub Issue #4 完整形态）
1. 在双闸引流基础上接入定制水车旋转联动（`custom_aqueduct_waterwheel`），让水流先推动水车齿轮再逐节托起浮石桥。
2. 在高位天球祭坛北侧增加一条「单向滑索 / 顺流风道」回环捷径，实现 GitHub Issue #4 规划的「单向探索 → 打开捷径回到起点」经典箱庭闭环。
