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
| `custom_tide_gate_wheel` | `d04_resort_peninsula` | `interactable` | `1.4 × 1.8 × 1.4` | 下层木栈道东侧的潮汐控制标桩，交互后在涨潮/退潮之间切换并控制海平面升降 | 奶油石墩 + 复古黄铜舵轮 + 水位刻度环，退潮时底座海蓝色/暖金色指示环亮起 | `blender_glb` | `high` | 待制作 |
| `custom_reef_causeway_slab` | `d04_resort_peninsula` | `prop` | `4.0 × 0.35 × 2.4` | 退潮后浮出水面的玄武岩礁石踏板，串联下层栈道与离岸缆车供电中继礁 | 低饱和湿润灰岩 + 边缘贝壳/海藻点缀，顶面平整保证 2.0m+ 舒适步行净宽 | `blender_glb` | `high` | 待制作 |
| `custom_seaside_tram_car` | `d06_tidal_tram_station` | `landmark` | `6.4 × 3.2 × 2.4` | 五轨夏日声景合鸣后沿浅海铁轨缓缓滑入站台的核心演出旧电车 | 奶油白与薄荷绿复古车身 + 暖黄自发光车窗 + 复古车头大灯光束 | `blender_glb` | `high` | 待制作 |
| `custom_station_sound_console` | `d06_tidal_tram_station` | `interactable` | `2.0 × 1.25 × 1.0` | 站台五轨声景混音台，玩家交互独立或一键叠放五种夏日声音 | 暖木琴桌造型 + 黄铜推子 + 五枚发光玻璃音轨指示灯与慢转磁带轴 | `blender_glb` | `high` | 待制作 |
| `custom_tidal_rail_track` | `d06_tidal_tram_station` | `arch` | `8.0 × 0.26 × 2.2` | 半淹没在浅海潮汐中的复古枕木双轨，引导视线并承载电车滑行进站 | 风化橡木枕木 + 微锈青铜钢轨 + 潮水浸润反射高光 | `blender_glb` | `high` | 待制作 |
| `custom_ticket_punch_kiosk` | `d06_tidal_tram_station` | `interactable` | `1.2 × 2.1 × 0.9` | 站台复古检票售票机，交互采集机械咔哒打孔声轨并增强海站叙事 | 搪瓷蓝白机身 + 暖黄时刻表灯箱 + 金属出票口与打孔拨杆 | `blender_glb` | `medium` | 待制作 |
| `custom_acoustic_ripple_ring` | `d06_tidal_tram_station` | `effect` | `2.2 × 0.08 × 2.2` | 声源与混音台周围持续扩散的柔和声波光环，兼顾听觉导航与静音可玩性 | 半透明柔光圆环 Shader，支持按声轨主题色脉冲扩散与淡出 | `godot_shader_vfx` | `high` | 待制作 |
| `custom_miniature_observatory_desk` | `d08_bookshop_observatory` | `interactable` | `2.4 × 0.95 × 1.4` | 书店中央微缩天文台沙盘书桌，承载 3 个尺度联动刻度盘 | 暖橡木桌面 + 黄铜刻度环 + 微缩模型发光指示槽，支持近景交互高亮 | `blender_glb` | `high` | 待制作 |
| `custom_bookshop_bookshelf` | `d08_bookshop_observatory` | `prop` | `0.6 × 2.5 × 2.4` | 营造旧书店高密度温馨室内氛围，沿墙布置保证 `>= 2.0m` 通道净宽 | 暖胡桃木框 + 低面彩色精装书列，控制轻量化面数 | `blender_glb` | `medium` | 待制作 |
| `custom_bookshop_reading_lamp` | `d08_bookshop_observatory` | `prop` | `0.5 × 1.8 × 0.5` | 室内阅读角暖琥珀色落地灯，强化室内外冷暖光对比 | 细黄铜灯杆 + 奶油褶皱灯罩 + 暖金自发光内芯 | `blender_glb` | `low` | 待制作 |
| `custom_rooftop_starbridge` | `d08_bookshop_observatory` | `arch` | `2.0 × 0.35 × 6.0` | 受室内微缩刻度盘 1 驱动旋转，对齐后连通阳台与中央星盘转台 | `2.0m` 标准可行走桥面 + 黄铜星轨扶手 + 对齐星光导流灯带 | `blender_glb` | `high` | 待制作 |
| `custom_astrolabe_turntable` | `d08_bookshop_observatory` | `arch` | `4.0 × 0.4 × 4.0` | 受室内微缩刻度盘 2 驱动旋转，对齐后衔接星桥与天文台台阶 | 圆形石质转盘 + 镂空黄铜浑天仪拱环 + 暖金星座刻度 | `blender_glb` | `high` | 待制作 |
| `custom_observatory_dome` | `d08_bookshop_observatory` | `landmark` | `5.6 × 4.8 × 5.6` | 受室内微缩刻度盘 3 驱动旋转，对齐后解锁屋顶观星高潮与窗景拍照共鸣 | 奶油石基座 + 蓝灰金属分瓣穹顶 + 观测窗缝 + 内部黄铜望远镜 | `blender_glb` | `high` | 待制作 |
| `custom_rule_console_pedestal` | `d10_memory_corridor` | `interactable` | `2.2 × 1.25 × 1.4` | 纯白画廊中轴核心的四轴规则改写主控台，一键切换记忆规则组合预设 | 极简哑光白石基座 + 悬浮黄铜刻度环 + 四枚发光规则状态指示槽 | `blender_glb` | `high` | 待制作 |
| `custom_memory_token_orb` | `d10_memory_corridor` | `interactable` | `0.65 × 0.65 × 0.65` | 悬浮于天气/重力/色盘/音乐石座上方的可交互记忆词条光球，随当前规则实时变色 | 低面切面水晶球 + 外圈细金属星轨环 + 自发光内芯 | `blender_glb` | `high` | 待制作 |
| `custom_mirror_portal_frame` | `d10_memory_corridor` | `landmark` | `4.2 × 4.6 × 0.6` | 立于夹层（Y=3m）与终章瞭望台（Y=6m）的非欧白色镜面门廊，承载色盘折光与拍照终章共鸣 | 纯白阶梯切角拱框 + 半透明虹彩镜面膜 + 顶部微光光环 | `blender_glb` | `high` | 待制作 |
| `custom_memory_vitrine_case` | `d10_memory_corridor` | `prop` | `1.6 × 1.5 × 1.6` | 沿纯白回廊两侧陈列前序箱庭（D01–D08）的微缩记忆拼贴模型，强化环境叙事 | 纯白极简展台 + 高透玻璃罩 + 底部微暖射灯与微型场景托盘 | `blender_glb` | `medium` | 待制作 |
| `custom_gravity_lift_ring` | `d10_memory_corridor` | `effect` | `2.4 × 0.18 × 2.4` | 重力改写为低重升力或浮空踏石时亮起的立体升力导向光环，标示通往 Y=3m/6m 路径 | 双层半透明发光圆环 + 向上流动光带 Shader | `godot_shader_vfx` | `high` | 待制作 |
| `custom_clockwork_gear_chamber` | `d15_clockwork_bell_tower` | `arch` | `6.0 × 1.2 × 8.0` | 三层堆叠的 90° 步进旋转齿轮室，附带 2.0m 净宽可行走廊桥与对齐符文灯带 | 暖黄铜/青铜镂空齿圈 + 木石拼接 2.0m 桥面 + 黄铜扶手 + 对齐发光符文箭标 | `blender_glb` | `high` | 待制作 |
| `custom_gear_drive_pillar` | `d15_clockwork_bell_tower` | `arch` | `3.2 × 6.0 × 3.2` | 从底层地面垂直承托各层高空齿轮室的石质与黄铜传动主轴 | 奶油石基座 + 螺旋黄铜传动轴环 + 底部稳固基座，保证建筑结构落地感 | `blender_glb` | `high` | 待制作 |
| `custom_winding_crank_console` | `d15_clockwork_bell_tower` | `interactable` | `1.1 × 1.5 × 1.1` | 分布于 1/2/3 层平台的交互摇柄，每次按 E 驱动对应齿轮室顺时针缓动旋转 90° | 奶油石雕底座 + 黄铜手摇曲柄 + 发光对齐刻度环，支持近景交互高亮 | `blender_glb` | `high` | 待制作 |
| `custom_belfry_spire_frame` | `d15_clockwork_bell_tower` | `landmark` | `6.4 × 13.0 × 6.4` | 耸立于 Y=12m 中央钟室平台之上直达 Y=25m 塔顶，悬挂并框定 bell_pendulum | 四柱哥特式石拱 + 镂空黄铜天体钟环 + 顶层彩窗高窗与尖塔风向标 | `blender_glb` | `high` | 待制作 |
| `custom_tower_clock_ring` | `d15_clockwork_bell_tower` | `landmark` | `30.0 × 22.0 × 30.0` | 围合 30m 直径 × 25m 高垂直钟楼空间的半开放筒体、扶壁与透光钟面 | 暖石砖半开放拱廊筒壁 + 镂空罗马数字表盘 + 上部采光穹顶切口便于上帝视角俯瞰 | `blender_glb` | `medium` | 待制作 |
| `custom_hinged_facade_panel` | `d17_cutaway_atelier` | `interactable` | `4.0 × 6.0 × 0.36` | 带有锻铁带式合页与黄铜门栓的可外开 115° 联排街面墙板，拉栓后敞开暴露内部木梁与隐藏竖槽 | 奶油抹灰砖石外墙 + 暖橡木窗框格栅 + 锻铁长条合页 + 暖金黄铜门栓，支持动态阻挡碰撞体同步旋转 | `blender_glb` | `high` | 待制作 |
| `custom_sliding_floor_drawer` | `d17_cutaway_atelier` | `arch` | `6.0 × 0.32 × 4.0` | 沿二层橡木滑轨向外平滑拉出 4.0m 的可行走楼板抽屉，打开后露出二至三层货梯竖井并形成延伸露台 | 暖橡木承重托梁 + 拼接木地板面 + 黄铜侧拉手与低矮防护边条，顶面平整对齐 2.0m 净宽规范 | `blender_glb` | `high` | 待制作 |
| `custom_dumbwaiter_hoist` | `d17_cutaway_atelier` | `interactable` | `2.0 × 3.0 × 2.0` | 位于二至三层竖井内的手动摇柄货梯轿厢与黄铜溜槽，摇动对齐后连通上下三层砖石配重轨道 | 深橡木竖井框架 + 铸铁滑轮配重绳 + 暖金黄铜活动溜槽与对齐指示灯 | `blender_glb` | `high` | 待制作 |
| `custom_masonry_chase_track` | `d17_cutaway_atelier` | `landmark` | `2.0 × 9.0 × 1.6` | 贯穿三层工坊的玻璃观察窗砖石竖槽与黄铜双轨，展示被困配重球并在全线对齐后引导其贯通三层敲响阁楼铜钟 | 奶油砌石竖井外壳 + 半透明观察玻璃窗格 + 内置抛光黄铜双滑轨与分流挡板 | `blender_glb` | `high` | 待制作 |
| `custom_roof_heliostat_mirror` | `d18_heliodon_monastery` | `interactable` | `1.8 × 3.8 × 1.8` | 三座可 45° 步进旋转的修道院屋檐定日镜，接收不同时段阳光并沿无遮挡路径反射与接力串联 | 风化石灰岩石柱基座 + 底部黄铜刻度转轮 + 顶部万向黄铜镜框与高反射抛光铜镜盘 | `blender_glb` | `high` | 待制作 |
| `custom_water_clock_gate` | `d18_heliodon_monastery` | `arch` | `2.6 × 3.6 × 0.9` | 把守二层至三层圣所阶梯的双联水力闸门，热能水盆受光后自动升起并解除 CollisionWorld 阻挡 | 拱形石灰岩门框 + 镂空黄铜水钟刻度闸板 + 两侧注水槽与水位配重滑轮 | `blender_glb` | `high` | 待制作 |
| `custom_hidden_masonry_steps` | `d18_heliodon_monastery` | `arch` | `2.4 × 3.0 × 6.0` | 初始内缩于东侧拱龛石壁，受 1 号定日镜反射日光照射后逐级滑出并启用 CollisionWorld 阶梯踏面 | 奶油灰岩浮雕踏步块 + 边缘暖金日光蚀刻纹路，滑出后形成 2.4m 宽稳固攀登阶梯 | `blender_glb` | `high` | 待制作 |
| `custom_sunbeam_receptor_basin` | `d18_heliodon_monastery` | `prop` | `1.8 × 3.4 × 1.8` | 位于东侧拱龛与圣所中央的光学接收装置，被无遮挡定日镜光束命中时蓄热发光并驱动隐藏石阶或水钟闸门 | 八角石雕水盆底座 + 黄铜聚光杯与水晶集热球，受光时内芯暖金发光并泛起水波微光 | `blender_glb` | `high` | 待制作 |
| `custom_brass_sight_ring` | `d19_anamorphic_pavilion` | `landmark` | `2.8 × 3.0 × 0.4` | 固定观景站黄铜透视取景环，内嵌准星与目标拱券轮廓标线，引导玩家推演对齐角度并可在锁定后穿行 | 奶油石灰岩双柱基座 + 复古做旧黄铜大圆环 + 发光金丝刻度准星 | `blender_glb` | `high` | 待制作 |
| `custom_perspective_turntable` | `d19_anamorphic_pavilion` | `arch` | `4.8 × 4.5 × 4.8` | 坐落于海池底部的石砌阶梯转盘基座，承载可按 45° 步进旋转的悬浮建筑雕塑与黄铜齿环 | 层叠奶油灰岩鼓座 + 底部潮汐浸润基脚 + 顶面黄铜 8 等分罗盘刻度环 | `blender_glb` | `high` | 待制作 |
| `custom_anamorphic_arch_fragment` | `d19_anamorphic_pavilion` | `arch` | `3.6 × 1.6 × 8.0` | 架设于转盘黄铜悬臂上的分离石拱、折梯与双环过梁残片，对齐观景站视线后无缝锁合为可行走石桥 | 暖白石灰岩切块 + 赤陶嵌边 + 对齐时点亮的暖金镶嵌光缝 | `blender_glb` | `high` | 待制作 |
| `custom_viewing_station_pedestal` | `d19_anamorphic_pavilion` | `interactable` | `1.1 × 1.25 × 1.1` | 观景站交互石座，顶面铭刻目标建筑剪影参考图与可旋转黄铜手轮，驱动对应转盘步进旋转 | 切角奶油石墩 + 镶铜剪影铭牌 + 8 齿黄铜舵轮 + 对齐进度发光指示环 | `blender_glb` | `high` | 待制作 |
| `custom_belvedere_sundial_bell` | `d19_anamorphic_pavilion` | `interactable` | `1.6 × 2.8 × 1.6` | 海滨观景亭穹顶中央的日晷青铜钟，通关敲响后点亮全庭三道金色透视光线并触发合鸣演出 | 阶梯石座日晷盘 + 拱形黄铜钟架 + 暖金吊钟与太阳光晕粒子 | `blender_glb` | `high` | 待制作 |
| `custom_miter_lock_gate` | `d14_rain_canal_locks` | `interactable` | `6.4 × 4.0 × 1.2` | 单级船闸上下游双叶人字木铁闸门，尖端指向上游，水位差未齐平时受静水压力自锁 | 厚重浸水橡木门叶 + 铆钉锻铁横梁 + 顶部平衡木臂与水位锁定指示灯 | `blender_glb` | `high` | 待制作 |
| `custom_sluice_paddle_wheel` | `d14_rain_canal_locks` | `interactable` | `1.3 × 1.7 × 1.3` | 控制上游拱形输水涵洞开启的铸铁齿轮手轮，支持指派 AI 同伴 commandHold 持续守阀蓄水 | 花岗岩石墩底座 + 复古黄铜辐条手轮 + 垂直齿条阀杆与蓄水状态指示环 | `blender_glb` | `high` | 待制作 |
| `custom_wooden_canal_skiff` | `d14_rain_canal_locks` | `interactable` | `1.9 × 0.9 × 4.2` | 供玩家通过 attachToVehicle 登船驾驶并随船闸水位升沉俯仰的浮力木船 | 暖橡木搭接船壳 + 船首黄铜油灯 + 两侧木桨与座板，适配第一人称乘船视角 | `blender_glb` | `high` | 待制作 |
| `custom_canal_rain_sheet` | `d14_rain_canal_locks` | `effect` | `28.0 × 12.0 × 44.0` | 覆盖运河与石砌码头的轻量化斜向雨丝氛围层，衬托阴雨海滨冷色调与暖窗灯对比 | 低面半透明微斜雨丝条带，支持 SwiftShader 稳定流畅渲染 | `godot_shader_vfx` | `medium` | 待制作 |
