# 嘉立创十层板练习

这两块板来自公开的四层和六层工程。jhh 在独立副本中构造十层测试板，复用器件位置，验证布线、补线和独立复查。叠层厚度仅作练习。原生十层设计的测试另见 [KiCad HDI 实验](TEN-HDI.md)。

## 直接查看实测结果

Windows 试用包解压后打开 `demo/ten-review.html`。从源码运行时在 RouteMind 目录执行以下命令。报告只读取[嘉立创摘要](evidence/ten-jlc.json)和[KiCad 摘要](evidence/ten-hdi.json)，不启动编辑器。点选物理铜层和网名可查看每层走线数量和长度偏差。蓝色表示偏短，橙色表示偏长。颜色不判断电路能否工作。

```powershell
node examples/ten-results.mjs --check
node examples/ten-results.mjs --html 十层实测.html
```

`--check` 校验五组嘉立创摘要和一组原生 HDI 摘要的数字及文件指纹。要从已保存的原始工程复算，完成下方练习后运行 `node --max-old-space-size=6144 examples/ten-results.mjs --compare guided D:/jhh-ten-guided/verified`。其他四项替换模式和对应目录。程序独立复算板图、宿主记录和制版输出，再与发布指标逐项对照。新一轮生成的铺铜标识可能变化，程序会单独提示指纹是否相同。

## 能做到什么

| 练习 | 交给程序的输入 | 如何判断结果 |
| --- | --- | --- |
| `matrix` 整板 | Prompt Badge，295 个器件，719 个焊盘，74 个网络，无现成走线和过孔 | 嘉立创重铺后独立重开。飞线 621 → 0，PCB 报错 695 → 0，原理图仍有 1 条 ATTRMATCHCODE 和 24 条 CHECKFLOATPIN 提示 |
| `memory` 四组内存线 | H610，保留原孔和顶层扇出，移除 32 条数据线在物理 L9 的 2,718 段走线 | 新增 1,589 段线，0 个新孔。重开后飞线 32 → 0。其他 128 条内存网络长度不变。PCB 报错 1,128 → 1,064 |
| `channel` 全通道 | H610，同一层同时断开 A/0 到 A/7 的 64 条数据线，共移除 4,094 段。保留各组选通线 | 新增 2,921 段线，0 个新孔。重开后飞线 64 → 0，PCB 报错 1,192 → 1,064。其他 96 条内存网络长度不变 |
| `median` 中位长度对照 | 与全通道练习断开相同的线，改用八组中位长度 | 新增 2,789 段线，0 个新孔。飞线、PCB 报错和另外 96 条内存网络的验收结果与全通道一致 |

`median` 只从公开原板统计八组中位长度。两者的求解器均不读取被移除线段的位置。`channel` 仅取缺线后保留的两条选通线的平均平面长度作为各组目标。四组练习则从同通道另外四个完整组推算。各实验目标不同，不能直接用偏差排名。

## 在本机复现

