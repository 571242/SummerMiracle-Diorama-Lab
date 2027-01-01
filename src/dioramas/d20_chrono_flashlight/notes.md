# D20 · 时停手电筒灯塔（Chrono-Flashlight Co-op）

## 1. 核心非对称双人玩法
- **主角主动动词（时停手电筒 `[Q]` / 鼠标左键 / HUD 开关）**：投射可见的琥珀/青金方向光锥，基于共享 `evaluateDirectionalCone` / `evaluateMultiCone` 算法实时检测遮挡与命中。凡落入无遮挡光锥内的动态机关即刻冻结时间，显现琥珀金线框光晕与悬浮停滞微粒。
- **AI 同伴互补动词（`[F]` 准星指派 / HUD 按钮）**：由共享 `CompanionWaypointRouter` 驱动多航点冲刺穿越、定格摆锤接力、凝固瀑布攀登与中央棱镜举镜分光。若主角在同伴穿越中途过早松开时停，同伴会惊呼并安全回撤到最近稳固平台（零挫败防卡死）。

## 2. 起 → 承 → 转 → 合 4 段递进
1. **起 · 潮汐压合石门**：等周期开合的海岸闸门升至高位时照停定格，按 `[F]` 派同伴穿门拉下内侧锁定栓。
2. **承 · 钟摆断崖节奏接力**：横跨 12m 海崖裂谷——照停南侧高点钟摆 → `[F]` 同伴跃上 → 解冻让钟摆荡至北侧高点 → 再次照停让同伴登岸并放下木栈桥。
3. **转 · 凝固瀑布成冰桥**：用时停手电筒将东侧动态瀑布凝结成可承重琥珀时间阶梯，派同伴登顶扳动配重机关开启三层圣所阶梯。
4. **合 · 棱镜分光双时停**：派同伴站上中央折射台举起棱镜，主角将光锥照向棱镜，光束一分为二同时定格相距 14m 的左右双闸，唤醒灯塔菲涅耳信标与海面极光合鸣。

## 3. 资产对齐与 Godot 4.8 迁移说明
- 主体地形、码头、废墟拱桥、灯塔画廊与菲涅耳灯座均直接复用 `public/assets/godot-expansion-footprint.json` 真实 `semanticId`。
- 仅 4 件时停专属动态机关（`custom_chrono_pendulum_bridge`、`custom_chrono_waterfall_stair`、`custom_chrono_prism_stand`、`custom_chrono_dual_gate`）登记在 `requestedAssets` 与 `docs/ASSET_PRODUCTION_WISHLIST.md`。
