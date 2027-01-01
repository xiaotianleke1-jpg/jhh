# 十层板双通道联合补线

[上一步练习](TEN-LAYERS.md#在同一块十层板保留双通道-128-条数据线)分两批补齐 A、B 通道。这次用同一份同时缺少 128 条数据线的输入，一次输出完整候选。保留所有原有引脚、扇出、过孔、选通线与元件位置。两个通道在内存中有先后顺序，写入前共同核对。任何一组失败都停止。

## 从公开工程复现

在 RouteMind 目录运行。先按[十层练习的准备说明](TEN-LAYERS.md)准备固定版本的 H610 目录工程、Node.js 和嘉立创专业版 CLI。将 `$h610` 指向解压得到的 `H610-eprj3`。所有输出路径都用新目录。板图、图纸和制版文件仅在本机生成。

```powershell
node --max-old-space-size=6144 examples/ten-joint.mjs --run $h610 D:/test/ten-joint
node --max-old-space-size=6144 examples/ten-joint.mjs --replay D:/test/ten-joint/verified
```

第一条命令先将公开六层样板扩展成十层练习副本。只在副本中采用[已做过独立复核的 B59 锁定孔方案](TEN-LAYERS.md#从-a-通道结果继续验证-b-通道)，保留两孔中与原线端对齐的孔。该步骤在断线输入生成时完成，单独计数。脚本核对规定的样板和候选走线几何，才会自动执行。第二条命令只读取之前存下的五次会话。切勿将此样板的孔位取舍、层分配或长度目标照搬到产品工程。

也可从已有的 `channel`、`median` 或 `guided` 的 **input 目录**继续。这里需要同时断开第一通道的原始练习输入。脚本校验整个图形，允许两处文档保存元数据及填充块的临时编号不同。每次试算、请求和恢复仍绑定本次真实板图及图纸指纹。

```powershell
node --max-old-space-size=6144 examples/ten-joint.mjs --prepare D:/test/guided/input D:/test/pair
node --max-old-space-size=6144 skills/routemind/scripts/agent.mjs D:/test/pair/input --length-targets D:/test/pair/length-targets.json --reference-layer 21 --out D:/test/preview
```

打开 `preview/inner-bank.html`，搜索 B14 或 A28，查看所在层、平面线长、目标偏差及所在组的极差。通过“查看完整路径”核对实际端点、分层和避让条件。确认两个通道后把联合请求另存为 `D:/test/jhh-inner-pair.json`，再执行下面的命令。

```powershell
node --max-old-space-size=6144 skills/routemind/scripts/agent.mjs D:/test/pair/input --request D:/test/jhh-inner-pair.json --repour --out D:/test/verified
node --max-old-space-size=6144 examples/ten-joint.mjs --replay D:/test/verified
```

在 `verified` 打开 `inner-checked.html` 查看总览，`reference.html` 对照最终 L8 铺铜，`poured/Review.eprj3` 查看重开后的工程副本。预览和复检分开保存。中断时使用[五步恢复](RESUME.md)，先查询 `inner-resume.mjs` 的状态。完整记录支持离线恢复和 `inner-compare.mjs` 逐份比较。

## 已验证的联合方案

| 检查项 | 同时断线 | 仅重铺对照，独立重开 | 联合补线，独立重开 |
| --- | ---: | ---: | ---: |
| 飞线 | 128 | 128 | 0 |
| PCB 错误 | 1,319 | 1,319 | 1,063 |
| 过孔 | 6,645 | 6,645 | 6,645 |
| 直线段 | 24,019 | 24,019 | 30,528 |

- A 通道 64 条线使用物理 L9，B 通道 63 条线在 L7、B14 在 L9。逐段核对新增的 6,509 段走线，在 L7 新增 3,546 段、L9 新增 2,963 段。另有 32 条内存网络长度不变。L7、L8、L9 在这份叠层中对应嘉立创 ID 20、21、22。
- 逐线最大平面长度偏差分别为 4.147960 和 4.638842 mil。对应的八线组最大极差分别为 5.894950 和 5.359170 mil。L9 两通道新增走线之间最小净距为 4.45 mil。L7 最小净距为 4 mil，刚好达到本次几何规则下限。
- 两次独立原生试验均检查了 111 个重铺铜区和 25 份制版输出。两份重开的板图在 111 行铺铜内只有 12,624 个填充块编号不同。两次运行的 25 份有效制版内容一致。另一次读取同一套采集记录进行离线恢复，板图和 25 份文件逐字节一致。见[联合实测摘要](evidence/ten-joint.json)。

## 使用条件

每个通道需要完整的八组长度表。求解器先为第一个通道搜索并按指定参考层做等长平移，再把其路径作为第二个通道的障碍。除每组的线宽及净距外，还会用两种实际线宽检查同层跨通道距离。参考铜层必须同时相邻。过孔出口、连接器截面、窄口排列和备用层由[样板约束](examples/ten-dual-guides.mjs)指定。只在已核实的固定通孔和插槽之间走线。没有给求解器输入被删线段。

在 `--prepare` 或 `--run` 命令末尾增加 `--margin` 可试算另一套约束。B37 改走 L9，窄口重排为八根线。局部优化只沿相邻直线移动折点。要求新增净距至少为 4.05 mil，仍需通过全板检查。原有铜之间的违规不在该阈值的检查范围内。

## 对照分流、净距和逐线偏差

不需要安装嘉立创即可看三次试布的独立读数。Windows 包中打开 `demo/ten-joint.html`。在源码目录可用以下命令生成同一页。

```powershell
node examples/ten-comparison.mjs --check
node examples/ten-comparison.mjs --html D:/test/十层对照.html
```

点 **B37** 可以看到一次换层。点 **最大偏差**，在四个方案间切换，核对同一条线的实际读数。表中的线长和分组目标单位都是 mil。各方案共用同一份断线输入和 16 个选通对平均平面长度。目标均在求解前给出。测量取自嘉立创完成重铺并独立重开后的宿主读数，包含原有扇出。图中条长采用当前方案的刻度，比较不同方案时请看数值。

| 在 128 条同时断开的数据线上试布 | 联合补线 | 窄口分流 | 线长精调 | 参考铜优化 |
| --- | ---: | ---: | ---: | ---: |
| 方案参数 | 默认 | `--margin` | `--fine` | `--width` |
| L7 / L9 线数 | 63 / 65 | 62 / 66 | 62 / 66 | 62 / 66 |
| 新增线段 | 6,509 | 6,489 | 6,489 | 6,489 |
| 新线最小净距 | 4.00 | 4.05 | 4.05 | 4.05 |
| 最大绝对偏差 | 4.638842 | 4.721353 | 0.000275 | 0.000275 |
| 偏差最大的网络 | B56 | B56 | A26 | A26 |
| 八线组最大极差 | 5.894950 | 5.894950 | 0.000488 | 0.000488 |
| L8 全线宽中途待查长度 | 31,080.340180 | 31,200.116209 | 31,208.220622 | 22,963.093332 |

四次均接通 128 条线。起点和终点之间按平面计算，不含介质传播延迟、器件内部延迟、过孔垂直长度等。精调后 L8 有 120 条网络共 755 个中途区间无法确认全宽覆盖，较第二次多出约 8.10 mil 的待查长度。最大单段位于 A37，约 114.71 mil。不能将偏差更小视为回流、加工精度或 DDR 时序达标。见[三组逐网实测摘要](evidence/ten-comparison.json)。

### 从断线板自动选择 B37

保留工程师给出的通道边界、扇出出口、B14 换层及允许使用的备用层。选择 `--auto` 时，第二通道的 `corridors.autoSlot` 开启，`slots` 为空。求解器在初步走线中搜索圆形过孔上方的水平窄口，按真实线宽、净距和障碍物计算可用中心跨度。实测 71.101889 mil，最小中心距为 4.9 + 4.05 = 8.95 mil，最多容纳 1 + floor(71.101889 / 8.95) = 8 条。第九条必须另找路径。

程序从两侧寻找可独立移出的线，保留分组和固定出口，自动选中 B37。它展开明确的层、网络与折角约束，再进行完整试布。窄口不唯一、需要转移多条、出口互相依赖或最终复核不通过都会停止。自动选择限于该类截面。载入已有精调记录时，`--resolve` 完成求解后才读取之前的选择。实测重新生成的请求及候选板图指纹均和第三次试布一致。仅这次自动选线的离线对照不另算一次宿主复检。

```powershell
node --max-old-space-size=6144 examples/ten-joint.mjs --run $h610 D:/test/fine --fine
node --max-old-space-size=6144 examples/ten-capture.mjs --record D:/test/fine/verified D:/test/fine.json
node examples/ten-comparison.mjs --compare D:/test/fine.json
node --max-old-space-size=6144 examples/ten-capture.mjs --resolve D:/test/fine/verified D:/test/auto-preview
```

`--record` 会重算五步采集并从原生导出重建投影。若另一次保存产生不同指纹，`--compare` 只比较数值和走线几何摘要，并单独报告指纹差异。复现其他列时改用表中选项，换用新的输出路径。直接运行 `--run $h610 D:/test/auto --auto` 可从头执行自动选线与原生复检。建议先用 `--prepare` 和上面的预览流程检查约束。

### 在自己的工程上使用精调

在单通道长度表或双通道的每张长度表内填写可选的 `precisionMil`。默认验收范围仍为 ±5 mil。精调允许 0.001 至小于 5 mil，最多三位小数。先核实逐组的目标和长度定义。程序在原来的水平、垂直或 45° 线段上调整内部顶点。所有端点、孔位、分层和线段数保持不变。任务设定的净距和更严格的长度容差必须同时通过。达不到要求时不输出可授权的精调结果。

## 参考铜优化与人工复核

第四次试布在同一份断线输入上重新求解。先确定两个通道的路径和窄口分流，再分层平移走线内部的折点。每次都保留另一通道的路径和原有净距，并复核原始端点、平面线长、线段数和层。每条线最多平移八次。选用该策略时，两个通道的长度表都要加 `"referencePolicy": "full-width"`，再通过 `--reference-layer` 指定与所有工作层相邻的铜层。只有这份练习使用 ID 21 对应 L8。

```powershell
node --max-old-space-size=6144 examples/ten-joint.mjs --run $h610 D:/test/width --width
node --max-old-space-size=6144 examples/ten-capture.mjs --record D:/test/width/verified D:/test/width.json
node examples/ten-comparison.mjs --compare D:/test/width.json
node --max-old-space-size=6144 examples/ten-capture.mjs --resolve-width D:/test/width/verified D:/test/auto-width
node examples/ten-comparison.mjs --csv D:/test/十层复核表.csv
```

`--resolve-width` 只用原板采集与预设约束重新选线，求解完再比对原请求和候选指纹。`--csv` 和离线对照页使用仓库内的[第四组实测](evidence/ten-width.json)。表格按优化后最长单段降序，单位为 mil。实际坐标只在本机的 `verified/reference.html` 显示。

- **改善最多** 会选中 B1。走线全宽在 L8 上的中途待查长度从 538.945559 降至 307.469122 mil。选择 **最长待查段** 可定位 B14，仍有一段长 111.204992 mil。条形图拼接了各个待查区间，不能按图推断物理坐标。
- **核对端点** 时，将平移前后两组路径分别投影到原板、仅重铺对照和补线后重开的制板图形。对照与补线板的区间必须一致。B57、B59 起点的全宽待查总长因重铺缩短 0.092889 mil。此值不计入中途改善。若中途投影随重铺漂移、端点缺口增大或两组路径的端点变化无法相互验证，复检会停止。
- **查看剩余问题** 时，按全线宽统计，112 条走线经 541 次等长平移，中途待查由 755 段降为 638 段，总长缩短约 26.4%。仍涉及 120 条网络。全宽检查只使用经过 GND 过孔位置核实的填充铜区，中心线检查还包含描边。两者都无法证明阻抗、串扰、回流路径或时序合格。

## 只对固定精调和全宽副本试验格式兼容

```powershell
node examples/ten-compat.mjs --check
node --max-old-space-size=6144 examples/ten-compat.mjs --trial D:/test/fine/verified D:/test/compat
node --max-old-space-size=6144 examples/ten-compat.mjs --replay D:/test/fine/verified D:/test/compat
node --max-old-space-size=6144 examples/ten-compat.mjs --restore D:/test/compat D:/test/还原.epcb2
```

`--check` 只检查发布的[实测摘要](evidence/ten-compat.json)。`--trial` 需要嘉立创专业版，核实原理图与固定样板指纹、五步记录后才在新目录执行。`--replay` 离线复查前后的采集与还原记录。`--restore` 仅在指定的新文件中恢复试验前的 PCB，已核验逐字节一致。`rollback.json` 含原始行记录，只保留在本机。若中途失败，请勿使用中间文件。仅在生成 `result.json` 并通过复算后查看 `verified/Review.eprj3`。

- 对 1,231 行补入 1,313 个缺失字段。画布亮度取 NORMAL，封装捕捉步长沿用各自网格，器件保留封装图元，四种图元设为显示，缺失的来源和偏好配置填空字符串。没有覆盖已有值。
- 23 个内嵌封装有 71 条隐藏、未锁定的属性指向封装外的 PCB 元件。第一次尝试移出这些行时，原生网表的属性名清单改变，程序拦截了该副本。最终试验沿用这份样板中 226 条同类封装内部记录的空父级写法，保留编号、名称和值，未动 PCB 上的实际绑定。46 条值与板上属性不同，保留原值，仍需人工确认。
- 独立重开后格式错误从 1,384 降至 0，仍有 1 条跨文档引用提示。对照 PCB 和原理图网表、属性清单、图纸差异、全量规则明细、30,508 段线、160 条内存网络长度、6,645 个过孔与十层曝光。25 份制板文件中有 23 份原始文本不同。核对时间戳、光圈编号及未用定义后，有效制版内容全部一致。
- 该步骤没有重新铺铜，也没有消除物理错误。已有的图纸映射检查同样保留。不得把此处的默认值和封装属性处理自动推广到其他工程。

## 在十层兼容副本上继续移孔

兼容试验通过后，使用同一份 `verified` 工程分别运行两次。5 组共 11 个未锁定过孔通过局部几何筛选。最大移动距离 2.7604 mil，所选孔对的最小孔壁净距由不满足规则变为 11.9999 mil，要求为 11.8 mil。锁定孔和封装孔均未改动。

```powershell
node examples/ten-spacing.mjs --check
$agent = 'skills/routemind/scripts/agent.mjs'
node --max-old-space-size=6144 $agent D:/test/compat/verified --space-stitches --repour --out D:/test/move-a
node --max-old-space-size=6144 $agent D:/test/compat/verified --space-stitches --repour --out D:/test/move-b
node --max-old-space-size=6144 examples/ten-spacing.mjs --compare D:/test/fine/verified D:/test/compat D:/test/move-a D:/test/move-b D:/test/spacing.json
```

第一轮原生试验发现，原有报错里的部分过孔显示编号与内部 ID 不同，早期版本据此拦截。程序现从移动前的孔距报告独立核实显示编号，核对两个编号字段和持久 ID 的唯一对应。8 个移动孔涉及这一情形。旧铺铜阶段额外出现 41 项局部间距冲突，均可追溯到原铜区、铜层、原网络、规则和被选过孔。程序要求这些冲突在重铺和独立重开后全部消失。

[复算记录](evidence/ten-spacing.json)对两套独立采集重新执行了相同检查。两次重开的板图仅有 111 行铺铜内的 12,624 个填充编号不同，25 份有效制版内容一致。160 条内存网络读数、128 条数据线的 6,489 段路径及 L8 投影汇总都与移孔前相同。使用 `--check` 只检查已发布的脱敏摘要，`--compare` 才逐份读取本地证据。具体孔位在第二次试验的 `stitch-checked.html` 中查看。

| 兼容副本继续试修 | 移孔前 | 试移后尚未重铺 | 重铺后 | 独立重开 |
| --- | ---: | ---: | ---: | ---: |
| PCB 报错 | 1,063 | 1,097 | 1,056 | 1,056 |
| 孔间距报错 | 997 | 990 | 990 | 990 |
| 飞线 | 0 | 0 | 0 | 0 |

仍有 990 项孔间距、17 项贴片焊盘与走线间距、48 项同一封装内焊盘间距、1 项网表错误。990 项孔距中含 974 对锁定过孔，另有 8 对过孔钻孔重叠，不能直接打样。此结果仅承接上述精调和格式兼容两步，不能与六层板的试验相加。

## 从第四次试布连续验证到移孔

以下试验从全宽优化后的重开工程继续。所有输出必须使用新目录，命令行在 RouteMind 下运行。公开摘要使用一轮完整的移孔试验，与上文第三次试布的两轮独立移孔分开计算。

```powershell
$agent = 'skills/routemind/scripts/agent.mjs'
node --max-old-space-size=6144 examples/ten-compat.mjs --trial D:/test/width/verified D:/test/width-compat
node --max-old-space-size=6144 examples/ten-compat.mjs --restore D:/test/width-compat D:/test/width-restored.epcb2
node --max-old-space-size=6144 $agent D:/test/width-compat/verified --space-stitches --repour --out D:/test/width-spacing
node --max-old-space-size=6144 examples/ten-spacing.mjs --verify D:/test/width/verified D:/test/width-compat D:/test/width-spacing D:/test/width-chain.json
node examples/ten-spacing.mjs --chain
```

| 同一份十层样板 | 补线前 | 全宽试布重开 | 格式处理后重开 | 移孔重铺后重开 |
| --- | ---: | ---: | ---: | ---: |
| 飞线 | 128 | 0 | 0 | 0 |
| 格式错误 | 1,384 | 1,384 | 0 | 0 |
| PCB 规则报错 | 1,319 | 1,063 | 1,063 | 1,056 |

`--verify` 从本地采集核对前后板图、图纸、格式回退、完整规则记录和 160 条内存网络。将每条数据线分别投影到移孔前、后的光绘，逐一比较中心线和全线宽的区间、起止和中点。移动了 5 组中的 11 个未锁定孔，保留 6,645 个过孔和 6,489 段补线，未改变受测区间。格式检查还保留 1 条信息提示。最后一列仍有 8 对钻孔重叠与 1 项网表错误等问题。

`--chain` 只核对[脱敏的连续验证记录](evidence/ten-width-continuation.json)。最终工程为 `D:/test/width-spacing/poured/Review.eprj3`，孔位复核页为同一试验目录下的 `stitch-checked.html`。只供工程复核，不可投产。

**保持 HOLD。** 四组试布均使用测试叠层和指定练习目标。独立重开时各有 1,014 项间距错误、48 项封装内间距错误、1 项网表错误。格式试验后上述 1,063 项仍在。宿主长度含 B28 扇出分支及两段孔内选通线。还需复核选通方向、盘中孔、时序、阻抗、回流和板厂工艺。缺少实物打样和上电验证。
