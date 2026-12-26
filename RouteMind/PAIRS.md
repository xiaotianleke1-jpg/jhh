# jhh 差分对检查与拐角修整

## 实测

从 [EasyEDA Viewer 的 X86-PC 示例](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3) 取工程清单和 pcb/PCB.epcb2，在独立的无头离线目录中对照原板和候选。PCB Git blob 是 f787360af67101267652d01bdabec904a573edf7。两次检查都使用嘉立创专业版 4.1.140.8cc86230。没有加载原理图、实物或重铺铜。原板和候选的文件摘要、操作对象及结果见 [回归记录](evidence/pairs-x86.json)。

| 差分对 | 调整网络 | 直线总长差，mil | 最小线或过孔铜边距，mil | 原生差分长度错误 |
| --- | --- | ---: | ---: | ---: |
| DP163 | M_B_CLK_0N | 1.980957 → 0 | 5 → 5 | 1 → 0 |
| DP165 | M_DQS_B_DN6 | 0.194848 → 0 | 4.5 → 4.5 | 1 → 0 |

两次原生飞线都是 0。两个原生报告中的 50 项封装内间距问题除动态编号外逐项相同。格式检查各有 6253 项错误、119 项警告和 1 条信息，完整比对未新增问题。未解析 6921 条记录，另有 16427 条空载荷记录。几何扫描还发现 DP50 有局部接触疑点，原生检查没有对应结果，保留原走线待核实。当前状态为 HOLD，不能据此下单。

## 在本机只读检查

用 Node 22 以上版本，从仓库根目录执行。limits.json 可先填 {}。如有项目依据可设 name、maxSkewMil、minWidthMil、minGapMil、maxGapMil、maxUnpairedMil 和 maxViaDifference。计算平行重叠时须同时给出间距上下限。仅按同层平行直线的有效投影并集估算，未建模屏蔽物与耦合强度。间距统计不含焊盘。长差显示保留六位小数。

```powershell
$cli = 'RouteMind/skills/routemind/scripts/routemind.mjs'
node $cli pairs board.epcb2 limits.json pairs.html | Set-Content -Encoding utf8 pairs.json
```

网页可离线搜索网络，切换整对视图与最近间距。各层叠加，仅显示目标对，悬停可查看图层。图中红色是将被改动的原线，白色细线是候选中心线。HTML 含网络名称和几何数据，请与原始设计一同保管。

## 离线试算并复测

在独立目录中使用 native-check.js.txt 的只读 inspect 输出完整 JSON。先确认同版文件摘要、飞线已启用且为空、原生错误的网络和长度与本地解析一致。该版本原生 errData.value_P/N 的比例需与本地直线长度换算相符，不符即拒绝。原生报告本身不含文件指纹，须由操作者核对采集目录与时间。

示例仅针对上述固定文件。4.5 mil 和 4 mil 分别是本次试验的局部最小间距下限与端点位移上限，不是通用的电气设计规则。

```json
{"names":["DP163","DP165"],"sha256":"9abe04a1c69404883698c2c743ec58fa5d64f05d12e667b0e1381b68d831c101","acceptIgnored":6921,"acceptDeleted":16427,"maxStepMil":4,"clearanceMil":4.5}
```

```powershell
node $cli tune-pairs board.epcb2 before.json request.json
node $cli tune-pairs board.epcb2 before.json request.json new.candidate.epcb2 compare.html
```

每对仅调整一个 45 度斜段和同宽的两条直角方向邻线，固定外端点。沿两条轴各移动 d 时，路径长度改变量的绝对值为 (2 − √2) × d。检查已解析的近邻、焊盘、过孔与禁布区，拒绝已锁定、分组、另有等长组、拓扑异常或压低对内最小间距的候选。原始规则和网络数据保持不动。退出 2 表示只供复核，返回 written 才能判断是否已写入副本。退出 1 表示失败。

在新离线目录放入相同清单和候选，独立重开后再次运行原生 inspect，保存 after.json。以下回归脚本只适用于这个样本，需要 lceda-pro 可用。

```powershell
node RouteMind/tests/pairs-x86.mjs board.epcb2 before.json new.candidate.epcb2 after.json
```

仍须独立核对未解析对象、原理图引脚、重铺后间距、阻抗、回流连续性及传播延迟。程序没有验证这些条件，不应以几何等长或原生 DRC 部分改善代替硬件验收。
