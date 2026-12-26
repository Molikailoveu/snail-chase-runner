# 调参表（可调）

以下为现行可调初值表。它们是可调的初值，不是不可更改的架构约束；结构规则以 `GLOSSARY.md` 和 `docs/adr/` 为准，现行规则修订见 ADR 0030–0033，早先的 spec 与 tickets 仅是首版历史。原型试玩或调整平衡后可直接更新本文件的数值，并同步 `src/gameData.ts` 与受影响的测试。

除特别说明外，距离单位为米（m），时间单位为秒（s），速度单位为 m/s，加速度单位为 m/s²。

## 每局起点与难度档位

- 初始追逐距离：6.0 m。
- 按累计前进距离升档，阈值如下；达到 900 m 后保持第 5 档。

| 难度档位 | 进入档位的累计距离 | 主角常态速度 | 死亡蜗牛常态速度 | 障碍出现频率相对第 1 档 | 障碍组平均间隔 | 每模板障碍组数 |
|---|---:|---:|---:|---:|---:|---:|
| 第 1 档 | 0 m | 8.0 m/s | 7.0 m/s | 1.0 | 2.0000 s | 5 |
| 第 2 档 | 150 m | 8.8 m/s | 7.8 m/s | 1.3413 | 1.4911 s | 7 |
| 第 3 档 | 350 m | 9.6 m/s | 8.6 m/s | 1.7016 | 1.1753 s | 9 |
| 第 4 档 | 600 m | 10.4 m/s | 9.4 m/s | 2.0952 | 0.9545 s | 11 |
| 第 5 档 | 900 m | 11.2 m/s | 10.2 m/s | 2.5302 | 0.7904 s | 13 |

每升一档，主角与蜗牛的常态速度都增加 0.8 m/s，常态速度差保持 1.0 m/s；跳跃、恢复与道具效果不随档位改变。障碍出现频率不再沿用首版的逐档固定倍率递推，而由档位表直接给定：`obstacleFrequency = 2 / obstacleGroupIntervalSeconds`（相对第 1 档）。`obstacleGroupIntervalSeconds` 是平均定义：模板长度 ÷（每模板组数 × 该档主角常态速度）；它衡量整体密度，与模板内的实际起点间距略有差别，不要混写。

### 模板实际起点间距

各档模板内的障碍组起点等距；下表是相邻两组最左成员的起点间距（m），以及按该档主角常态速度换算的时间（s），不是上表的平均组间隔。

| 难度档位 | 模板 | 每模板组数 | 实际起点间距 | 常态速度下时间 |
|---|---|---:|---:|---:|
| 第 1 档 | gauntlet | 5 | 16.4000 m | 2.0500 s |
| 第 1 档 | weave | 5 | 16.4000 m | 2.0500 s |
| 第 2 档 | gauntlet | 7 | 12.8387 m | 1.4589 s |
| 第 2 档 | weave | 7 | 12.4133 m | 1.4106 s |
| 第 3 档 | gauntlet | 9 | 10.6490 m | 1.1093 s |
| 第 3 档 | weave | 9 | 10.5050 m | 1.0943 s |
| 第 4 档 | gauntlet | 11 | 9.2272 m | 0.8872 s |
| 第 4 档 | weave | 11 | 9.3680 m | 0.9008 s |
| 第 5 档 | gauntlet | 13 | 7.9793 m | 0.7124 s |
| 第 5 档 | weave | 13 | 7.9233 m | 0.7074 s |

每一档最慢的实际起点间距都小于上一档最快的间距，实际反应时间严格递减。本次调整重排 T2–T5 模板并增加组数；各模板的长度与每模板 1 个道具的数量保持不变。

## 障碍密度与道具供给

