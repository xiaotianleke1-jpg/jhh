# jhh · 差分线头诊断与补线

在[焊盘复核](BINDINGS.md)之后，[公开 X86-PC 主板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3)上还剩五个离线提示的自由端点。四个在 USB1 的金属化槽孔焊盘上，另一个在 U5.16 的多边形焊盘上。只看避让包络会漏掉这些导电端点。直接把包络当作铜又会掩盖真的断路。

## 这次实际验证了什么

在独立副本移除五段直线，模拟三个差分对的断路。修复程序获得受损 PCB、该副本的原生报告和已核对范围的请求，未获得移除的线段坐标或完好板图。完好副本用于注入和事后对照。实验数据见[验证摘要](evidence/terminals-x86.json)。

| 独立检查阶段 | 原生飞线 | 连接错误 | 差分长度错误 | 封装内间距错误 |
|---|---:|---:|---:|---:|
| 完好对照 | 0 | 0 | 0 | 50 |
| 人为断路 | 5 | 10 | 1 | 50 |
| 自动补线，重开 | 0 | 0 | 0 | 50 |
| 94 个铜区重铺后 | 0 | 0 | 0 | 50 |
| 保留原库、隔离铺铜缓存后重开 | 0 | 0 | 0 | 50 |

| 差分对 | 修复引脚 | 层 | 每条补线长度，mil | 修复后对内长度差，mil |
|---|---|---|---:|---:|
| DP84 | USB1.11、USB1.12 | 底层 | 26.680 | 0.291 |
| DP80 | USB1.2、USB1.3 | 顶层 | 48.960 | 2.709 |
| DP162 | U5.16 | 顶层 | 19.600 | 0.386 |

五条补线宽度均为 4.5 mil。事后比对确认，新增线的层、网络、宽度和无方向端点与移除的线一致，端点保留六位小数比较。新增图元 ID 独立生成。没有搬动已有走线或修改孔。补线后、隔离铺铜后都核对了 37,303 段原生直线、6,521 个器件焊盘、234 条差分网络长度和 PCB 网表。原生格式检查为 0 错误、0 警告、1 条跨文档引用提示。

**当前为 HOLD。** 原板仍有 50 项封装内间距违规。U5.16 的单层多边形焊盘在文件中没有孔，原生焊盘接口返回圆孔，DRC 将其标为 SMD Pad。本实验按 SMD 端点试算，未核实钻孔输出。不能用零飞线证明实际导通、阻抗、回流、时序、电气或生产合格。

## 先试用离线演示

在仓库根目录运行 `node RouteMind/examples/demo.mjs`，打开输出目录的 terminal.html。演示用的是合成板和模拟的检查报告，与上表的实板数据分开。点击“查看断路”对比走线。勾选“选入请求”，导出 terminal-selection.json，移入演示目录后可再次试算。

```powershell
$cli = 'RouteMind/skills/routemind/scripts/routemind.mjs'
$d = '替换为演示数据目录'
node $cli terminal-scan "$d/terminal.epcb2" "$d/sim"
node $cli repair-terminals "$d/terminal.epcb2" "$d/sim" "$d/terminal-selection.json" - "$d/preview.html"
```

页面仅展示当前层附近的走线、过孔外径、目标焊盘和部分间距区，飞线以虚线表示。按整组差分对导出子集。导出文件不会写入 PCB，需针对相同输入重新运行。页面及报告包含板图数据，请保留在本地。

## 在真实副本使用

适用于已解决旧版格式和封装引用冲突的单板。仅支持当前验证的顶层器件、等轴金属化椭圆槽孔焊盘和无显式孔的直边凸多边形 SMD 焊盘。限定为已声明差分对中一个现有线头到一个特殊焊盘的局部断口，支持直线或单个 45° 转角。不改线宽、不换层、不移动旧铜、不改等长组。保守避让可能拒绝实际可用路径。