从 RouteMind 目录执行。基础测试只需要 Node.js 22 或以上版本。完整复现还需 Git 与 [嘉立创 EDA 专业版 CLI](https://github.com/easyeda/easyeda-cli-skill)，本次使用 4.1.140.8cc86230。先确认 `lceda-pro doctor` 能连接并且版本匹配。CLI 运行时会创建多个独立副本，大板会耗时较长。不要选择自己的工程作为练习输入。

```powershell
node --test tests/inner-channel.test.mjs
lceda-pro doctor
git clone --filter=blob:none --no-checkout --config core.autocrlf=false https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai.git D:/jhh-badge
git -C D:/jhh-badge sparse-checkout set board/rev3-4layer
git -C D:/jhh-badge checkout --detach 84560a02a06ae3804fc7fb548f816f890463e947
git clone --filter=blob:none --no-checkout --config core.autocrlf=false https://github.com/easyeda/easyeda-viewer.git D:/jhh-viewer
git -C D:/jhh-viewer sparse-checkout set samples/H610-eprj3
git -C D:/jhh-viewer checkout --detach 6afb7258e8e46bd636240e8113a48a883f9488f8
```

选择包含一个 `.eprj3`、`pcb` 和 `sch` 的目录。使用全新输出路径，保持样板的文件换行与内容完整。程序检查固定版本的板图、图纸和项目清单指纹，只为这两份练习生成确认请求。输出的板图、制版文件和原理图留在本机。

```powershell
$badge = (Get-ChildItem -LiteralPath D:/jhh-badge/board/rev3-4layer -Recurse -Filter prompt-badge-4layer.eprj3).DirectoryName
$h610 = 'D:/jhh-viewer/samples/H610-eprj3'
node --max-old-space-size=6144 examples/ten-board.mjs --run matrix $badge D:/jhh-ten-matrix
node --max-old-space-size=6144 examples/ten-board.mjs --run memory $h610 D:/jhh-ten-memory
node --max-old-space-size=6144 examples/ten-board.mjs --run channel $h610 D:/jhh-ten-channel
node --max-old-space-size=6144 examples/ten-board.mjs --run median $h610 D:/jhh-ten-median
```

每条命令单独运行。成功时退出码为 0，打印 `HOLD` 和测量值。打开 `verified/index.html` 看流程和保留问题。整板看 `verified/matrix-board-checked.html`，内存线看 `verified/inner-checked.html`，核对后使用 `verified/poured/Review.eprj3`。有记录后可不启动编辑器，逐项复算并对照原生检查记录。

```powershell
node --max-old-space-size=6144 examples/ten-board.mjs --replay matrix D:/jhh-ten-matrix/verified
node --max-old-space-size=6144 examples/ten-board.mjs --replay memory D:/jhh-ten-memory/verified
node --max-old-space-size=6144 examples/ten-board.mjs --replay channel D:/jhh-ten-channel/verified
node --max-old-space-size=6144 examples/ten-board.mjs --replay median D:/jhh-ten-median/verified
```

## 修改和验收边界

- 从顶至底铜层 ID 为 1、15、16、17、18、19、20、21、22、2，间隔九层介质。L9 对应 ID 22。更多叠层规则见[多层检查](MULTILAYER.md)。
- [Prompt Badge 原板](https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai/tree/84560a02a06ae3804fc7fb548f816f890463e947/board/rev3-4layer)先在副本中关联 U6，再清空走线和过孔。L2、L3、L5、L8 保留给铺铜。jhh 预布 48 条阵列主线，嘉立创原生布线器完成其余连线。独立重开检查了 1,815 段走线、323 个通孔和十层合计 3,230 个过孔曝光。详见[整板布线](MATRIX-BOARD.md)。
- [H610 原板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/H610-eprj3)练习新增两个地铜轮廓，将 160 条内存网络的 9,814 段内层线迁往 L7、L9。保持原有 6,646 个过孔，重铺 111 处铜区。之后仅在测试副本中移除指定数据线。程序从缺线状态开始搜索，不把原线路径交给求解器。
- 在内存试验中，检查原始缺线、单独重铺、对照重开、补线重铺、结果重开。对照必须保留断路。补线只允许预期走线和重铺填充发生变化，复核十层和 25 份有效制版文件。四组试验最大平面长度偏差 4.524834 mil，新线与既有障碍最小间距 4.085711 mil，新线之间最小间距 4.285281 mil。原有 1,064 项 PCB 报错与 1,384 项格式错误仍需处理。
- 所有结果保持 `HOLD`。未验证阻抗、参考面连续性、封装延迟、时序、串扰、电源完整性、装配工艺或打样。十层能布通的实例不能推广到任意十层板。

## 锁定孔和原有短线

十层副本的 L7、L9 是纯走线内层。对这种层，孔距复核会检查启用状态、板图中确实没有铺铜、光绘声明为零个铜区，并逐段匹配走线。L6、L8 只有铺铜，没有信号线段。光绘省略走线段时仍要核实填充及焊盘、过孔、层号、走线和圆弧清单，无法对应时停止。

在 `guided` 复检副本上另做一次[锁定过孔试验](LOCKED-OPTIONS.md)。网名 M_DATA_B59 的两条锁定记录 e25958 和 e28005 孔心相距约 0.0707 mil，仅在公开样板副本假设它们代表同一实体通孔。保留居中的 e25958 并复核 L1 和 L7 接触。两次独立实测均为过孔 6,646 → 6,645，PCB 报错 1,064 → 1,063，飞线保持 0，核对 66,450 次过孔曝光。试验结果单独保存，未合并进前面五组记录。任何实际工程都必须先核实设计意图和工艺。

预览中若出现原有顶层锁定分支或钻孔内的选通短线，应逐项核实。程序只识别锁定通孔周围两支均回到孔心的小环，以及中心线和线宽全部位于同一钻孔范围内的锁定短线。这些对象保留原样，仍按宿主统计全部线段。存在分支时，累计长度不对应唯一传播路径。需要单独确认，缺少确认或记录变化时停止。

## 手工指定目标

目标文件使用 mil。它绑定当前缺线板图的 SHA-256，按同一通道的 0 至 7 顺序提供八个完整分组的目标。每组八条新线逐条核对 ±5 mil 阈值，另列组内最长线减最短线。目标须在工程的长度规则许可范围内。完整练习的 `length-targets.json` 展示格式。不要复用其他工程的目标或确认请求。

```powershell
node skills/routemind/scripts/agent.mjs D:/jhh-ten-channel/input --length-targets D:/jhh-ten-channel/length-targets.json --out D:/jhh-ten-preview
```

仅在图纸、器件、端点、过孔、内层和八组长度都能核实的情况下生成预览。打开 `inner-bank.html` 可逐网查看，添加避让框，核对既有盘中孔、端点和长度依据后再导出请求。导出的请求包含目标，执行时只传 `--request 选定的请求.json --repour`。任何一组失败、混用通道、目标表缺失或校验不一致，均不应将候选视为通过。操作和断点续查见[内层补线](INNER-BANK.md)及[中断恢复](RESUME.md)。


## 相邻层铺铜复核

在已完成的内存补线结果中，逐条检查物理 L9 的走线是否投影到相邻 L8 的铜区。使用嘉立创的层 ID 21。以下两条命令不启动编辑器，会先复算五次会话记录，再读取最终重开的板图和制版数据。打开新目录的 `index.html`，按网名筛选和定位，切换两种测量方法。包含走线坐标的页面和 `projection.json` 仅在本机生成。

```powershell
node --max-old-space-size=6144 skills/routemind/scripts/reference-review.mjs D:/jhh-ten-channel/verified 21 D:/jhh-plane
node --max-old-space-size=6144 skills/routemind/scripts/reference-review.mjs D:/jhh-ten-median/verified 21 D:/jhh-plane-median
```

| 全通道实测 | 逐网最大长度偏差 | 组内最大极差 | 距既有障碍 / 新线之间最小间距 | 中心线中途待查 | 整个线宽中途待查 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `channel` 选通对均值 | 4.147960 | 5.894950 | 4.085711 / 4.179215 | 103 处，共 1,663.91 | 217 处，共 7,414.56 |
| `median` 分组中位数 | 4.476775 | 5.548217 | 4.077491 / 4.100000 | 107 处，共 1,777.04 | 202 处，共 7,169.50 |
| `guided` 选通对均值，加等长平移 | 4.147960 | 5.894950 | 4.085711 / 4.179215 | 78 处，共 886.00 | 216 处，共 7,160.06 |

`guided` 对 39 条数据线做 56 次等长平移。整组新增走线仍为 2,921 段，共 157,033.743143 mil。64 条数据线的逐条偏差与优化前相同。原生重铺后独立重开，飞线 64 → 0，PCB 报错 1,192 → 1,064。中心线模式的中途待查总长下降 46.75%，整个线宽模式下降 3.43%。两种检查不可混用，整个线宽模式仍有 56 条线需要查看，最长一处在 A43，长 111.68496 mil。

长度均为 mil。逐网偏差在 ±5 mil 内，组内极差是另一项指标。中心线检查光绘填充与描边，不判定每处铜的网络。整个线宽模式只认可有 GND 过孔佐证的填充区，考虑 4.2 mil 线宽、钻孔和圆弧近似余量。与端点相接的待查区间另计，整条线都无法确认时按中途待查处理。例中 3 个填充区有 2 个包含 GND 过孔，合计 3,233 处。保守估计会在图形拼接和避空处提示。请逐处核对，不能据此断定回流中断或信号质量。

`guided` 在 `channel` 的目标上增加等长平移搜索。每条改线要减少中心线中途待查总长，两种检查的中途处数、最大段长、总长和端点待查长度都不得增加。保留两项最小间距、原有孔和端点，重开后反向还原每一步并重算。没有可用改进时停止。固定样板可用下面的前两条命令复现，第三条只在已有输入上生成供人核对的预览。

```powershell
node --max-old-space-size=6144 examples/ten-board.mjs --run guided $h610 D:/jhh-ten-guided
node --max-old-space-size=6144 examples/ten-board.mjs --replay guided D:/jhh-ten-guided/verified
node --max-old-space-size=6144 skills/routemind/scripts/agent.mjs D:/jhh-ten-channel/input --length-targets D:/jhh-ten-channel/length-targets.json --reference-layer 21 --out D:/jhh-ten-guided-preview
```

核对 `inner-bank.html` 的调整次数、前后统计、盘中孔和目标。请求绑定试算内容。执行后查阅 `verified/reference.html` 和 `verified/inner-checked.html`。任何复核不一致时，均不要使用对应候选。只适用于整层无混合信号走线、能从光绘和孔位核实的相邻地铜内层。

## 从 A 通道结果继续验证 B 通道

`ten-dual.mjs` 只接受本页 `guided` 练习已完成的 `verified` 目录。复算前五个阶段，对照原理图指纹、公开样板、A 通道候选及重开后的板图，然后才会生成新副本。目录名请改为本机路径。第一条命令调用离线嘉立创 CLI，输出目录需要全新。第二条命令复核同一份记录，无需启动 EDA。

```powershell
node --max-old-space-size=6144 examples/ten-dual.mjs --prepare D:/test/guided/verified D:/test/dual
node --max-old-space-size=6144 examples/ten-dual.mjs --replay D:/test/guided/verified D:/test/dual
```

第一步只在固定样板副本模拟一个设计假设。B59 有两个几乎同心的锁定过孔。保留与顶层、物理第七层线端对齐的 `e25958`，去掉 `e28005`，其余孔保持原位。请求只包含这一组及其方案指纹。查看 `b59/locked-checked.html`，预期飞线 0 → 0，PCB 错误 1064 → 1063，剩余 6645 个过孔、十层 66450 个过孔闪光。不能把这个取舍用于自己的工程，真实器件需要另行确认过孔工艺、载流和回流。

第二步从复核过的副本复制出 `input`，只移除 B 通道 64 根数据线在第七层的 4314 段，保留 A 通道结果和原有选通线。重开后预期 64 条飞线、1191 条 PCB 错误。`length-targets.json` 根据保留的八组选通线生成练习用的平面长度。这个目录是故障输入。形成新候选后，仍须复查全板间距、重铺铜、独立重开和光绘。整个练习保持 HOLD。

## 在同一块十层板保留双通道 128 条数据线

接着上一步的断线输入继续。把 `$a` 指向已完成的 A 通道 `guided/verified`，把 `$b` 指向上一步 `--prepare` 的输出。第一次先看预览。两次使用的输出目录均要全新，且位于已有记录之外。

```powershell
$a = 'D:/test/guided/verified'
$b = 'D:/test/dual'
node --max-old-space-size=6144 examples/ten-dual-run.mjs --preview $a $b D:/test/dual-preview
node --max-old-space-size=6144 examples/ten-dual-run.mjs --run $a $b D:/test/dual-run D:/test/dual-view
```

- 在 `dual-preview/inner-bank.html` 选择内层 ID 22 查看 B14。点击 B13 返回 ID 20。检查两端、避让框、锁定扇出、线宽、22 个已有盘中孔及平面长度。导出的约束或请求只对当前输入有效。修改避让框后必须重新试算和确认。
- `--run` 只对精确匹配此练习的副本执行。它复算 A 通道、B59 重叠孔和 B 通道起点，要求 64 条新线的端点、过孔、线宽、层和几何指纹符合已检查的预览。接着调用本机嘉立创 CLI，在五次独立会话里做原板检查、空白对照重铺、对照重开、候选重铺、候选重开。运行结束查看 `dual-run/inner-checked.html` 和 `dual-run/poured/Review.eprj3`。
- 在 `dual-view/reference.html` 输入 A28 或 B14 并按回车。画面只叠加同层的其他数据线，宽度分别使用 4.2 或 4.9 mil。两层都核对最终板的 L8 光绘。若单独使用 `reference-review.mjs` 复核 B 通道，应选择 ID 21。ID 19 只相邻 L7，程序会拒绝。
- `dual-view/metrics.json` 仅列计数、长度及几何摘要。原始板图、光绘坐标、确认请求和本次文件指纹保留在本机。可用下列命令重放现有记录，无需再启动嘉立创。最后的视图目录可省略。

```powershell
node --max-old-space-size=6144 examples/ten-dual-run.mjs --replay $a $b D:/test/dual-run D:/test/dual-replay
```

没有嘉立创环境时可以独立核对[双通道实测摘要](evidence/ten-dual.json)。第二条命令额外比较本地重放结果。摘要只含网号、长度偏差和统计，不启动宿主。

```powershell
node examples/ten-dual-metrics.mjs --check
node examples/ten-dual-metrics.mjs --compare D:/test/dual-view/metrics.json
```

### 求解方式和边界

A 通道先补齐八组，随后保留全部 A 线，对 B 通道八组再求解。两个阶段各移除 64 条线的内层部分，保留原有扇出、孔和插槽端点。测试没有同时断开 128 条线。目标均选取对应选通对的平面长度均值，供本次试算使用。

[样板约束](examples/ten-dual-guides.mjs)明确给出过孔区出口、连接器间的通行截面、求解顺序、临时避让区域和备用层选择。B14 在原有通孔与插槽之间使用 L9，其余 63 条 B 线使用 L7。程序在障碍间分段寻路、连接端点、调整并行折角和补长，再按实际层检查所有新线。被删除走线的折点没有作为输入。换一块板子时需要重新指定约束，程序尚不能自行选择所有出口和分层。

| 实测项目 | A 通道 | B 通道 |
| --- | ---: | ---: |
| 内层物理层号 | L9 | L7 和 L9 |
| 移除段数 → 新增段数 | 4,094 → 2,921 | 4,314 → 3,588 |
| 飞线数 | 64 → 0 | 64 → 0 |
| PCB 错误数 | 1,192 → 1,064 | 1,191 → 1,063 |
| 最大逐线平面长度偏差，mil | 4.147960 | 4.638842 |
| 最大组内极差，mil | 5.894950 | 5.359170 |
| 最小距既有铜 / 新线间距，mil | 4.085711 / 4.179215 | 4.000000 / 4.000000 |

中间的 B59 实验单独减少一个重叠孔和一项报错，两次补线均未增孔。最终同一份嘉立创重开记录有 1,060 个元件、30,528 段直线、6,645 个过孔和 111 个重铺铜区。逐段核对两次合计 6,509 段新线和 128 条数据线长度。L9 上 B14 与 A28、A29 新线之间的最小净距均为 4.45 mil，和 B14 到其他原有障碍的 4.1 mil 分开计算。

**保持 HOLD。** L7 窄口的 9 根 4.9 mil 走线和 10 个 4 mil 间隙正好占满 84.1 mil，按本次规则没有额外净距余量。B28 原有扇出分支和 B 通道第 4 组选通线的两段孔内短线按宿主累计，不能据此推算真实传播时间。工程仍有 1,063 条 PCB 报错、1,384 条格式错误及选通方向和锁定对象待核对。此次验证没有覆盖实际板厂叠层、阻抗、时序、信号完整性、打样或上电。