- “一组障碍”是一堵连续可见的障碍墙（同组内相互搭接的高处或低处成员）或一个深坑；“一堵墙”就是一个受击单位，整组只结算一次受击，不因内部成员数量多而多扣速（见 `GLOSSARY.md` 的“障碍墙”和 ADR 0030）。
- 本版通过增加高档每模板的障碍组数提高密度：第 1–5 档每模板为 5、7、9、11、13 组，组起点在模板内等距，实际间距与换算时间见上表。第 1 档平均组间隔 2.0 s；第 2–5 档的平均间隔依次为 1.4911、1.1753、0.9545、0.7904 s，对应相对频率 1.3413、1.7016、2.0952、2.5302。首版逐档固定倍率的递推已不再适用。
- 道具出现频率不随难度档位变化：每档 2 条模板，每条模板恰有 1 个道具，平均约每 10 秒遇到 1 个；增加障碍组数不改模板长度与道具供给。
- 两类道具的数量均衡：每档模板池减速与击退各 1 个（全库各 5 个，各约 50%）；具体位置由赛道模板安排。
- 每档模板池均覆盖低处障碍、高处障碍与深坑；每条模板以及任意有序模板对（含同模板重复）的拼接均可由公开输入脚本无伤通过。

## 障碍减速与自动恢复

- 固定恢复加速度：8.0 m/s²。
- 普通障碍减速每次从当前速度扣减 4.0 m/s；正数下限为 1.0 m/s。
- 完全失速时速度直接降为 0，仍按 8.0 m/s² 自动回升。
- 按这些初值，第 1 档从常态 8.0 m/s 受一次普通撞击后降到 4.0 m/s，约 0.5 秒恢复到常态；从 0 开始完全失速恢复约 1.0 秒回到 8.0 m/s。
- 同一堵障碍墙的一次连续接触只结算一次受击，内部成员的搭接不重复扣速；只有独立受击（另一堵可见障碍墙或新的深坑接触）才可能触发完全失速。

## 离屏追赶

以下为当前可调初值；结构规则见 `GLOSSARY.md` 的“离屏追赶”和 ADR 0033（触发条件沿用 ADR 0031）。

- 数据字段：
  - `gameData.snail.offscreenCatchUpRatio = 0.5`；`GameSessionConfig.offscreenCatchUpRatio` 可覆写，必须为有限数且位于 `[0, 1]`，`0` 表示关闭。
  - `gameData.snail.offscreenCatchUpMinChaseDistance = 6.4`（m，中心到中心）；`GameSessionConfig.offscreenCatchUpMinChaseDistance` 可覆写为有限且非负的数。6.4 m 是当前 16 m 视野、主角位于宽度 0.4 处时主角中心到镜头左缘的距离：初始宽度 1.08 m 的蜗牛保持这个中心差距时中心恰在左缘，约半个身体可见。它是可调初值，不是“到主角表面距离”。
  - `gameData.snail.offscreenCatchUpDurationSeconds = 0.5`；`GameSessionConfig.offscreenCatchUpDurationSeconds` 可覆写为有限、`> 0` 且 `≤ 5` 的数；`durationSteps = max(1, round(duration / fixedStep))`，默认 `0.5 s` 即 30 个固定步。
