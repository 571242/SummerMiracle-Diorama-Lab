# 本地待补充制作素材需求表（Asset Production Wishlist）

> **效果优先原则**：Web 箱庭实验室优先复用 [godot-kit-footprint.json](../public/assets/godot-kit-footprint.json) 中的 72 件本地已有 Godot 套件（尺寸 1:1 对齐，后期搬回 Godot 零返工），但**绝不限制创意**。  
> 每当新箱庭为了玩法或视觉惊艳需要 72 件之外的新素材时，请放心在 Web 端用 `custom_<name>` 做出效果，并同步登记进本表和该箱庭的 `blueprint.json -> requestedAssets`，方便后期统一在本地 Blender / Tripo / Godot Shader 里补齐制作。

| semantic_id | 所属箱庭 | 类别 | 估算尺寸 (W×H×D m) | 效果与玩法用途 | 视觉与交互要求 | 建议本地制作管线 | 优先级 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `custom_wind_ribbon_stream` | `d01_wind_plateau` | `effect` | `2.6 × 0.06 × 0.14` | 飘动的半透明风带，提供无字风向引导与风速反馈 | 半透明奶白丝带 + UV 流动溶解，随风铃共鸣加速 | `godot_shader_vfx` | `high` | 待制作 |
| `custom_vinyl_sundial` | `d02_mirror_saltlake` | `interactable` | `1.1 × 1.35 × 1.1` | 黑胶唱片造型日晷台，玩家交互后在午后/黄昏/星空三时段瞬切 | 奶油石座 + 旋转黑胶盘 + 暖金指针，带近景交互高亮 | `blender_glb` | `high` | 待制作 |
| `custom_sky_lantern_flock` | `d02_mirror_saltlake` | `effect` | `0.36 × 0.52 × 0.36` | 星夜倒影拍照共鸣后成群升空的暖光天灯 | 低面灯笼 + 暖金自发光 + 轻缓上升漂浮动画 | `godot_shader_vfx` | `medium` | 待制作 |
| `custom_tide_gate_wheel` | `d04_resort_peninsula` | `interactable` | `1.4 × 1.8 × 1.4` | 下层木栈道东侧的潮汐控制标桩，交互后在涨潮/退潮之间切换并控制海平面升降 | 奶油石墩 + 复古黄铜舵轮 + 水位刻度环，退潮时底座海蓝色/暖金色指示环亮起 | `blender_glb` | `high` | 待制作 |
| `custom_reef_causeway_slab` | `d04_resort_peninsula` | `prop` | `4.0 × 0.35 × 2.4` | 退潮后浮出水面的玄武岩礁石踏板，串联下层栈道与离岸缆车供电中继礁 | 低饱和湿润灰岩 + 边缘贝壳/海藻点缀，顶面平整保证 2.0m+ 舒适步行净宽 | `blender_glb` | `high` | 待制作 |
