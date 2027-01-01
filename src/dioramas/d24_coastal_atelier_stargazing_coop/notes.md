# D24 · 海岸缘侧工坊与观星天文台协同（Coastal Atelier & Stargazing Co-op）

## 设计定位
这是一座从一层日式海岸缘侧庭院出发、经由二层手作陶艺彩绘工坊与海景烘焙茶歇露台、直抵三层观星露营与星象天文台甲板的 **56 m 纵深 × 3 层海岬立体双人协同箱庭**（按项目序号顺延为 `d24`，避免与并行 `d23` 任务冲突）。全场景 54 处摆件 100% 采用本地 Godot 4.8 扩充资产包的实测 `semanticId`（零未登记 `custom_*`），完整启用以下 6 套主题套件：

- `kit_g2_engawa_summer_villa`（全套 12/12 件：缘侧木门、缘侧廊台、拉合障子门墙、竹制鹿威、石蹲踞、踏脚石道、桧木浴桶、茶几座垫、竹帘、檐下风铃梁、蚊香猪）
- `kit_g2_artisan_atelier_props`（10 件：彩绘玻璃画架、陶艺拉坯机、迷你陶窑、陶瓷陈列架、草药柜、提琴工坊凳、木织布机、乐谱架、干花压板、水彩洗笔台）
- `kit_g2_bakery_cafe_treats`（8 件：三层下午茶架、玻璃罩蛋糕台、牛角包篮、花茶壶组、水果塔板、柠檬水壶、肉桂卷烤盘、马卡龙饼干盒）
- `kit_g2_stargazing_camp`（9 件：天文观测穹顶墩、4m 帆布钟形帐篷、6m 木质观星台、防风提灯杆、流星导视牌、三脚架火塘、漂流木长椅、野餐毯、折叠露营椅）
- `kit_g2_observatory_planetarium`（9 件：6m 开槽天文穹顶、机械星象投影仪、巨型黄铜折射望远镜、黄道星座地板、青铜天球仪台、弧形栏杆、石制星图圆桌、摆钟柜、风向风速仪）
- `kit_fauna_aquatic_insects`（5 件：蝴蝶群、芦苇蜻蜓对、寄居蟹、小海龟、潮池海星海葵）

## 核心双人非对称玩法：星镜聚光轮（Active Tool）× AI 同伴机关协作（`[F]`）
- **主角主动动词**：左键 / `[Q]` / HUD 按钮启动「星镜聚光轮」（`onActiveToolUse` + `evaluateDirectionalCone` + `createMeshOcclusionChecker` 真实遮挡判定），将海岸星光聚束投射至缘侧棱镜、彩绘玻璃画架、露营折光镜与天文台星象投影仪。
- **AI 同伴协作**：按 `[F]`（`onCompanionCommand` + `CompanionWaypointRouter`）指挥 AI 同伴分阶段拉开遮挡光路的障子门、平衡竹制鹿威配重、转动工坊彩绘折光座、举稳观星营地折光镜并驱动青铜天球仪：
  1. **Beat 1 · 障子拉门与鹿威配重**：初始状态下 `engawa_shoji_sliding_wall` 实墙遮挡星镜光束（真实射线遮挡判定）。`[F]` 指挥同伴滑开障子门并压平 `engawa_bamboo_shishi_odoshi` 水力配重，光路贯通后主角用星镜聚光点亮缘侧棱镜，开启二层石阶。
  2. **Beat 2 · 彩绘玻璃画架与海景烘焙露台**：`[F]` 指挥同伴在 `atelier_stained_glass_easel` 后方举稳窑温折射镜，主角以星镜光束穿过彩绘玻璃，在工坊与烘焙露台间织出虹彩星桥并解锁三层栈道。
  3. **Beat 3 · 观星营地折光镜墩**：`[F]` 指挥同伴前往 `camp_astronomical_dome_pier` 稳住营地折光镜，主角聚光校准望远镜基座，旋开 `obs_slotted_dome_shell_6m` 天文台穹顶天窗。
  4. **Beat 4 · 机械星象仪满天星海终章**：`[F]` 指挥同伴前往 `obs_bronze_globe_pedestal` 旋动黄道天球仪，主角将星镜光束注入 `obs_mechanical_star_projector`，在海岸夜空投射旋转星座穹顶。

## Godot 4.8 无损迁移与空间标尺
- 水平主网格 `2.0 m`，三层标准高差 `0.0 m → 3.0 m → 6.0 m`，中央双人主通道净宽 `6.0 m`（满足 `>= 2.0 m` 要求）。
- 所有结构件与道具均稳稳贴合 `terrainHeight(x, z)` 落地，零悬空、零重复 ID、零未登记 `custom_*`。
