# D25 · 幕后光影皮影剧场（Shadow Puppet Theater Co-op）

## 1. 空间原型与三层封闭剧场布局
- **定位**：高密度室内非对称双人光影协作箱庭，补齐箱庭库室内（`interior`）与剧场舞台机关题材空白。
- **三层立体结构**（对齐 `2.0 m` 水平主网格与 `3.0 m` 垂直层高，全通道净宽 `>= 2.0 m`）：
  1. **主观众席与主舞台层（`Y = 0.0 m`）**：封闭声学墙体包裹观众席、台口聚光灯滑车、中央舞台地坑（光影桥跨区）与幕后皮影区。
  2. **幕后吊杆天桥层（`Y = +3.0 m`）**：经由西侧铸铁旋转梯（`bookcafe_iron_spiral_stair`）抵达，布设配重拉绳滑轮（`puz_bell_rope_pulley_post`）与二号高空聚光灯车。
  3. **观众席二层包厢（`Y = +3.0 m`）**：由西侧连廊与东侧阶梯连通，俯瞰主舞台与巨幅丝绒幕布的终局光影演出。
- **室内布光防穿帮**：通过 `applyAtmosphere('twilight', { practicalLights })` 配置带不透明背板（`backingPlane`）的有界暖光池，避免室内暖光穿透剧场墙体。

## 2. 非对称双人光影协作循环
1. **第一幕 · 主舞台聚光与皮影光影桥**：
   - 玩家使用 `[Q]` / 点击操控舞台台口聚光灯（`onActiveToolUse`）照射幕后剪影；
   - 准星对准皮影立架按 `[F]`（`registerCommandTarget`）指挥 AI 同伴旋转关节皮影与琥珀滤光片；
   - `evaluateDirectionalCone` 确认光束无遮挡穿过对齐剪影后，舞台地坑上方的 **3D 光影桥**实体化并激活 `CollisionWorld` 可行走碰撞体，播放 `SynthAudio.playChime`。
2. **第二幕 · 吊杆天桥配重拉绳除遮挡**：
   - 幕后实心景片初始遮挡二号高空聚光灯射线（由 `createMeshOcclusionChecker` 实时判定）；
   - 玩家登上 `+3.0 m` 吊杆天桥，通过 `[Q]` 或 `[E]` 拉动配重拉绳滑轮，将景片吊升入吊杆井，解除光线遮挡。
3. **第三幕 · 滤光幕移位与双光束大幕终局**：
   - 玩家指挥同伴按 `[F]` 调整下层舞台彩色滤光屏，使两路聚光灯通过 `evaluateMultiCone` 同时在透光幕汇聚；
   - 最终剪影对齐后，酒红丝绒大幕缓缓升起并触发 `SynthAudio.playAwakenChord()` 终局合鸣。

## 3. 资产复用与 Godot 4.8 迁移对齐
- 核心环境与机关件优先复用 `public/assets/godot-expansion-footprint.json` 实测资产：`exp_int_hanging_pendant_lamps`、`bookcafe_iron_spiral_stair`、`obs_curved_balcony_rail_4m`、`puz_bell_rope_pulley_post`、`ward_folding_lace_privacy_screen`、`mus_cozy_acoustic_wall_panels`、`exp_int_cozy_sofa_loveseat`、`exp_int_gramophone_stand`、`obs_celestial_zodiac_floor_4m`。
- 5 件独创舞台光影机制（`custom_theater_spotlight_carriage`、`custom_shadow_puppet_stand`、`custom_theater_scenic_flat`、`custom_shadow_projection_bridge`、`custom_theater_velvet_scrim`）均已登记于 `blueprint.json -> requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md`。
