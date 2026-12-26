# 美术素材来源与许可（ART_CREDITS）

游戏内所有角色、障碍、道具、地形、熔岩与背景都是随仓库提交的本地 PNG，来自两份 Kenney 的 CC0 1.0 资产包。运行时不请求外网图片。许可原文保留在 [`docs/licenses/`](docs/licenses/)；包内原文将平台包署名为 “Platformer Art Complete Pack by Kenney Vleugels (www.kenney.nl)”。

## 许可与原作者

- 作者：Kenney Vleugels（Kenney，<https://www.kenney.nl>）
- 许可：Creative Commons Zero（CC0 1.0 Universal），<https://creativecommons.org/publicdomain/zero/1.0/>；可个人与商用，署名非强制，本项目仍在此完整署名。
- 资产页（Platformer Art Deluxe）：<https://kenney.nl/assets/platformer-art-deluxe>
- 资产页（Background Elements，仓库目录名 `background-elements-redux`）：<https://kenney.nl/assets/background-elements-redux>
- 许可原文：[`kenney-platformer-art-deluxe.txt`](docs/licenses/kenney-platformer-art-deluxe.txt)、[`kenney-background-elements-redux.txt`](docs/licenses/kenney-background-elements-redux.txt)

## 运行时文件对照

下表路径均相对仓库根目录。除最后两行紫色蜗牛外，全部是原包 PNG 的逐字节复制；文件名改用 ASCII 以便构建与审阅。原文件位于素材包内的对应相对路径，尺寸为原图 PNG 尺寸。

| 运行时文件（`src/art/assets/`） | 原包内文件 | 尺寸 | 用途 |
| --- | --- | ---: | --- |
| `bg_meadow.png` | `background-elements-redux/Backgrounds/backgroundColorGrass.png` | 1024×1024 | 晴空、云、青绿树林与草甸远景底图 |
| `cloud1.png` / `cloud2.png` / `cloud3.png` | `background-elements-redux/PNG/Default/cloud1.png` / `cloud3.png` / `cloud5.png` | 203×121 / 216×139 / 203×121 | 低速视差漂移的 PNG 云层 |
| `grass_mid.png` | `platformer-art-deluxe/Base pack/Tiles/grassMid.png` | 70×70 | 草皮顶层填充（重复 pattern） |
| `grass_left.png` / `grass_right.png` | `platformer-art-deluxe/Base pack/Tiles/grassLeft.png` / `grassRight.png` | 70×70 | 坑口右岸 / 左岸的圆角草皮边缘 |
| `grass_fill.png` | `platformer-art-deluxe/Base pack/Tiles/grassCenter.png` | 70×70 | 表土之下的土壤层 |
| `lava_top.png` | `platformer-art-deluxe/Base pack/Tiles/liquidLavaTop_mid.png` | 70×70 | 深坑亮橙熔岩的波面顶层 |
| `lava_flow.png` | `platformer-art-deluxe/Base pack/Tiles/liquidLava.png` | 70×70 | 波面后方的亮橙熔岩流 |
| `chain.png` | `platformer-art-deluxe/Base pack/Items/chain.png` | 70×70 | 高障碍的竖向铁链链节 |
| `weight_chained.png` | `platformer-art-deluxe/Base pack/Items/weightChained.png` | 70×70 | 高障碍底部的铁链吊重 |
| `shroom_tall_red.png` | `platformer-art-deluxe/Mushroom expansion/PNG/tallShroom_red.png` | 70×70 | 低障碍的大型红橙蘑菇 |
| `shroom_tiny_red.png` | `platformer-art-deluxe/Mushroom expansion/PNG/tinyShroom_red.png` | 70×70 | 低障碍前景的小红菇 |
| `hero_walk01.png` … `hero_walk11.png` | `platformer-art-deluxe/Base pack/Player/p3_walk/PNG/p3_walk01.png` … `p3_walk11.png` | 72×97（11 帧） | 粉/珊瑚外星主角的 11 帧行走循环 |
| `hero_jump.png` | `platformer-art-deluxe/Base pack/Player/p3_jump.png` | 67×94 | 腾空（一段与二段跳） |
| `hero_duck.png` | `platformer-art-deluxe/Base pack/Player/p3_duck.png` | 69×71 | 下蹲 |
| `hero_hurt.png` | `platformer-art-deluxe/Base pack/Player/p3_hurt.png` | 69×92 | 受击恢复 / 完全失速表情 |
| `plant.png` | `platformer-art-deluxe/Base pack/Items/plant.png` | 70×70 | 地面草叶装饰 |
| `plant_purple.png` | `platformer-art-deluxe/Base pack/Items/plantPurple.png` | 70×70 | 地面紫花装饰 |
| `bush.png` | `background-elements-redux/PNG/Default/bush1.png` | 120×60 | 地面矮灌木装饰 |
| `snowball_big.png` | `platformer-art-deluxe/Ice expansion/Tiles/snowBallBig.png` | 70×70 | 蓝色减速道具本体与自动投掷飞行图标 |
| `fireball.png` | `platformer-art-deluxe/Base pack/Items/fireball.png` | 70×70 | 橙色击退道具本体与自动投掷飞行图标 |
| `snail.png` | `platformer-art-deluxe/Extra animations and enemies/Enemy sprites/snail.png` | 55×40 | 死亡蜗牛帧 A（**派生**，见下） |
| `snail_walk.png` | `platformer-art-deluxe/Extra animations and enemies/Enemy sprites/snail_walk.png` | 60×40 | 死亡蜗牛帧 B（**派生**，见下） |

## 派生改动

仅两张蜗牛图经过调色，其余 33 张运行时 PNG 与原包逐字节相同。

- 源文件：`platformer-art-deluxe/Extra animations and enemies/Enemy sprites/snail.png` 与 `snail_walk.png`（Kenney，CC0）。
- 目标文件：`src/art/assets/snail.png`、`src/art/assets/snail_walk.png`，保持原尺寸、原透明通道，不缩放。
- 方法：用 Pillow 逐像素读取 RGB→HSV；只对粉色壳像素（色相 0.72–0.95 且饱和度 > 0.12）把色相向紫色旋转 −35°，黄色身体与其余像素保持不变。`snail.png` 改动 1261 个像素（SHA-256 `04be8a91…71c67`）；`snail_walk.png` 改动 1263 个像素（SHA-256 `433b5e32…d0fae`）。
- 目的：原型 B 中的紫壳蜗牛与粉色主角一眼分开，正式版沿用该派生；主角保持原色不动。
- 重建方法：从上述原包文件按同一规则重跑 HSV 色相旋转即可；原包不在仓库中，仓库只保留派生成品。

## 代码绘制而非素材的部分

渲染器仅用 Canvas 2D 代码绘制效果层与 UI：天空暖阳与薄雾、坑沿暖光、熔岩火星与热浪、接触阴影、主角起跳弧线 / 蓄力箭头 / 二段跳旋转与涟漪、受击与完全失速的拖痕 / 破碎光环、击退冲击环与后坐箭头、减速冰蓝光环与霜晶、成长宽限的半透明灌色与虚线框、拾取物的柔光 / 虚线环 / 星屑、自动投掷的拖尾与拾取涟漪、离屏氛围的暖金边缘与暗角、被追上时的暖色氛围。这些只依赖公开快照，不构成碰撞实体。DOM 的 HUD、按钮、卡片与键盘帽由 `src/styles.css` 绘制。

模型对照与渲染边界见 [ADR 0034](docs/adr/0034-meadow-art-direction.md)。
