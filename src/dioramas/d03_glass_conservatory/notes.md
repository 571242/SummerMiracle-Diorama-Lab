# D03 海湾玻璃花房 — 设计实验笔记

## 1. 核心玩法假设
1. **下沉拱廊纵深框景（`sunken_arcade`）**：玩家出生在 `y = 6.0 m` 的南侧入口露台，透过三连 `med_arcade_arch_4m` 圆拱直接俯瞰下方 `6 m` 的 `conservatory_dome_hero` 玻璃穹顶与中心喷泉，实现“进场 3 秒无字看懂空间目标”。
2. **彩色棱镜 45° 步进折射**：三座可交互棱镜（珊瑚红 / 琥珀金 / 晴空蓝）以清晰的 45° 离散档位旋转，每次交互配合五声音阶 `playChime()` 反馈，将天窗日光精准引导至对应的沉睡花坛，避免自由角度微调带来的操作挫败感。
3. **天窗开合与生态反馈联动**：通过自定义动作 `[L]` 控制 6 片 `conservatory_skylight_leaf` 叶片开合，直接开关日光光束与焦散投影；当三束彩光全部对齐时，天窗自动全开、中心喷泉水柱 `d02_fountain_water_jet` 激活、环境声由蝉鸣切换至钟铃声景（`bells`）。

## 2. 空间尺度与折射原型复盘
- **双人通道与防卡位**：中心喷泉（外径 `5.24 m`）与三座棱镜台座（半径 `5.5–5.66 m`）之间保留了 `> 2.7 m` 净宽的环形漫步走廊，阶梯 `stair_2m_1m` 与两侧缓坡 `ramp_2m_05m` 均严格对齐 `2.0 m` 主网格。
- **轻量 WebGL 光影表达**：在 SwiftShader 软件渲染环境下，使用半透明圆柱光束（`glow` 材质 + 关闭 `depthWrite`）与旋转环形焦散盘模拟玻璃穹顶折射，既保证了视觉可读性，又避免实时光线追踪或复杂折射着色器导致的性能抖动。

## 3. 迁移回本地 Godot 4.8 复用建议
- **直接复用 1:1 套件**：本蓝图已完整覆盖全部 12 件 `kit_d02_bay_expo` 真实尺寸套件，导出 `blueprint.json` 后可直接映射到 Godot 对应 `.tscn` 实例，特别是 `conservatory_dome_hero` 的 `Socket_Skylight_0..5` 天窗挂点可直接绑定叶片旋转动画。
- **需补齐的自定义资产**：已在 `requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md` 登记 `custom_color_prism_stand`、`custom_refraction_beam`、`custom_prism_bloom_bed`；迁回 Godot 4.8 后建议用 `Decal` + 流动噪点 Shader 升级 `d02_dome_caustics_projector` 焦散投影，并用 `GPUParticles3D` 替换花坛上升花粉与喷泉水雾。