- 触发时机与位置：每次障碍受击或掉坑的 `applyHit()` 之后，仅当 `speedAfter < speedBefore`（速度实际下降）才判断。判定发生在该固定步正常位移完成后，按当前快照（含正在进行的既有追赶已推进的部分）判断：整只蜗牛闭 AABB 右缘不超过此时镜头左缘，即 `snailHitbox.right <= cameraX`，`cameraX = player.x − 16 × 0.4`；不采用连续碰撞的 enter 子步插值位置或上一帧旧快照。蜗牛有任何部分在画面内或在前方时不触发。普通障碍减速、恢复中再次受击造成的完全失速、完全失速后的后续实际扣减、掉坑的实际减速均可触发；速度未变的受击（如 `1→1`）不触发。道具令蜗牛减速或玩家正常移动不触发。
- 目标与权益：设当前实际中心到中心差距为 `chaseDistanceBefore = player.x − snail.x`，仍在途的追赶待交付量为 `pendingRemaining = max(0, totalDistance − appliedDistance)`（没有活动动画时为 0），`projectedGap = chaseDistanceBefore − pendingRemaining`，`targetGap = max(minChaseDistance, projectedGap × (1 − ratio))`。仅当 `targetGap < projectedGap` 才新增权益、启动或重定动画并发出事件：本次新增 `plannedDistanceClosed = projectedGap − targetGap`，总待交付 `totalPendingDistance = chaseDistanceBefore − targetGap = pendingRemaining + plannedDistanceClosed`，目标世界坐标 `snailXTarget = player.x − targetGap`。否则不发事件、不改既有动画；已有权益继续交付。由此旧动画未交付量不会被重复计入比例，也不会丢失。
- 同一步多次受击与重定：每次独立实际减速受击按更新后的状态逐次结算。同一步多次可各自新增权益并累计到总待交付量；动画中途再次受击时，从当前真实 `snail.x` 保留未交付量，重算 `projectedGap`、目标与新增权益并重启完整计时（`elapsedSteps = 0`、`appliedDistance = 0`）；若目标已受保底限制而不再小于 `projectedGap`，不新增权益也不重复发事件。例：无在途追赶、实际差距 20 m、比例 0.5、保底 6.4 m 时目标 10 m、计划 10 m；实际差距 10 m 时目标 6.4 m、计划 3.6 m。动画中途实际差距 50 m、原计划尚余 25 m 时再次命中，`projectedGap = 25 m`，目标 12.5 m，本次新增 12.5 m，总待交付 37.5 m。
- 动画与真实移动：启动步蜗牛位置不跳变，快照 `catchUp` 为 `active=true, elapsedSteps=0, progress=0`。此后每个运行中的固定步，在阶段 2 完成普通 `snailSpeed` 位移后推进动画：`elapsedSteps = min(durationSteps, elapsedSteps + 1)`，`progress = elapsedSteps / durationSteps`，缓动 `eased = progress² × (3 − 2 × progress)`，该步计划增量 `max(0, totalDistance × eased − appliedDistance)`；再以当时普通位移后的 `extraRoom = max(0, player.x − minChaseDistance − snail.x)` 钳制实际增量，`snail.x` 与 `appliedDistance` 只增加真正交付的部分。普通蜗牛移动、减速/击退、成长宽限、受击、计分与档位照旧；核心碰撞扫掠读取包含追赶位移后的真实位置。
- 保底边界：保底只钳制本次追赶的额外位移，不冻结普通追击；因此普通移动或主角减速恢复仍可能让实际追逐距离自行低于 6.4 m。默认配置下（比例 0.5，保底 6.4 m），额外追赶不会把蜗牛带入接触范围；即使比例设为 `1`，目标仍受 `max(6.4, …)` 保护。只有另行覆写更低的保底时，额外追赶才可能进入接触范围；是否结束本局始终只看实际碰撞箱接触。`ratio = 0`、实际差距非正或 `targetGap >= projectedGap` 时，本次受击不启动或重定动画、不新增权益也不发事件（已有动画照常交付）。
- 公开快照：`GameSnapshot.snail.catchUp` 为 `null`（无动画）或 `SnailCatchUpSnapshot`：`active`、`elapsedSteps`、`durationSteps`、`progress`（线性步数进度，位移用 smoothstep）、`chaseDistanceAtStart`、`targetChaseDistance`、`minChaseDistance`、`plannedDistance`（本次重定后的全部待交付额外位移）、`appliedDistance`（已交付的额外位移，可能因保底钳制低于计划）。完成帧保留 `active=false, elapsedSteps=durationSteps, progress=1` 一帧，下一个运行中的固定步清为 `null`；被追上时保留冻结帧。快照与事件均冻结且确定。
- 公开事件：仍名为 `snailCatchUpApplied`，含义是启动或重定而不是到达完成。除原有 `step`、`x`、`y`、`source`（`obstacleHit`/`pitFell`）、`obstacleId`、`obstacleKind`、`templateId`、`templateIndex`、`ratio`、`chaseDistanceBefore`、`snailXBefore` 外，新增 `projectedChaseDistanceBefore`、`targetChaseDistance`、`plannedDistanceClosed`、`totalPendingDistance`、`durationSteps`、`minChaseDistance`、`snailXTarget`；不再携带即时到达结果字段。`snailXTarget` 是本次总待交付额外位移全部兑现后的计划世界坐标（不含之后普通移动）。
- 可观察反馈：约 0.5 s 的真实冲刺配合 `snailCatchUpApplied` 的约 0.48 s 上升音与噪声扫频；渲染器只读 `snail.catchUp` 快照，绘制左缘气流带、向右速度线、方向箭头和蜗牛身后的渐隐尾流/残影，随进度淡出。沿用事件音效音量，不新增可见 HUD 文本或独立音量滑杆。

