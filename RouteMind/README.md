# jhh · RouteMind

[地网断路复核与补孔](GROUND.md) 在 FOC840 四层板的一份重布试验副本上定位 SENSE_PGND 断路。人工确认后，增加 24 mil 支线和一个通孔。嘉立创重铺、独立重开后，飞线与 DRC 均为 0。可逐层查看铜区和 12 个封装过孔。原有 16 项格式错误仍待复核。

[多端信号跨层重布](TREE.md) 在 FOC840 四层板副本上比较四网和六网方案。六网方案连接 24 个焊盘，原位保留两个孔，过孔从 26 个降到 20 个。总线长增加约 3.3%，单条最大增幅约 27%。四网方案少改两网，合计线长减少 64 mil。两种方案经嘉立创重铺并重开复检，飞线和 DRC 均为 0。原有 16 项格式错误仍在，驱动时序、回流和焊接工艺待核实。

[信号过孔移位和局部自动接线](VIA-MOVE.md) 在公开 FOC840 工程的四层板副本上，提供原板、叠加、候选三种视图。逐孔选择后自动改线、重铺、重开检查。三处移孔使板级过孔与贴片焊盘的交叠从 22 处降至 19 处。复核 1407 段走线、590 个过孔和 617 个钻孔。原有 16 项格式错误仍在，未验证实板性能。

[贴片焊盘和过孔复核](DRILL-AUDIT.md) 对照 FOC840 的 617 个钻孔和 695 个贴片焊盘的顶层光绘。按位号或网络筛选 34 处交叠，图中显示孔边相对焊盘的位置。确认共享封装后，副本修正 60 条零尺寸孔定义，影响 111 个贴片焊盘。17 份制版输出保持一致，16 项原有格式错误仍在。

[逐脚确认并修正焊盘网络](PAD-RESTORE.md) 在 FOC840 测试副本上定位 3 个故意改错的焊盘，包括两个互换的采样网络。复核页列出图页、旧网、新网和铜线接触证据，全部确认后可导出请求。在副本中恢复 3 条映射后，板文件与改错前逐字节一致。重铺 49 个铜区再打开，原生 DRC 从 15 项降至 0 项，飞线从 3 条降至 0 条。原有 16 项格式错误仍待复核。

[原理图与 PCB 引脚对照](SCHEMATIC.md) 在 FOC840 测试工程中追溯 21 张图页、711 个逻辑引脚和 718 个器件焊盘。支持按位号定位图页和焊盘，在副本中修正 233 个通道标识。重开后原生 DRC 从 1 项降至 0 项，保留 16 项历史格式错误。另一份故意接错一个焊盘的副本被准确定位并阻止自动修改。

[双组内存总线联合试布](AUTO-BUS.md) 在公开 X86 主板的受控副本上，清空两组共 16 条数据网络。程序依据其余组推导各自的线长目标，生成 890 段线和 16 个通孔。嘉立创重铺后重开，飞线为 0，原有 50 项封装内间距问题仍在。复核页可逐组修改目标、容差和避让区，将导出的 JSON 拖回启动器重新试算。[实验统计](evidence/multibus-x86.json)仅记录几何及原生读数，DDR 时序仍需独立验证。

[五处断路自动补线与制版复检](PLOT-REPAIR.md) 在公开 X86 主板的受控断线副本上，从默认规则、约束区和原生制造输出推导补线条件。逐层比对实际新增的走线，支持另开副本重铺。保留原有 50 项 DRC 违规。

**Windows 快速开始**　双击 [jhh.cmd](jhh.cmd) 或把嘉立创目录工程的 `.eprj3` 拖到它上面。默认只检查，也可以选在副本中试修。浏览器里可按位号、网络或规则搜索，查看未能修复的原因和复检前后差异。需要 Node.js 22+ 与可用的 `lceda-pro`。详见[使用说明和能力边界](DESKTOP.md)。

