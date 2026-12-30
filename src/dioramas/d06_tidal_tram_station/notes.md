# D06 潮汐旧电车海站 — 设计实验笔记

## 灵感来源与目标
本箱庭源自 GitHub Issue #5（`[D06] 潮汐旧电车海站：声音拼图 × 听觉导航箱庭`），尝试验证《SummerMiracle》中**低门槛、零文字压迫感的纯听觉探索与声景混音**玩法。相比已有箱庭依赖视觉地标或拍照构图，D06 以「听声寻源 + 声波涟漪视觉回退 + 五轨混音台合奏」为核心闭环。

## 核心玩法假设
1. **空间听觉导航 + 视觉无障碍兜底**：五个夏日声源（海浪、蝉鸣、风铃、售票机、浅海铁轨）在 `audioStems.ts` 中使用纯 Web Audio 程序化合成，随玩家距离动态衰减/增强；同时在每个声源脚下叠加半透明扩散声波涟漪环，确保静音游玩或无头浏览器测试下同样能直觉定位。
2. **自定义空间原型 (`archetype: "custom"`) 验证**：采用“南侧木栈桥入口 → 海站圆拱门 → 2.0m 网格石砖站台 → 北侧浅海沉水铁轨”的线性海站拓扑，保持全站台通道净宽 `≥ 2.0 m` 与完整落地支撑，出生即直视拱门、混音台与浅海铁轨。
3. **混音台玩具时刻与情绪峰值**：玩家既可走近混音台一键合奏已采集声轨，也可用 HUD 按钮或数字键 `1–5` 独立开关各轨实时听感叠层；五轨全部点亮后，触发 `playAwakenChord()`、黄昏暖金光照切换、站台路灯点亮与旧电车沿潮汐铁轨平稳滑入站台。

## 迁移回本地 Godot 4.8 的复用建议
- **可直接 1:1 复用的模块化件**：`boardwalk_2m`、`paver_2m`、`arch_frame_2m`、`bench_cozy`、`lamp_post` 均严格对齐 `2.0 m` 主网格，可直接通过导出的 `blueprint.json` 在 Godot 4.8 中一键实例化。
- **需在本地补齐的 5 件自定义资产**：`custom_seaside_tram_car`、`custom_station_sound_console`、`custom_tidal_rail_track`、`custom_ticket_punch_kiosk` 与 `custom_acoustic_ripple_ring` 已同步登记至 `docs/ASSET_PRODUCTION_WISHLIST.md`。
- **音频架构迁移建议**：本地 Godot 4.8 可将 `audioStems.ts` 的双增益（空间距离信标 + 混音台总线）直接映射为 5 个 `AudioStreamPlayer3D`（负责近场空间衰减）与 5 轨同步 `AudioStreamSynchronized`（负责站台无相位偏移混音合奏），并配合 `GPUParticles3D` 或环状 Shader 还原声波涟漪。