## 跳跃与下蹲

- 重力：32 m/s²。
- 下蹲固定时长：0.60 s。
- 第一段跳：按压跳跃键 0.08–0.35 s 连续控制弧线。以第 1 档常态速度 8.0 m/s 计，最高点约 1.2–3.0 m，完整弧线横向距离约 4.4–6.9 m；横向距离随当前前进速度自然缩放。
- 二段跳：不随按压时长变化，固定从触发点再上升约 1.0 m；相对触发高度的弧线约 0.50 s。以第 1 档常态速度计，横向距离约 4.0 m；横向距离随当前前进速度自然缩放。

## 减速道具

- 命中后，死亡蜗牛在 1.5 秒内以“所在档位常态速度 − 3.5 m/s”的速度前进。
- 第 1 档从 7.0 m/s 降到 3.5 m/s；第 5 档从 10.2 m/s 降到 6.7 m/s；减速量不随档位变化。
- 减速期间再次命中只把剩余时长刷新为完整 1.5 秒，不叠加减速幅度；效果结束后恢复该档的常态速度。

## 击退道具

- 全额击退距离：4.0 m。
- 连击窗口：1.2 s，以上一次命中时刻为起点；窗口内再次命中就进入下一档。
- 每档递减 1.0 m，最低保底 1.0 m；连续命中依次为 4.0 → 3.0 → 2.0 → 1.0 → 1.0 … m。
- 距上次命中超过 1.2 s 时，下次命中恢复全额 4.0 m。

## 蜗牛成长与免死宽限

- 初始体型高度：游戏画面高度的 10%；宽度与碰撞箱按可见身体等比缩放。
- 每次任意道具命中：高度增加 10 个百分点（即 +10% 画面高度）；达到 100% 后封顶，第 9 次命中后满高，之后道具不再让体型增大。
- 成长立即生效。每次成长新增长出的碰撞区域在 0.5 s 内不参与结束判定；原有碰撞箱若接触主角仍立即结束。
- 0.5 s 宽限结束时，若主角仍与完整的成长后碰撞箱重叠，立即结束本局；此后全部按完整碰撞箱判定。
- 新一局从 10% 初始高度重新开始。

## 计分与显示

- 1 m 向前推进距离 = 1 分。
- 只计完整米数并向下取整，例如累计 12.7 m 记 12 分；本局得分与本机最高分均使用同一整数米/分单位，不用小数。

## 音频默认值

- 事件反馈音效默认音量：80%。
- 背景音乐默认音量：50%。
- `snailCatchUpApplied` 使用约 0.48 s 的上升音与噪声扫频，配合约 0.5 s 的缓动冲近；沿用事件音效音量，不新增可见 HUD 或独立音量滑杆。
- 首版不新增独立音量滑杆或设置页；玩家用系统或浏览器音量调节。