[内存布线对照与局部补长](LANES.md) 核对 X86 主板实验副本的 16 组数据与选通信号，覆盖 160 条网络。复核页支持逐线查看引脚和分层长度，切换补长前后并导出请求。试验组内极差从 7.118 降至 1.922 mil，其余 152 条网络的原生线长保持不变。真实时序参数仍需另行提供。

[制版文件核对与圆孔修正](CAM.md) 对照嘉立创输出的钻孔、飞针测试和光绘文件，核对 X86 主板的 5,659 处钻孔和 6,521 个焊盘。修正共享封装的一个圆孔字段，两个 USB 引脚的实际导出孔径均保持 0.8 mm。复核页标出 14 处跨网铜桥和两处非金属化安装孔，保留 50 项原生间距错误。

[内存数据线自动布线与人工避让](BUS.md) 在公开 X86 主板副本中清空 8 条点对点网络。程序按 CPU1 与 DIMMA1 两个位号识别断路，规划过孔、内层路径和绕线补长。嘉立创重铺并重开后为 0 条飞线，原有 50 项封装间距错误仍在。可在本地复核页框选避让区再试算。仅验证几何与原生读数，尚未验证 DDR 时序。

[差分线头诊断与补线](TERMINALS.md) 用独立嘉立创工程核对 X86 主板。先识别五处特殊焊盘上的疑似断线，再在另一副本制造五处断路。程序依据飞线、DRC、焊盘、原生走线和网表补回五段线，重铺 94 个铜区后重开仍为零飞线。可按整组差分对选择并导出补线请求。运行 `node RouteMind/examples/demo.mjs`，打开输出目录中的 terminal.html 试用模拟案例。

[物理焊盘复核](BINDINGS.md) 对照嘉立创读取的 1,066 个器件、6,521 个焊盘，修正离线算法中 54 个焊盘的定位偏差。可在新副本中补齐封装属性，生成按网络、位号和差分对检索的离线页面。仍有 50 项原生间距违规，未经生产验证。

[圆弧与原生直线核对](ARCS.md) 在 X86 主板上验证了 117 组差分对。副本中 234 条差分网络的长度与嘉立创读数一致，新增圆弧定位、短线对照和保守避障。

上一步实测见 [X86 主板旧版格式迁移、差分修复和封装复核](LEGACY.md)。同一份副本的格式错误从 6253 降到 0，两项差分长度违规消除，仍有 50 项封装间距违规需要人工确认。

