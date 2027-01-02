# D26 · 双层活版印刷与装帧工坊（Letterpress Printshop & Bookbindery）

## 设计目标与空间叙事
- **补全室内手工工坊目录**：在 `d26_letterpress_printshop` 槽位打造一座全封闭两层木梁砖墙活版印刷与装帧工坊（`interior` 标签室内场景），以温润的铜灯、天窗采光、铸铁滚筒印刷机与二层晾晒夹层构成高密度近景交互空间。
- **双层动线与无卡位尺度**：
  - 一层（`Y = 0.0 m`，`20 m × 20 m`）：中央为**铸铁滚筒印刷机（Iron Cylinder Press）**，西侧为**排字台（Composing Desk）**，东侧为**滚墨台（Ink-Roller Bench）**，西北侧为**橱窗装帧与展示台（Shopfront Display & Bookbindery）**。各功能区之间保留 `≥ 2.5 m` 双人并行净宽通道。
  - 东侧木梯（`X ∈ [6.6, 9.2]`，宽 `2.6 m`，`Z: 0.0 → -5.4`，`Y: 0.0 → 3.0 m`）直通北侧**二层晾晒夹层（Overhead Drying-Line Mezzanine，`Y = 3.0 m`，深 `4.4 m`）**，所有楼板、楼梯斜坡、夹层与四面围墙均已注册至 `CollisionWorld`。

## 核心玩法：连续摇柄套印 × 非对称双人装帧协同
1. **选版与锁版（Composing Desk + HUD `setCustomActions`）**：
   - 玩家可通过 HUD 快捷按钮或靠近排字台交互，自由切换 **木刻版画母题**（`Sunburst Harbor` / `Botanical Fern` / `Lighthouse Type`）、**活字版框**（`Broadsheet Serif` / `Woodtype Poster` / `Pocket Folio`）与 **专色油墨预设**（`Vermilion` / `Leaf Gold` / `Indigo`），锁版时触发 `SynthAudio` 机械咔嗒音效。
2. **连续按住 `[E]` 摇柄套印（`isInteractHeld` & `interactHoldSeconds`）**：
   - 按住 `[E]` 持续驱动铸铁滚筒与黄铜飞轮旋转、铅字版床往复送纸，依次完成 **Cyan（青）→ Magenta（品红）→ Yellow（黄）→ Spot Ink（专色）** 四次套色压印。
   - 每次压印实时重绘 Three.js `CanvasTexture` 活版打样纸（同时映射至印刷机检验台与橱窗展示画架），并在无 DOM 的 Node/Vitest 环境下自动安全降级。
3. **非对称 `[F]` 同伴指令协同（`registerCommandTarget`）**：
   - **滚墨台换辊（`d26_cmd_ink_bench`）**：瞄准东侧滚墨台按 `[F]`，AI 同伴前往更换并上墨下一色油墨辊，加速压印并联动油墨滚筒变色。
   - **二层晾晒滑轮张紧（`d26_cmd_pulley`）**：瞄准二层夹层滑轮按 `[F]`，AI 同伴沿东侧木梯登上 `Y = 3.0 m` 夹层拉紧高空晾晒绳滑轮，将湿印大张风干定色。
   - **橱窗装帧上架（`d26_cmd_bindery`）**：瞄准西北侧装帧台按 `[F]`，AI 同伴收集风干印张，装帧为精装画册摆上橱窗展示架并奏响 `playAwakenChord()`。

## 复用本地 Godot 4.8 扩充资产（零自定义清单）
全部 21 处蓝图摆放均来自 `public/assets/godot-expansion-footprint.json` 实测资产：
- 印刷纸张与书籍：`clutter_folded_newspapers_bundle`、`clutter_indoor_scattered_books`、`acc_hardcover_picture_book`、`exp_desk_stack_vintage_books`、`clutter_wicker_magazine_basket`
- 排字与工坊器物：`exp_desk_retro_typewriter`、`clutter_wooden_apple_crates`、`atelier_herbal_apothecary_chest`、`atelier_botanical_flower_press`、`atelier_origami_paper_rack`、`atelier_watercolor_wash_station`、`clutter_open_notebook_pen_cup`、`clutter_journal_washi_tape_set`、`clutter_laundry_clips_hangers`
- 建筑与陈列：`bookcafe_arched_storefront_6m`、`bookcafe_rolling_ladder_shelf`、`bookcafe_bay_window_bench`、`atelier_ceramic_display_shelf`、`exp_int_gramophone_stand`
