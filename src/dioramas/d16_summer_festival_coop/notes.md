# D16 · 夏夜祭典山道双人协同（Summer Festival Co-op）

## 设计定位（响应 GitHub Issue #27）
这是一座沿山麓鸟居一路攀升至山顶盆舞烟火广场的 **60 m 纵深 × 3 层阶梯式夏夜祭典双人协同箱庭**。全场景 36 处摆件 100% 选用本地 Godot 4.8 扩充资产包的真实 `semanticId`（零未登记 `custom_*`），完整点亮以下 4 套此前未开发的主题套件：

- `kit_g2_festival_night_market`（全套 12/12 件：鸟居提灯门、捞金鱼摊、套圈摊、冰镇弹珠汽水摊、狐面壁、油纸伞棚、横幅旗杆、6m 盆舞木台、观火长椅、七夕短册竹树、御神签箱、石灯笼对）
- `kit_exp_festival_retro`（全套 10/10 件：神社鸟居、祭典太鼓、屋台夜市摊、绘马架、高石灯笼、复古商街霓虹檐牌、复古饮料机、电话亭、红邮筒、夏日单车）
- `kit_fauna_aquatic_insects`（6 件：萤火虫光群、锦鲤三尾、双金鱼钵、荷叶青蛙、招财猫晴天娃娃、树皮夏蝉）
- `kit_character_acc_summer_p3`（6 件：酱油团子、弹珠汽水瓶、纸风车、彩带铃鼓、蕾丝折扇、夏日遮阳帽）

## 核心双人非对称玩法：提灯火花棒（Active Tool）× AI 同伴站位指挥（`[F]`）
- **主角主动动词**：左键 / `[Q]` / HUD 按钮挥动「提灯火花棒」（`onActiveToolUse` + `evaluateDirectionalCone`），朝准星方向释放定向祭典火花光弧，点燃太鼓共鸣、池面提灯、屋台天灯索与盆舞烟火冠。
- **AI 同伴协作**：按 `[F]`（`onCompanionCommand` + `CompanionWaypointRouter`）指挥 AI 同伴分阶段占位拉动摊位机括、举镜接住池面灯影、牵引天灯风索并登台领舞：
  1. **Beat 1 · 山脚太鼓开道**：`[F]` 指挥同伴稳住太鼓共鸣拉杆，主角用火花棒点燃 `exp_festival_taiko_drum`，奏响祭典序鼓并开启通往夜市二层的提灯结界。
  2. **Beat 2 · 捞金鱼池灯影与萤火虫桥**：`[F]` 指挥同伴在 `fest_goldfish_scoop_stall` 池畔举起灯影折光扇，主角点亮池面提灯，唤醒 `fauna_firefly_glow_swarm` 萤火光带。
  3. **Beat 3 · 套圈与屋台天灯齐放**：`[F]` 指挥同伴握住 `fest_ring_toss_booth` 与 `exp_festival_yatai_stall` 间的放飞风索，主角用火花棒点燃天灯环，成群祈愿天灯升空并解锁三层盆舞石阶。
  4. **Beat 4 · 盆舞高台盛夏烟火终章**：`[F]` 指挥同伴登上 `fest_wooden_bon_stage_6m` 领舞就位，主角点燃高台灯冠，绽放多层盛夏夜空烟火与祭典和弦。

## Godot 4.8 无损迁移与空间标尺
- 水平主网格 `2.0 m`，三层标准高差 `0.0 m → 3.0 m → 6.0 m`，主祭典山道净宽 `6.0 m`（远超 `2.0 m` 双人最小净宽）。
- 所有实体结构件均贴合 `terrainHeight(x, z)` 落地支撑；`fauna_firefly_glow_swarm` 显式标记 `floating: true` 与 `role: "effect"`。