为嘉立创 EDA 专业版 PCB 提供走线检查、局部修复、指定器件的自动布局布线和人工复核。当前版本以 [easyeda-cli-skill](https://github.com/easyeda/easyeda-cli-skill) 为基础扩展工作流，使用 Node.js 22 或更高版本。几何计算在本机完成，无需 npm 安装或模型密钥。由 Codex 等宿主读取 [SKILL.md](skills/routemind/SKILL.md) 决定使用哪些工具和如何解释结果。

新增 [跨层成对通孔、批量布线与 PCIe 复测](PCIE.md)。另见 [差分对布线、人工避让与 USB 3.0 复测](PAIR-ROUTE.md)、[差分对检查与 X86 主板复测](PAIRS.md) 和 [26 个 GitHub 项目调研](GITHUB.md)。

## 试用

在仓库根目录执行

```powershell
node RouteMind/examples/demo.mjs
node --test RouteMind/tests/*.test.mjs
```

演示会打印一个新建的临时目录。打开其中的 repair.html，比较橙色原走线和绿色候选。选择原板普通走线可以导出 scope.json，包含板图指纹和可修改的网络名。导出针对整个选中网络。window.html 展示四层局部绕障。cross.html 展示顶层被阻断后通过两个通孔走底层绕回顶层，点击新孔查看环宽。示例均为合成数据，window 和 cross 样本按单板记录组织。没有实物验证。

## 自动布局并布线

打开演示目录中的 layout.html。R1、R2 的初始范围互相重叠，左右两个排针固定。点击 R1 或 R2，对照原位置和候选位置。蓝框是预先核对的占用范围，包含器件及丝印。按图层检查两条线交叉的位置。测距与引脚搜索在「原始板图」下使用旧坐标，在「候选板图」和「前后叠加」下使用新坐标。

从项目根目录运行，使用新的输出文件名。第二条命令会核对候选指纹、坐标、丝印与布线范围。仅当第一条命令成功时才有候选供复核。

```powershell
$dir = '演示输出目录'
$cli = 'RouteMind/skills/routemind/scripts/routemind.mjs'
node $cli place-route "$dir/layout.epcb2" "$dir/layout.rules.json" "$dir/layout.request.json" "$dir/layout.netlists.json" "$dir/placed.candidate.epcb2" | Set-Content -Encoding utf8 "$dir/placed.json"
if ($LASTEXITCODE -eq 0) {
  node $cli review-layout "$dir/layout.epcb2" "$dir/layout.request.json" "$dir/layout.netlists.json" "$dir/placed.json" "$dir/placed.candidate.epcb2" "$dir/placed.html"
}
```

试验输入要求已确认器件封装、各放置区域、规则与网表，并且目标网络未布线。程序保持器件角度，在指定区域枚举可用位置，估算连接距离与交叉代价，再选择多种布局实际布线。最终按新增走线总长加各网络换层代价选择通过检查的候选。若搜索失败，报告会保留受阻原因。有限搜索未得到路径不能证明工程无解。

### FOC840 传感器区域

在同一修复副本上，移除 12 条信号网络的 52 件铜图元，打乱 R730 至 R735 并随之平移位号，产生 5 对占用范围重叠和 3 处区域越界。给程序两个已核对的可用区域及六个器件占用范围。固定连接器、芯片与其余器件。程序自行决定六个新坐标并连接 36 个焊盘。两组试验分别把每次换层计为 70 和 120 mil 的等效代价，最多试算 3 和 4 种布局。其他设计约束一致。

| 12 个网络 | 过孔 | 总长 mm | 焊盘外长度 mm |
|---|---:|---:|---:|
| 参考板 | 6 | 75.900 | 70.638 |
| 较低换层代价 | 8 | 93.991 | 67.039 |
| 较高换层代价 | 4 | 101.985 | 74.426 |

两份独立副本重铺前分别有 33、12 条间距告警。重建 49 块铺铜、关闭并重开后，两份原生 DRC 均通过，飞线为零，711 个引脚未发现网表差异。两份均保留原有 16 项严格格式错误，暂缓交付。位号坐标随器件平移，复核页没有还原字体轮廓或三维外壳。固定器件的占用、信号回流、装配和硬件功能仍需工程复核。

[布局复核记录](evidence/layout-foc.json)和[复算脚本](tests/layout-foc.mjs)使用本地固定快照。命令 `node RouteMind/tests/layout-foc.mjs "本地试验目录"` 从两份打乱位置的副本重跑算法，逐项核对元件及丝印、焊盘、旧铜和新路径几何，读取原生 DRC 存档并重新执行 CLI 格式检查。完整私有快照未打包，请用 demo.mjs 的合成例子独立试用。

## 自动判断补线还是重布

运行上面的 demo.mjs，在输出目录打开 mixed.plan.html。SIG 两端各有一颗过孔，可以保留全部原铜并在底层补线。CTRL 只剩单侧残线，需要另选整网重布。点击名称定位，按需勾选，导出 heal-request.json。mixed.result.html 是勾选 CTRL 后绕开固定地线的对照效果。演示网表和图元均为合成数据，仅用于离线试用。

从项目根目录运行以下命令，将路径换成演示程序打印的目录及网页下载的文件路径。plan-heal 用于重新生成复核页，已打开 mixed.plan.html 时可跳过。

```powershell
$dir = '演示输出目录'
$task = '浏览器导出的 heal-request.json 的完整路径'
$cli = 'RouteMind/skills/routemind/scripts/routemind.mjs'
node $cli plan-heal "$dir/mixed.epcb2" "$dir/mixed.rules.json" "$dir/mixed.request.json" "$dir/mixed.netlists.json" "$dir/new-plan.html"
node $cli heal "$dir/mixed.epcb2" "$dir/mixed.rules.json" "$task" "$dir/mixed.netlists.json" "$dir/choice.candidate.epcb2"
```

候选始终写入新文件。补线范围来自原任务，整网重布只在勾选的网络上进行。导出的 monitorNets 让报告在 outstanding 列出未选网络的断口。若另在 rules.json 的 checkNets 中指定全板必须通过的网络，未选中且仍有断口的强制检查项也会阻止输出。原生飞线、重铺、网表和格式检查仍需对最终副本单独执行。

### FOC840 断线修复实验

在固定修复副本的 18 条霍尔、编码器及其周边信号线上各移除最长的一条直线，其余走线保留。无故障对照板在同一规则下无告警。程序通过两份原生网表与板上引脚交叉核对，发现 18 个断网疑点。13 条可以保留旧铜补线，余下 5 条需要重新布线。U700.2 原孔和出线层从残余铜中自动识别。

| 网页中授权重布 | 原位补线 | 额外移除旧铜 | 新增图元 | 剩余断网 |
|---:|---:|---:|---:|---:|
| 0 | 13 | 0 | 13 | 5 |
| 1 | 13 | 11 | 25 | 4 |
| 5 | 13 | 26 | 49 | 0 |

三组都是离线网页实际导出的任务，分别复算并核对所有未授权铜记录、板框、器件和规则。只对最后一组做了原生复核。重铺前有 29 项间距告警，重建 49 块铺铜、关闭和重开后，原生 DRC 通过，飞线 0，711 个引脚网表差异 0。格式校验仍有 16 个历史错误，交付状态 HOLD。没有进行生产验证。

同一组网络的参考设计走线为 161.752 mm，修复后 166.885 mm。扣除同层同网焊盘内的中心线后，分别为 153.912 mm 和 155.714 mm。过孔从 20 个变为 19 个。长度指标不包含垂直换层距离、弧线和铺铜，不能用来证明电气等长。下方的焊盘起布实验使用了另一种故障输入。

[完整结果](evidence/heal-foc.json)与[复核脚本](tests/heal-foc.mjs)配套。命令 `node RouteMind/tests/heal-foc.mjs "本地试验目录"` 读取本次固定实验的原生、网页导出和候选快照，并调用本机 CLI 重新检查格式。快照含项目数据，未打包。测试脚本核对这些已有快照，不会启动原生布线或重铺。

## 从焊盘开始布线

运行演示后打开 pads.html，点击「待布线」查看三个引脚的候选路径。开启「焊盘测距」后点击两个焊盘中心，或在搜索框依次输入 U1.1 和 U3.1 并分别回车。测得的是中心直线距离，不代表铜边净距。合成数据只供离线试验。

从演示目录读取 pads.epcb2、pads.rules.json 和 pads.request.json，执行 `node $cli route-pads "$dir/pads.epcb2" "$dir/pads.rules.json" "$dir/pads.request.json"` 可重新计算。变量定义见下文。也可用 route-netlist 读取原生双网表，见 [操作手册](skills/routemind/SKILL.md)。

[18 网实验](evidence/sensors-foc.json)基于 [原生复核](NATIVE.md) 中的独立 FOC840 修复副本。对六组霍尔、编码器信号及其滤波、逻辑侧共 18 个网络移除 115 个走线和过孔对象。只留 U700.2 处的原有过孔，直接从焊盘和该孔开始布线。原有布局、其他网络、板框和规则保持不变。48 个焊盘通过 30 条新连接布通。

| 传感器网络 | 直线段 | 普通过孔 | 走线合计 |
|---|---:|---:|---:|
| 参考设计 | 96 | 20 | 161.752 mm |
| jhh 候选 | 95 | 18 | 188.389 mm |

候选少用两个过孔，走线长约 16.5%。旧铺铜下有 72 项间距错误。49 块铺铜重建并重开后，原生 DRC 零项、飞线零条，原理图和 PCB 共核对 711 个逻辑引脚。严格格式校验仍有 16 项历史错误，无新增，维持 HOLD。没有验证信号、电源、温升或样板。此前将 U700.2 的原孔也删除时无法布通，人工指定保留该孔及内层出口。全部网络均已有元件布局，本实验不包含整板自动布局。

`node RouteMind/tests/sensors-foc.mjs "本地试验目录"` 在内存中从固定的 fixed.candidate.epcb2 和 jhh-netlists.json 复算，验证错误网表、错孔与孔径拦截。加 --native 后还会读取本次试验存档 sens18-run3.candidate.epcb2、sens18-run3/pcb/PCB1.epcb2、sens3-reflow.json、sens3-netlists.json、sens3-check.json，逐段比较几何结果并调用 CLI 复查格式。使用固定指纹，只核查这批快照。新生成的图元 ID 与存档不同。压缩包不含原工程及原生网表，独立试用请用 demo.mjs。

## 引脚错接回归

运行 `node RouteMind/tests/pins-foc.mjs "PCB1.epcb2" "pins.html"`。输入使用下文固定版本的 FOC840，脚本只在内存中把 BOOT0 的焊盘及走线网络标记为 USART2_RX。单独做几何检查为零项。以完整版本的五个引脚作为对照，定位到 R700.1 和 U700.46，拦截自动修复和布线。没有从原理图自动提取和验证全板网表。正式使用时要独立确认 expectedPads 的来源。

## 跨层回归

当前案例把离线间距提高到 6 mil。先试 4 mil 步长，所有顺序失败后改为 3 mil。备用步长只调整搜索网格，不修改线宽、间距或过孔规格。2 mil 旧实验在原生重铺后仍有两条新增间距错误，不能采纳。

单击走线、焊盘或换层按钮，侧栏按网络对比走线总长、最小线宽、普通过孔数。即使两个方案都通过几何检查，也可用这些数据判断是否增加了绕线或换层。按整网所有分支累计，包含已解析的两点圆弧，未计封装过孔和传播延迟，不等于点对点电气长度。

运行 `node RouteMind/tests/cross-foc.mjs "PCB1.epcb2" "cross.candidate.epcb2"`，输入使用下文固定版本的 FOC840。省略输出路径只在内存中测试。样本在内存中删除 BOOT0 和 USART2_RX 共两个过孔及四段线。给定网络、区域、可选层与新孔规格，算法自动定位端点并重布，两网各使用一个新孔，环宽均约 4.921 mil。其余走线和过孔记录保持不变。输出页面对比的是模拟受损板与重布候选。

实验单独核对 3 mil 新孔环宽和 3 mil 全板环宽，两者不等价。全板实验保留四个旧孔告警。独立的旧孔修复实验只允许扩大外径到 14 mil 以内。三处可试改，第四处将触及 U720.6，因此整批扩环不输出。网页点击 HALL_U_3V 的对应孔环告警可读到边距变化。阈值仅用于回归，不能作为生产约束。跨层候选同样保留原样本的 16 个格式错误，禁止作为制造文件使用。

## 运行流程

在 PowerShell 中将目录替换为实际演示目录。首次试用只需运行前四行。validate 需要电脑已安装嘉立创专业版 CLI。

```powershell
$dir = '演示输出目录'
$cli = 'RouteMind/skills/routemind/scripts/routemind.mjs'
node $cli scan "$dir/repair.epcb2" "$dir/repair.rules.json"
node $cli repair "$dir/repair.epcb2" "$dir/repair.rules.json" "$dir/repair.request.json"
node $cli route "$dir/window.epcb2" "$dir/window.rules.json" "$dir/window.request.json" "$dir/new.candidate.epcb2"
node $cli compare "$dir/window.epcb2" "$dir/new.candidate.epcb2" "$dir/window.rules.json" SIG0 SIG1 SIG2 SIG3
node $cli review "$dir/window.epcb2" "$dir/window.rules.json" "$dir/review.html" "$dir/new.candidate.epcb2"
node $cli validate "$dir/window.epcb2" "$dir/new.candidate.epcb2"
```

退出码 2 代表有检查项或被拦截，1 代表执行失败。repair 和 route 只在给出不存在的 .candidate.epcb2 输出路径且通过离线检查时写文件。复核页面中含 PCB 数据，请在本地保管。

## 从网络名发现疑似断线

给 scan 的规则文件增加 checkNets 数组，例如 `{"clearanceMil":2,"checkNets":["ENCA","ENCB"]}`。检查器根据直线、通孔、已解析焊盘的接触关系分组。若某个网络拆成多组，会列出 OPEN_HINT。铺铜尚未纳入连通计算，可能产生假阳性。网络中只有两组、各有一个可用自由端点时，suggest 才会建议配对。始终核对原理图、真实飞线和开槽。

```powershell
node $cli suggest board.epcb2 rules.json ENCA ENCB
node $cli review board.epcb2 rules.json review.html
```

复核页可以输入位号和焊盘号，如 C100.1，回车定位。点击疑点跳转至对应区域。选择原走线可导出网络级修复范围。该文件用于 repair，断线配对需要另行确认 route 的区域和端点。详见 [Skill 操作手册](skills/routemind/SKILL.md)。

## 实验记录

- [FOC840 固定版本](https://github.com/xiaotian-R/foc840-jlc-eda/tree/4b3ca2b12543d3faac784405152beeafa3f0c81a) 的 PCB1.epcb2 指纹见 [原始测试记录](evidence/foc840.json)。运行 `node RouteMind/tests/foc840.mjs "PCB1.epcb2"`。可追加新文件名以保存 20 mil 故障的候选、网页及 JSON。测试只在内存中注入故障。一个线宽案例恢复到原始字节，6 组位移案例由网络名自动选出与人工指定相同的三段走线。位移案例只要求解决接触，未要求回到原坐标。样本的 2 mil 间距仅供复现实验。
- 嘉立创专业版 4.1.140.8cc86230 对原始 FOC840 和 20 mil 修复副本均报告 12 项 PAD_NET 引用错误和 4 项必填字段错误。未新增错误，仍为 HOLD。未改动旧工程格式或绕过校验。
- window 是无元件、无板框的四层走线试片。4 条连接共新增 26 段直线。原件与候选经 format validate 均为 0 错误、0 警告，另有 1 条跨文档引用无法验证。另一个同层测试中，按输入顺序会堵住狭窄通道，交换顺序后两条网络均布通。
- `node RouteMind/tests/reroute-foc.mjs "PCB1.epcb2" "six.candidate.epcb2"` 在同一固定版本上解析 722 个焊盘、12 个封装过孔、4 个禁布区与一个板框。仅在内存移除 ENCA、ENCB、ENCZ、HALL_U、HALL_V、HALL_W 各一段直线。向算法提供网络名及统一的区域和步长，隐藏端点和被删路径。6 个网络分别从 1 组变为 2 组，复原后均回到 1 组，重布的 6 条直线总计 403.5434 mil。测试逐条对比原始端点、层号和半径。难度限于已有布局中的局部断线。文件 ID 会变化，不能将这个结果当作完整工程重建。
- 保持原来的 2 mil 铜间距，另设 keepoutMarginMil 为 2 时，会提示 PWR_RT3 上 3 段线靠近禁布区，最小余量约 0.9843 mil。它们未越界。该附加规则用于验证提示，不能当作项目固有违规。
- [原生复核记录](evidence/native-foc840.json)覆盖重布、重铺、重开、原生 DRC、飞线、原理图与板图网表对照。与 [完整复现实验](NATIVE.md) 一起阅读。底层翻转器件、部分特殊焊盘与复杂区域尚未支持。原生 autoRouting 接口的写操作只做过模拟测试。实际案例使用本项目的局部布线器。电路拓扑、阻抗、信号完整性、热性能和制造文件仍需独立检查。不可直接投板。
