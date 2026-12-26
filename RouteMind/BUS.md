# jhh · 点对点总线布线与人工避让

在两个已有器件之间，按嘉立创飞线找出未连接的普通网络，联合安排顶层扇出和通孔，再在一个指定内层寻找路径、调整长度。适合在原有板图上试算一组完全未布的点对点数据线。保留原始走线、封装、规则和网表。所有结果均为 **HOLD，等待工程复核**。

## 测了什么

[公开 X86-PC 样板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3) 经过[前序复核](TERMINALS.md)后，在隔离副本中人为删去 CPU1 至 DIMMA1 的 M_DATA_A0 到 A7 共 734 段直线和 8 个过孔。其余布线与铺铜缓存保留。输入请求包含两个位号、约束和目标，没有指定网络名、引脚、路径、过孔位置或旧走线。算法不读取完好对照板。

| 嘉立创独立工程 | 飞线 | 原生 DRC | 观察 |
| --- | ---: | ---: | --- |
| 清空 8 条网络 | 8 | 66 | 多出 16 项连接错误 |
| 生成 242 段线和 8 个通孔 | 0 | 113 | 新线与旧铺铜冲突 58 项，新孔与旧铺铜冲突 5 项 |
| 重铺全部 94 个铜区 | 0 | 50 | 上述冲突消失 |
| 仅提取铺铜缓存并重开 | 0 | 50 | 原有同封装间距错误逐项保留 |

新路径在补长前的组内极差为 446.441 mil。调整后嘉立创读取的 8 个长度为 2994.252 至 3001.370 mil，极差 7.118 mil。新网络间直线与过孔的最小边缘间距为 4.170 mil，相对已有直线、圆弧与过孔为 4.044 mil。这两项统计不含铺铜、板边和焊盘。重开后核对 36,811 段直线、4,542 个过孔、6,521 个焊盘及原有差分线长。格式检查剩一条 META.board 信息。

本次选用 **3000 ± 6 mil 作为几何实验目标**。线长为顶层加内层的中心线长度，不含过孔垂直传播时间。未调整数据选通信号，未检查与选通信号的时序关系、封装延迟、阻抗、参考层连续性、串扰、供电完整性或实板读写。样板没有可供对照的完整原理图。仍有 50 项错误，不能据此下单。

## 操作

使用 Node.js 22+ 和嘉立创 EDA 专业版 CLI。参照[离线采集说明](TERMINALS.md)，每一步都将板图放在独立的本地工程目录，激活正确 PCB。确认工程副本间 PCB UUID 一致、项目 ID 各不相同，无未保存的编辑。不要在个人正在编辑的工程中试跑。运行命令前将变量换成本机路径和 CLI 会话 ID，前缀及输出文件均须未使用。

1. 在独立工程 A 采集输入。按[实验摘要](evidence/bus-x86.json)中的 request 对象单独准备 request.json。sha256、acceptIgnored 和 acceptDeleted 按实际检查结果复核。from 与 to 分别为顶层贴片器件与金属化圆孔器件的位号。可通过 nets 数组缩小范围。pitchMil、widthMil、diameterMil、holeMil 分别为扇出节距、线宽、过孔外径和钻孔直径。clearanceMil、holeGapMil、padGapMil、edgeMil 分别为走线、过孔外缘、焊盘和板边的避让距离。layer 填信号内层 ID。stepMil 为网格步长，marginMil 为搜索留边。targetMil 与 toleranceMil 指定单线长度窗口。region 只允许单独审阅过的顶层间距约束区，不能去除禁止区。禁止将实验参数直接用于其他设计。
2. 在本地复核页点击网络查看两端引脚和过孔，切换扇出、内层与接收端。底图仅示意局部铜线，不显示全部障碍。可框选最多 32 个跨层避让矩形，导出请求后针对同一输入重新计算。avoid 使用 [左, 下, 右, 上] 的板图 mil 坐标。原页面保留原路径。实验中避开一段补长线后重新生成 254 段线，极差 6.348 mil，第二版仅做离线几何检查。封住扇出区则拒绝输出。
3. 在独立工程 B 打开候选。capture-bus 读取六份常规报告及过孔与长度报告。工程 C 也从同一候选开始，按[重铺流程](PCIE.md)在副本执行 repour-copy，保存原生报告与板图。只有明确核对过编辑器移除的未引用内嵌库文档时才可用 --preserve-unused 保留原库。隔离后的候选只替换具备归属的铺铜缓存。
4. 新建工程 D 打开隔离结果，重新采集并校验。重算必须与候选逐字节一致。程序只允许新增由旧铺铜与新图元共同引起、重铺后消失的间距错误。其他 DRC 或飞线变化、工程混用、过孔几何与原生长度不符均拒绝。

```powershell
$cli = 'RouteMind/skills/routemind/scripts/routemind.mjs'
node $cli capture-terminals $sidA $boardA before
node $cli route-bus $boardA before request.json - preview.html
node $cli route-bus $boardA before request.json routed.candidate.epcb2 | Set-Content -Encoding utf8 route-report.json
node $cli capture-bus $sidB $boardB routed route-report.json
# 工程 C 重铺并保存后执行
node $cli isolate-pours routed.candidate.epcb2 $savedC repour.json isolated.candidate.epcb2 --preserve-unused
node $cli capture-bus $sidD $boardD reopened route-report.json
node $cli recheck-bus $boardA before request.json routed.candidate.epcb2 routed $savedC repour.json isolated.candidate.epcb2 reopened review.html
```

退出码 2 表示完成对应步骤并等待复核，1 表示拒绝或执行失败。PowerShell 建议使用 7+ 以 UTF-8 无 BOM 保存 JSON。候选和页面采用独占新文件。报告、工程与含几何信息的页面留在本机。

## 边界与复测

当前仅支持每组 1 至 16 个网络，一端顶层贴片焊盘，另一端金属化圆孔。每网一条未锁定的原生飞线，两端各一项原生连接错误。拒绝已有走线、多分支、网络类特殊规则、差分和已声明的等长组。仅支持已核对的默认规则与 13 行间距表。算法按节距生成通孔候选并联合选址，以 0.5 或 1 mil 的网格搜索内层，尝试多个布线顺序，限制 1200 万格。最后按连续几何重新检查。搜索有上限，失败不代表无解。不会移开已有走线或只写出半组。

运行 `node --test RouteMind/tests/*.test.mjs` 进行独立测试。[完整回放](tests/bus-x86.mjs) 使用 `node RouteMind/tests/bus-x86.mjs "本地实验目录"`，需要 tipfinal、ddrempty、ddrroute、ddrfill、ddrfinal 和相应板图与采集文件。仓库只提供脚本和去除原始几何的实验摘要。
