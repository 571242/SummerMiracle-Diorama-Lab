# D33 · 海岸猫岛群栖协奏（Coastal Cat Island Herding Co-op）

## 设计假设与目标
在 `d01`–`d24` 既有箱庭中，动物与治愈小物仅作为静态摆件存在，缺乏可交互的自主动物引导（Fauna Herding）与食物安抚协作闭环。`d33_coastal_cat_island_coop` 依托共享引擎模块 `src/engine/fauna-herding.ts`（`FaunaAgentController` / `FaunaHerdingEngine`）与 `SonarWaveEmitter`、`CrosshairCommandController`、`CompanionWaypointRouter`，打造三段式海岸猫岛双人协同循环，并一次性盘活 38 件此前未启用的本地 Godot 4.8 扩充资产。

## 共享引擎能力（`src/engine/fauna-herding.ts`）
- **确定性六态机**：`idle` → `alert` → `attracted` → `coaxed` → `startled` → `settled`，完全基于固定步长 `dt` 演算，无随机抖动，保证无头自测与自动化回归稳定。
- **声呐音高分频响应**：接入 `SonarWaveEmitter`，不同音高（`low` 低音唤猫、`mid` 中音唤犬兔、`high` 高音惊飞海岸栖鸟）驱动不同动物的趋近或惊飞行为。
- **地形贴地与木栅门碰撞**：实时采样 `terrainHeight(x, z)` 与行走边界约束；木栅门闭合时阻挡动物穿模，同伴扶开门扉后顺畅通行。
- **同伴食物安抚与惊鸟掉落**：害羞动物（柯基、柴犬、垂耳兔、松鼠）需同伴在野餐垫展示手持点心（`acc_wicker_picnic_basket`、`acc_strawberry_glazed_donut`）进入 `coaxed` 并安定；栖息海鸟被高音惊飞后沿抛物线弧线飞往灯塔高栖点并掉落可收集纪念物。

## 三段式双人协同流程
1. **Beat 1 · 潮池码头唤猫过栅门**：
   - 初始状态下花架木栅门关闭，潮池三只小猫（橘猫、奶牛猫、白猫）会被阻挡在门外。
   - 玩家瞄准花架门把手按 `[F]` 派遣 AI 同伴前往扶开木栅门，随后切换至 **低音 (`low`)** 按 `[Q]` 轻摇风铃，引导三只小猫穿过花架门安睡在暖阳猫窝垫上。
2. **Beat 2 · 阳光小巷点心安抚犬兔**：
   - 玩家瞄准阳光小巷的点心安抚垫按 `[F]`，AI 同伴就位并举起野餐篮与草莓甜甜圈点心。
   - 切换至 **中音 (`mid`)** 按 `[Q]` 唤来害羞的柯基、柴犬、垂耳兔与小松鼠，在点心香气安抚下全部安定（`settled`）。
3. **Beat 3 · 灯塔栖鸟惊飞与纪念物收集**：
   - 登上北侧灯塔野餐露台，切换至 **高音 (`high`)** 按 `[Q]` 惊飞栖息的海鸥、麻雀群与翠鸟。
   - 飞鸟掠向灯塔新栖木并落下三件海岸纪念物（丝带铃铛耳夹、贝壳珍珠脚链、漂流瓶信笺），玩家逐一瞄准纪念物按 `[F]`，指挥 AI 同伴拾取并送入编织毛线篮，完成《猫岛纪事》。

## 盘活本地 Godot 4.8 扩充套件（38 件此前未使用资产）
- **`kit_fauna_pets_birds`（10 件）**：`fauna_cat_orange_nap`、`fauna_cat_tuxedo_stretch`、`fauna_cat_white_window_loaf`、`fauna_corgi_dog_sit`、`fauna_shiba_dog_rest`、`fauna_lop_bunny_grass`、`fauna_squirrel_acorn`、`fauna_seagull_perched`、`fauna_sparrow_trio`、`fauna_kingfisher_perched`。
- **`kit_exp_cozy_props`（8 件）**：`exp_cozy_cat_nap_cushion`、`exp_cozy_picnic_set`、`exp_cozy_coffee_cart`、`exp_cozy_flower_wagon`、`exp_cozy_hammock_stand`、`exp_cozy_polaroid_board`、`exp_cozy_seaside_lighthouse_mini`、`exp_cozy_vinyl_player`。
- **`kit_g2_cozy_minigames_props`（6 件）**：`cozy_kalimba_thumb_piano`、`cozy_knitting_yarn_basket`、`cozy_glass_dome_terrarium`、`cozy_wax_seal_letter_desk`、`cozy_vintage_rotary_phone_cream`、`cozy_tarot_card_spread`。
- **6 套此前 0% 使用的 `kit_character_acc_*` 套件（14 件）**：
  - `kit_character_acc_handheld_treats_p2`：`acc_wicker_picnic_basket`、`acc_strawberry_glazed_donut`、`acc_iced_latte_tumbler_sleeve`
  - `kit_character_acc_hair_audio_p2`：`acc_ear_clip_ribbon_bell_pair`、`acc_cat_ear_wireless_headset`
  - `kit_character_acc_leg_waist_p2`：`acc_seashell_pearl_anklet`、`acc_golden_bell_ribbon_anklet`
  - `kit_character_accessories_seasonal`：`acc_glass_bottle_letter`、`acc_plush_cat_tote`、`acc_polaroid_instant_cam`
  - `kit_character_accessories_head`：`acc_summer_straw_hat`、`acc_flower_crown`
  - `kit_character_accessories_body`：`acc_woven_summer_bag`、`acc_mini_bouquet_wildflower`

## Godot 4.8 空间对齐与无损迁移
- 水平主网格 `2.0 m`，中央主通道净宽 `>= 4.0 m`，南中平台 `Y = 0.0 m` 经 `4.0 m` 缓坡连至北侧灯塔野餐露台 `Y = 2.0 m`。
- 100% 采用真实本地 Godot 资产 `semanticId`，零未登记 `custom_*`，零意外悬空。
