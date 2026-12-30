# 本地待补充制作素材需求表（Asset Production Wishlist）

> **效果优先原则**：Web 箱庭实验室优先复用 [godot-kit-footprint.json](../public/assets/godot-kit-footprint.json) 中的 72 件本地已有 Godot 套件（尺寸 1:1 对齐，后期搬回 Godot 零返工），但**绝不限制创意**。  
> 每当新箱庭为了玩法或视觉惊艳需要 72 件之外的新素材时，请放心在 Web 端用 `custom_<name>` 做出效果，并同步登记进本表和该箱庭的 `blueprint.json -> requestedAssets`，方便后期统一在本地 Blender / Tripo / Godot Shader 里补齐制作。

| semantic_id | 所属箱庭 | 类别 | 估算尺寸 (W×H×D m) | 效果与玩法用途 | 视觉与交互要求 | 建议本地制作管线 | 优先级 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `custom_wind_ribbon_stream` | `d01_wind_plateau` | `effect` | `2.6 × 0.06 × 0.14` | 飘动的半透明风带，提供无字风向引导与风速反馈 | 半透明奶白丝带 + UV 流动溶解，随风铃共鸣加速 | `godot_shader_vfx` | `high` | 待制作 |
| `custom_vinyl_sundial` | `d02_mirror_saltlake` | `interactable` | `1.1 × 1.35 × 1.1` | 黑胶唱片造型日晷台，玩家交互后在午后/黄昏/星空三时段瞬切 | 奶油石座 + 旋转黑胶盘 + 暖金指针，带近景交互高亮 | `blender_glb` | `high` | 待制作 |
| `custom_sky_lantern_flock` | `d02_mirror_saltlake` | `effect` | `0.36 × 0.52 × 0.36` | 星夜倒影拍照共鸣后成群升空的暖光天灯 | 低面灯笼 + 暖金自发光 + 轻缓上升漂浮动画 | `godot_shader_vfx` | `medium` | 待制作 |
| `custom_color_prism_stand` | `d03_glass_conservatory` | `interactable` | `0.9 × 1.6 × 0.9` | 可交互 45° 旋转彩色棱镜石座，将天窗日光折射至对应沉睡花坛 | 奶油石雕底座 + 铜制刻度转盘 + 半透明彩色切面棱镜水晶（珊瑚红/琥珀金/晴空蓝） | `blender_glb` | `high` | 待制作 |
| `custom_refraction_beam` | `d03_glass_conservatory` | `effect` | `0.35 × 0.35 × 6.0` | 体积彩色折射光束，实时呈现棱镜朝向并随穹顶天窗开合同步显隐 | 软边半透明发光光柱 + 轻微光尘脉动，对齐目标花坛时增亮并产生光晕 | `godot_shader_vfx` | `high` | 待制作 |
| `custom_prism_bloom_bed` | `d03_glass_conservatory` | `foliage` | `2.6 × 0.55 × 2.6` | 接收对应色系折射光束后从沉睡花苞绽放为野花丛并释放暖光花粉 | 低矮石砌花坛围边 + 中央微发光色环晶体 + 多簇可缩放绽放的 `wildflower_cluster` | `blender_glb` | `high` | 待制作 |
| `custom_seaside_tram_car` | `d06_tidal_tram_station` | `landmark` | `6.4 × 3.2 × 2.4` | 五轨夏日声景合鸣后沿浅海铁轨缓缓滑入站台的核心演出旧电车 | 奶油白与薄荷绿复古车身 + 暖黄自发光车窗 + 复古车头大灯光束 | `blender_glb` | `high` | 待制作 |
| `custom_station_sound_console` | `d06_tidal_tram_station` | `interactable` | `2.0 × 1.25 × 1.0` | 站台五轨声景混音台，玩家交互独立或一键叠放五种夏日声音 | 暖木琴桌造型 + 黄铜推子 + 五枚发光玻璃音轨指示灯与慢转磁带轴 | `blender_glb` | `high` | 待制作 |
| `custom_tidal_rail_track` | `d06_tidal_tram_station` | `arch` | `8.0 × 0.26 × 2.2` | 半淹没在浅海潮汐中的复古枕木双轨，引导视线并承载电车滑行进站 | 风化橡木枕木 + 微锈青铜钢轨 + 潮水浸润反射高光 | `blender_glb` | `high` | 待制作 |
| `custom_ticket_punch_kiosk` | `d06_tidal_tram_station` | `interactable` | `1.2 × 2.1 × 0.9` | 站台复古检票售票机，交互采集机械咔哒打孔声轨并增强海站叙事 | 搪瓷蓝白机身 + 暖黄时刻表灯箱 + 金属出票口与打孔拨杆 | `blender_glb` | `medium` | 待制作 |
| `custom_acoustic_ripple_ring` | `d06_tidal_tram_station` | `effect` | `2.2 × 0.08 × 2.2` | 声源与混音台周围持续扩散的柔和声波光环，兼顾听觉导航与静音可玩性 | 半透明柔光圆环 Shader，支持按声轨主题色脉冲扩散与淡出 | `godot_shader_vfx` | `high` | 待制作 |