1. 将工程放入独立离线目录，核实为 CLI 启动的无头会话，激活对应 PCB。准备好会话 ID、板图文件路径和未使用过的报告前缀。命令只读取当前副本，检查会话、目标板图、文件指纹、直线几何和线长，采集六份 JSON。结束时检查磁盘摘要，采集过程中禁止编辑或切换标签。
2. OPEN 要求原生飞线的两个 ID、网络、图层、位置、长度及成对的 DRC 连接错误吻合。AT_PAD 表示线头与同网焊盘中心重合且没有该网断路报告。REVIEW 需手工处理。后两者均不授权补线。自由线头统计只覆盖已声明差分对，不能用于统计全板全部故障。
3. 参照[请求实例](evidence/terminals-x86.json)的 request 对象，填写输入摘要、已复核的忽略数和空载荷数，逐项确认引脚与网络。规则取板图定义。此次默认差分规则名为 85OHM，最大长度差 5 mil。试验另设单条新增长度上限 60 mil、最小异网走线间距 5 mil。这些数值只适用于本次试验。DP80 经过仅设置 SAFE 的 BGA 约束区，本次核对区域选择器及间距矩阵后明确列入 regions。对该区域的异网过孔和其他避障采用矩阵最大值 8 mil。该分支只支持本次验证的 13 行间距表布局。未列出的约束区继续避让。禁止区域不能豁免。多边形与接口孔信息不一致时默认拒绝，仅在明确核对后才接受单项 reviewPolygonHole。
4. 先生成预览，核对后按需要导出子集。生成候选采用独占新文件，任一目标失败不写入部分路径。将候选放进第二个独立工程，保持 PCB 文档 UUID 一致，在新会话激活 PCB 并重新采集。检查原生飞线和连接错误确实消失，拒绝额外 DRC 变化。

```powershell
node $cli capture-terminals $sid $damaged before
node $cli repair-terminals $damaged before request.json - preview.html
node $cli repair-terminals $damaged before request.json fixed.candidate.epcb2
# 第二个工程中的板图必须与候选文件完全一致
node $cli capture-terminals $sid2 $secondFile after
node $cli recheck-terminals $damaged before request.json fixed.candidate.epcb2 after review.html
```

六份报告分别以 -net、-pads、-drc、-lines、-lengths 和 -fmt 结尾，扩展名为 .json。原生报告本身不保证与磁盘文件绑定，调用方仍需确认没有未保存编辑。命令退出码 2 表示成功完成相应检查或试算，但仍须复核。退出码 1 表示拒绝或运行失败。

## 重铺后防止引入其他变更

按[重铺隔离流程](PCIE.md)另用第三个副本执行 native-check 的 repour-copy 并保存。此次编辑器保存时移除了 14 份未被其他保留记录引用的内嵌库文档，新增 13 项显示记录，清空两个未使用的差分选择器。默认提取会拒绝缺失的库文档。下面的可选参数仅允许保留原文件中被编辑器整份移除且未发现引用的库文档。部分删除、引用残留或活动规则改变仍拒绝。输出只替换原板上已有归属的 POURED 缓存。使用第四个独立工程采集和复查隔离结果。

```powershell
node $cli isolate-pours fixed.candidate.epcb2 $saved repour.json isolated.candidate.epcb2 --preserve-unused
node $cli capture-terminals $sid4 $fourthFile isolated
node $cli recheck-terminal-pours fixed.candidate.epcb2 after $saved repour.json isolated.candidate.epcb2 isolated --preserve-unused
```

独立测试运行 `node --test RouteMind/tests/*.test.mjs`。完整复测使用 `node RouteMind/tests/terminals-x86.mjs "本地实验目录"`，依赖[回放脚本](tests/terminals-x86.mjs)中指定的 pinfix、tipcut、tipfix、tipfill 和 tipfinal 项目副本及报告。原始板图和全量快照不随代码包分发。
