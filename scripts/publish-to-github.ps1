param(
  [string]$RepoName = "SummerMiracle-Diorama-Lab",
  [string]$Owner = "571242",
  [string]$Proxy = "http://127.0.0.1:7897"
)

$ErrorActionPreference = "Stop"
$env:HTTP_PROXY = $Proxy
$env:HTTPS_PROXY = $Proxy
$env:NODE_USE_ENV_PROXY = "1"

Write-Host "Checking GitHub CLI auth..."
gh auth status

Write-Host "Creating public repo $Owner/$RepoName and pushing main..."
gh repo create "$Owner/$RepoName" --public --source . --remote origin --push --description "Autonomous Web 3D Diorama & Gameplay Prototyping Lab for SummerMiracle"

Write-Host "Enabling GitHub Pages (workflow mode)..."
try {
  gh api -X POST "repos/$Owner/$RepoName/pages" -f build_type="workflow" | Out-Null
} catch {
  Write-Warning "Pages API returned warning (may already exist or need 10s propagation): $_"
}

$issues = @(
  @{ title = "[Master] 持续自由发明全新 3D 箱庭与原创玩法（无上限，拒绝换皮）"; body = "长期创意主线：基于 docs/DESIGN_INSPIRATIONS.md 持续在 src/dioramas/ 下发明全新玩法机制与独特氛围的 3D 箱庭；优先复用 public/assets/godot-kit-footprint.json 中 72 件本地真实尺寸积木并附带 blueprint.json，但效果优先不限素材——需补充新素材时放手用 custom_* 做出效果并同步登记进 blueprint.json -> requestedAssets 与 docs/ASSET_PRODUCTION_WISHLIST.md。" },
  @{ title = "[D03] 废弃海湾玻璃花房：光影折射 × 彩色棱镜唤醒生态"; body = "设计一座阳光与野花接管的玻璃植物园箱庭：玩家旋转三面彩色棱镜/反射镜，将太阳光引导至沉睡花坛，逐片触发植物绽放与环境音变化。" },
  @{ title = "[D04] 无人海滨度假半岛：潮汐涨落 × 缆车纵览 × 露台影院"; body = "设计高低错落的海滨半岛箱庭：可切换潮汐/时段，低潮时踏出隐藏礁石小径，登上山坡小缆车俯瞰全岛，并点亮黄昏露天影院。" },
  @{ title = "[D05] 积雨云空中庭院：水渠闸门 × 空中瀑布 × 回环捷径"; body = "设计积雨云托起的石拱桥空中庭院：控制多处水闸改变水流路径，激活水车升起浮石桥，刻意打磨「单向探索→打开捷径回到起点」的箱庭闭环。" },
  @{ title = "[D06] 潮汐旧电车海站：声音拼图 × 听觉导航箱庭"; body = "纯治愈低门槛玩法实验：在海边旧电车站各处采集海浪、蝉鸣、风铃、售票机、铁轨 5 种声音，带回站台混音台合成夏日记忆唤醒旧电车。" },
  @{ title = "[D07] 取景框海边小镇：《TOEM》式错位拍照解谜"; body = "把拍照模式升级为核心玩法：在海边小镇寻找特定透视点，将 AI 女主或远处地标拍进取景框对齐图案，照片直接化为实体桥梁或召唤小船。" },
  @{ title = "[D08] 旧书店与屋顶天文台：桌案微缩沙盘联动真实建筑"; body = "融合《米塔》式高密度室内交互与《Maquette》尺度联动：转动室内书桌上的微缩模型部件，窗外及屋顶的真实巨型建筑同步旋转拼接通路。" },
  @{ title = "[D09] 夏祭萤火虫神社阶梯：AI 同伴活人感与双人配合实验"; body = "专门深化 AI 女主活人感状态机：领路、停步回头催促、好奇逗猫/看绘马、走近歪头交流，并设计需要玩家与同伴协同点亮的萤火虫石灯笼阵。" },
  @{ title = "[D10] 记忆拼贴白色回廊：规则改写与 Meta 终章实验"; body = "极简纯白画廊里陈列微缩记忆展台，玩家自由组合记忆词条（天气/重力/色盘/音乐）实时改写整个空间的物理与氛围规则。" },
  @{ title = "[Wildcard] 自由创意挑战：跳出既定题材发明第 11+ 套惊艳玩法"; body = "完全不设题材限制（非欧门廊、物理链式玩具、声光节奏花园、自由摆放治愈沙盒均可），只要好玩、自测全通且有清晰复盘即可！" }
)

Write-Host "Seeding starter GitHub Issues..."
foreach ($item in $issues) {
  gh issue create --repo "$Owner/$RepoName" --title $item.title --body $item.body | Out-Null
}

Write-Host ""
Write-Host "Done! Next steps:"
Write-Host "1. Open https://github.com/$Owner/$RepoName/settings/actions -> enable 'Read and write permissions' and 'Allow GitHub Actions to create and approve pull requests'."
Write-Host "2. Connect $Owner/$RepoName in https://stitch.withgoogle.com/loop ."
