# jhh · 内存数据线与选通信号复核

对已有完整布线的单根或多根数据线，可从图形界面[指定每条目标总长并另选直段](LENGTHS.md)。下面介绍按整组偏移量规划的方法。

在已有 PCB 上比较一组数据线（DQ）与两条数据选通信号（DQS）的长度。可以查看每个引脚，比较同通道的其他组，按明确的实验目标对整组数据线局部补长。四份独立嘉立创工程分别用于输入、试算、重铺和重开校验。输出保持 **HOLD**。

## 实验发现

输入是 [X86-PC 公开样板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3) 经过[自动布线实验](BUS.md)及[圆孔字段修正](CAM.md)的副本。A/0 组此前使用 3000 ± 6 mil 的试验目标。以下差异来自这份已改动的输入，不能据此认定原作者的设计有误。

1. 在 16 个字节组中核对 128 条数据线和 32 条选通线，所有中心线长度与嘉立创读取结果相符。按名称推测的 B/5、B/6 正负顺序与差分声明相反，另外 14 组未找到选通差分对声明。工具保留所有原始定义。命名、位交换及正负极性须对照引脚表和原理图。
2. 每组取两条选通线的长度均值作为参考。用八条数据线的长度中位数减去该参考，得到本组偏移。仅选择同通道、相同起止器件、相同内层的其他组。至少四组才计算参考中位数和中位绝对偏差 MAD。与参考中位数之差的绝对值超过 50 mil 与 6 倍 MAD 中的较大者时高亮。这是软件筛查策略，不是 DDR 规范。
3. A/0 组的选通均值为 2965.048 mil，组偏移为 +34.607 mil。其余七组的偏移中位数为 +302.237 mil。本次仅在副本试用这个偏移和 ±2 mil 公差，绝对目标约 3267.285 mil。B 通道分开计算，不采用 A 通道目标。

| 核对项目 | 原输入 | 局部补长、重铺并重开后 |
| --- | ---: | ---: |
| A/0 组内数据线最长与最短之差 | 7.118 mil | 1.922 mil |
| 组偏移减去其他七组的中位数 | −267.630 mil | +0.122 mil |
| 飞线 | 0 | 0 |
| 原有封装间距错误 | 50 | 50 |

替换 16 段内层直线，写入 184 段，保留原有转折点、顶层扇出和全部 4,542 个过孔。除目标 8 条外，所测另外 152 条网络的原生长度保持不变。初次布线与旧铺铜产生了 10 项冲突。重铺 94 个铜区后这些冲突消失。只提取铺铜缓存到新副本，重开后逐项核对网表、规则、焊盘、原生图元与 DRC。见[实验摘要](evidence/lanes-x86.json)。

## 复核和试算

使用 PowerShell 7、Node.js 22+ 和嘉立创专业版 CLI。执行前把变量设为本地实际路径与会话编号。按[原生检查说明](NATIVE.md)在隔离的无头离线工程 A 中激活 PCB。把报告放到仓库外的独立实验目录，使用未占用的前缀和文件名。

```powershell
$app = (Resolve-Path 'RouteMind/skills/routemind/scripts/routemind.mjs').Path
Set-Location -LiteralPath $lab
node $app lane-map $boardA | Set-Content -Encoding utf8NoBOM map.json
# 对照引脚表复核 map.json 后继续
node $app capture-lanes $sidA $boardA before map.json
node $app lane-scan $boardA before map.json inspect.html
```

- lane-map 只推测 M_DATA_A0 至 M_DATA_A7 对应 M_DQS_A_DP0、M_DQS_A_DN0 这类命名。其他工程可直接准备 JSON。顶层 lanes 数组中每项为 channel、index、data 和 strobe。channel 为通道名，index 为非负整数。data 列出八条数据线，strobe 按正负顺序列出两条选通线。最多 32 组，不能重复分配网络。
- 在页面点击组号和单个网络高亮走线。图中不显示其他网络和铺铜。上方各组的偏差始终对应输入板。下方可在候选和输入之间切换。选择已经核对过的顶层间距约束区，不能解除禁止区。按工程约束输入目标偏移和容差、走线与过孔外缘间距、焊盘及板边间距，单位均为 mil。核对分组与设计意图后导出 request.json。请求绑定输入板图和分组内容，变更任一项后须重做复核。
- 补长仅支持已连通、无分支、同线宽的顶层贴片焊盘至圆形金属化通孔焊盘路径，每网一个普通过孔，在同一个内层使用整 mil 网格及水平、垂直、45 度路径。原始顶层段保留。只编辑八条普通数据线，拒绝已声明差分、等长或特殊规则的数据线。只补长，不自动缩短。无法整组满足条件时拒绝输出。额外避让矩形可按 [BUS.md](BUS.md) 在请求中指定 avoid。

```powershell
node $app tune-lane $boardA before map.json request.json - preview.html
node $app tune-lane $boardA before map.json request.json tuned.candidate.epcb2
# 工程 B 和 C 均从同一候选文件开始
node $app capture-lanes $sidB $boardB trial map.json
# 在工程 C 重铺并保存为 $savedC，原生报告为 repour.json
node $app isolate-pours tuned.candidate.epcb2 $savedC repour.json isolated.candidate.epcb2 --preserve-unused
# 放入全新工程 D 后再采集
node $app capture-lanes $sidD $boardD final map.json
node $app recheck-lane $boardA before map.json request.json tuned.candidate.epcb2 trial $savedC repour.json isolated.candidate.epcb2 final review.html
```

详见[重铺流程](PCIE.md)。只有已复核过被编辑器清除的未引用嵌入库文档时才用 --preserve-unused。保留三个采集前缀对应的全部本地报告。检查与试算返回 2 表示 HOLD，1 表示拒绝或运行失败。lane-map 成功时返回 0。页面只下载 JSON，不修改工程。

## 有设计参数时估算延时

页面底部可导出与当前输入板图和分组绑定的 delay-model.json。所有数值初始为空，必须填入经确认的数据。用候选重新估算时，先在重开后的工程执行 lane-scan，使用对应页面生成新模板。

- layers 的键为层 ID，值为该层每 mil 的延时，单位 ps/mil。extraPs 为每条网络的封装和过孔等附加延时，单位 ps。不得把未知值默认作零。
- limits 按组号填写 minPs、maxPs 和 strobePs。前两者为数据线相对选通平均延时的上下界，最后一项为两条选通线之间允许的最大延时差。数值来自设计要求。
- 运行 `node $app lane-delay $boardA before map.json delay-model.json`。每网估计延时为各层线长乘该层单位延时后求和，再加对应附加延时。命令只读，使用此模型的数值不会自动修改布线。

样板实验没有这些时序参数。仅对计算方法做了合成数据测试。未做阻抗、耦合、反射、回流、眼图或实板验证。仍有 50 项违规，不能据此生产。

独立测试运行 `node --test RouteMind/tests/*.test.mjs`。完整[实验回放](tests/lanes-x86.mjs)需要本地工程 laneinput、lanetrial、lanefill、lanefinal、相应报告和页面导出的请求，运行 `node RouteMind/tests/lanes-x86.mjs "本地实验目录"`。仓库不分发板图或带有详细几何的页面。
