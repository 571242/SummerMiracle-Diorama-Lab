# D22 · 巨型沙盘机关盒（Macro-Micro Puzzle Box Co-op）

## 设计定位（Issue #46）
灵感取自《双人成行 It Takes Two》钟表/玩具屋章节与《Maquette》，作为仓库继 **D20 时停手电筒**、**D21 声呐回响** 之后的第三座旗舰非对称双人协作箱庭：
- **主角宏观视角（外部 6m 机关盒漫步）**：绕着海滨天文木盒行走，操作外部摇柄旋转外环/内环、推拉暗格抽屉、拨开屋顶天窗百叶、倾斜重力滑槽，像玩实体 3D 魔方一样重构盒内通道。
- **AI 女主微观视角（盒内走廊穿行）**：通过 Three.js `Object3D.attach` 挂载到动态父级刚体帧（`CompanionController.attachToFrame`），在旋转环与滑出抽屉移动时零漂移随行，保持直立姿态与朝向主角的视线追踪，并通过语音气泡实时报点。

## 4 拍双人协同流程（起 → 承 → 转 → 合）
1. **起 · 外环对齐**：主角旋转外部楼层环（`90° → 0°`），女主稳稳随环转动并呼喊刻度提示，使外环东门与抽屉通道对准。
2. **承 · 抽屉拉出与跨帧交接**：主角拉出 `2.0m` 暗格抽屉对齐门洞，按 `[F]` 指挥女主跨过对齐门洞进入抽屉工坊（`MacroMicroFrameGraph.handoffCompanion`）。
3. **转 · 天窗引光 × 内卡外转**：主角拨开屋顶天窗百叶（`45°`）照亮内部黄铜卡扣，按 `[F]` 让女主按住抽屉内卡扣；趁她按住卡扣解锁内环机械棘爪时，主角从外部旋转内环至 `180°` 完成“内卡外转”双人联动。
4. **合 · 重力滑槽递件 × 天文穹顶启幕**：主角倾斜重力滑槽（`25°`）将星核滚入内环入口，按 `[F]` 送女主进入内环装配 `obs_mechanical_star_projector`，6m 裂隙穹顶（`obs_slotted_dome_shell_6m`）缓缓对开，星图投影点亮海滨夜空。

## 引擎复用与 Godot 4.8 迁移性
- **引擎能力沉淀**：`CompanionController.attachToFrame / detachFromFrame / getAttachedFrame / getWorldPosition`（`src/engine/companion.ts`）与 `MacroMicroFrameGraph`（`src/engine/coop-mechanics.ts`）可供后续所有载具/机关盒/移动平台箱庭直接复用。
- **100% 复用本地实测资产**：`blueprint.json` 完整纳入 Issue #46 指定的全部 10 件本地 Godot 扩充资产，零自定义未登记资产、零意外悬空、外部通道净宽 `≥ 2.0m`。
