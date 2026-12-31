# D10 记忆拼贴白色回廊 — 设计实验笔记

## 核心实验假设
1. **四轴可自由组合的实时规则改写（天气 × 重力 × 色盘 × 音乐）**：玩家出生在 56m 纵深的极简纯白画廊南端，眼前是笔直延伸的纯白柱拱长廊、六座前序箱庭微缩记忆展柜与四座规则词条石座。无需修改共享引擎物理常量，通过「词条石座 `[E]` 交互」或「底部 HUD 快捷按钮 `[1]–[4]`」即可实时组合任意天气、重力升力、光照色盘与 Web Audio 声景。
2. **三层立体画廊与重力改写可达性（Y = 0m / 3.0m / 6.0m）**：常规重力下，夹层悬廊（`Y = 3.0m`）与终章镜门高台（`Y = 6.0m`）之间保持可见断层；一旦将重力轴改写为「低重升力」或「浮空踏石」，`causeway_riser_stone` 踏板与两侧 `salt_stepping_stone_2m` 浮石同步抬升，`terrainHeightSampler` 实时平滑衔接三层高差，让玩家在未改动 `DioramaRuntime` 移动逻辑的前提下顺滑登顶。
3. **记忆拼贴环境叙事与非欧镜门拍照终章**：回廊两侧六座 `custom_memory_vitrine_case` 分别以动态微缩模型致敬 D01 风车高台、D02 镜面盐湖、D03 玻璃花房、D04 度假半岛、D05 云上水桥以及 D06/D08 电车天文台。登顶 `Y = 6.0m` 面对大镜门交互或在拍照模式（`[P]` → `[F]`）留影，将触发全画廊光环共鸣与 AI 同伴终章台词。

## 灵感来源
- **Antichamber / Manifold Garden**（玩法原子 10）：纯白极简几何柱廊与非欧镜面门廊的强烈透视纵深。
- **What Remains of Edith Finch**（玩法原子 11）：无文字说教、靠微缩展柜与光影记忆拼贴串起整座箱庭宇宙的旅程。
- **Baba Is You**：将世界物理与氛围拆解为可自由组合的词条规则，每次切换都有立即可见的反馈。

## 实测观察
- 56m 纵深配合 `2.0m` 主网格与 `>= 3.38m` 展柜/石座净宽，既保证了开阔的博物馆呼吸感，又让 `auditBlueprint()` 零卡位警告、零意外悬空。
- 场景内置的 `MemoryCorridorAudio` Web Audio 合成器与 `ctx.audio` 协同工作，在无头测试环境自动安全空操作，并在 `dispose()` 中彻底停止振荡器并关闭 `AudioContext`。

## 迁移回本地 Godot 4.8 复用建议
- **可直接 1:1 复用的模块化骨架**：`white_stair_island_4m`、`minimal_pillar_arch`、`arch_frame_2m`、`puzzle_pedestal`、`stair_2m_1m`、`causeway_riser_stone`、`salt_stepping_stone_2m` 与 `white_fence_2m` 全部严格对齐 `2.0m` 主网格与 `3.0m` 标准层高。
- **需补齐的 5 件自定义资产**：`custom_rule_console_pedestal`、`custom_memory_token_orb`、`custom_mirror_portal_frame`、`custom_memory_vitrine_case`、`custom_gravity_lift_ring`（均已同步登记至 `blueprint.json -> requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md`）。
- **Godot 实现建议**：在 Godot 4.8 中用 `Environment` + `WorldEnvironment` 驱动色盘与雾效插值，用 `Area3D` 升力场配合 `AnimatableBody3D` 踏板实现低重力跃层，并用 `AudioServer` 混音总线切换四套记忆声景。
