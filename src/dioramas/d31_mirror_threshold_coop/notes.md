# D31 · 镜廊折界协同（Mirror Threshold Co-op）

## 1. 设计目标与灵感来源（Atom 10 空间折叠）
- **核心灵感**：对应 `docs/DESIGN_INSPIRATIONS.md` 第 10 类玩法原子「空间折叠与非欧门廊（*Antichamber* / *Manifold Garden*）」与《双人成行 *It Takes Two*》非对称双人协作。
- **核心体验**：站在白色镜廊中央的同一扇立镜（`exp_dream_mirror_frame_portal`）前，**正面暖金框（+Z 侧）**穿透后折入**盛夏阳光衣帽间（Summer Wardrobe Atelier）**；绕到同一扇镜子的**背面冷青框（-Z 侧）**穿透后则折入**暮光梦境柱廊（Twilight Dream Colonnade）**。两侧翼区材质挂载了独立的局部裁剪平面（`THREE.Plane` + `renderer.localClippingEnabled = true`），绝不污染共享走廊与天空盒。

## 2. 非对称双人协作闭环
1. **正面穿镜（盛夏衣帽间）**：从 `+Z` 侧穿过主镜门正面，激活盛夏衣帽间可行走桥面与缎带攀爬点，关闭冲突的梦境体积。
2. **背面穿镜（暮光梦境柱廊）**：绕行至 `-Z` 侧穿过同一镜门背面，切换至暮光梦境柱廊，启用梦境柱廊云梯与上升气流，关闭盛夏冲突体积。
3. **`[Q]` 铰链旋镜 × `[F]` 同伴对侧配重**：按 `[Q]` 将立镜框平滑铰链旋转 90°，动态同步 `CollisionWorld` 左右立柱碰撞体并保持门洞中央可通行；按 `[F]` 通过准星指令派 AI 同伴穿过对侧镜面踩上配重踏板，降下折叠屏障并展开通往二层夹层的**镜面折叠天桥**。
4. **二层浮空门廊与天球仪终章**：登上二层夹层，穿过第二扇浮空镜门（`exp_dream_floating_doorway`）并与 AI 同伴协作共鸣中央天球仪（`exp_dream_celestial_orrery`），将盛夏与暮光双重空间定格共鸣。

## 3. 资产套件覆盖与 Godot 4.8 迁移笔记
- **100% 实测本地 Godot 资产**：无未登记 `custom_*` 资产，完整激活 `kit_g2_summer_wardrobe_display` 全部 **12/12** 件资产（并保持 `ward_arched_full_length_mirror` 为实体家具镜）及 `kit_exp_dream_landmarks` 全部 **10/10** 件资产。
- **工程复用**：复用 `src/engine/coop-mechanics.ts` 新增的 `DirectionalMirrorPortal`（带滞后防抖、门洞边界判定、动态旋转立柱碰撞体同步与单面局部裁剪平面生成），后续任何非欧门廊关卡均可零胶水直接复用。
