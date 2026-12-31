# D14 细雨运河与单级石砌船闸（Rain Canal Locks）

## 1. 设计目标与工程复用
- **引擎能力沉淀**：提炼纯数学、零 WebGL 依赖的水力学核心 `src/engine/hydrology.ts`，统一提供：
  - `computeHeadDifference` / `canOpenMiterGate` / `isMiterGatePressureLocked`：静水压头差与人字闸门受压自锁判定；
  - `createHydrologyChamber`：单级船闸水位积分（含闸门敞开时的水力连通与闭闸后的 Torricelli 开方流量曲线）；
  - `stepBuoyantBody`：弹簧阻尼浮力求解（垂荡 heave、纵摇 pitch、横摇 roll 有界稳定，支持船闸充水湍流与划桨姿态）。
- **引擎特性首采**：首次在箱庭中端到端接入 `ctx.attachToVehicle()` / `ctx.detachFromVehicle()`（登船/离船）、`companion.commandHold()`（同伴守持上游输水闸阀）、以及 `CollisionWorld` 动态闸门阻挡体（开闸放行、闭闸阻挡）。

## 2. 真实人字闸门原理（Miter Gate Mechanics）
参考大英百科全书人字闸门（Miter Gates）力学结构与 Sketchplanations 运河船闸循环：
1. 上下游两对双叶木铁闸门均呈 **V 形尖端指向上游（`-Z`）**。
2. 当闸门两侧水位差 `|headA - headB| > 0.08m` 时，上游高水位静水压力将两扇门叶紧紧压向中缝并传递至两侧石砌闸墙，**机械结构天然自锁、无法强行推开**。
3. 必须先驶入闸室并关闭下游人字闸门，再由 AI 同伴持续开启上游拱形输水涵洞手轮（`commandHold`），待闸室水位由 `0.2m` 涌升齐平至上游 `3.0m` 后，上游人字闸门解锁放行。

## 3. 起承转合（Kishotenketsu）四步节奏
- **起（Ki）**：在阴雨海滨冷光与闸守小屋暖窗光影下，漫步石砌码头并登上手划木舟（`attachToVehicle`）。
- **承（Sho）**：驾驶木舟驶入石砌单级船闸室，关闭下游人字闸门（此时尝试开启上游闸门会因 2.8m 水位差受压自锁）。
- **转（Ten）**：指派 AI 同伴通过 `commandHold` 守住西岸上游闸阀手轮，拱形涵洞涌出白沫水流，闸室水位抬升并托举浮力木舟上升 2.8 米。
- **合（Ketsu）**：上游人字闸门解锁敞开，划船驶入上游集市港池并点亮北端港湾航标灯塔。

## 4. 空间尺规与 Godot 4.8 迁移对齐
- 坐标系严格遵循 `1 unit = 1m`、`Y-up`、正北 `-Z`，主网格 `2.0m`、纤道净宽 `>= 3.0m`（高于 `2.0m` 底线）。
- 4 件新增自定义资产（`custom_miter_lock_gate`、`custom_sluice_paddle_wheel`、`custom_wooden_canal_skiff`、`custom_canal_rain_sheet`）已同步登记至 `blueprint.json -> requestedAssets` 与根目录 `docs/ASSET_PRODUCTION_WISHLIST.md`。
