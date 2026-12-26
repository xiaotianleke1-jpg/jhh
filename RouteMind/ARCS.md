# jhh · 圆弧、原生线长与短线核对

在 [公开 X86-PC 主板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3) 上，接续[格式迁移与差分修复](LEGACY.md)，分别从两个独立项目副本读取原生直线、线长、网表、飞线和 DRC。结果与文件指纹保存在[验证摘要](evidence/arcs-x86.json)。本实验只加载 PCB 和工程清单，未重铺或核对原理图。

## 两类误报

- DP134 的 PCIE7_RXP 有一段 45° 的两点圆弧，长度 7.461275 mil。忽略它会得到两段不连接的走线。计入后得到一个连通分量、零个自由端点，线长 4029.050253 mil。DP127 的 SATA_RXN3 和 SATA_RXP3 分别有 2 和 4 段圆弧，线长 831.592993 和 830.680421 mil。这三条线均与编辑器读数一致。
- DP50 的磁盘直线 4890cb88160b679d 在原生 ID 清单中不存在，按 ID 单独查询也没有对应图元。离线把它作为有效铜形时，最小铜边距为 −1.221 mil。按编辑器加载的对象复算得到 3 mil。这里改变的是参与计算的对象集合，未移动宿主使用的线段。不能据此认定 3 mil 满足制造或信号要求。

## 对照结果

| 项目 | 格式迁移和差分修复后 | 再核对原生直线后 |
| --- | ---: | ---: |
| 磁盘直线记录 | 37614 | 37303 |
| 编辑器直线 | 37303 | 37303 |
| 与编辑器线长一致的差分网络 | 228 / 234 | 234 / 234 |
| 飞线 | 0 | 0 |
| 封装内间距违规 | 50 | 50 |
| 格式错误、警告、提示 | 0、0、1 | 0、0、1 |

仅在新副本中清理 25 个网络上的 311 条失效记录。这些记录都不超过 0.1 mil。另有 32 条这么短的线能被宿主读取，全部保留。每条保留的直线都核对 ID、网络、图层、两端位置、线宽和锁定状态。6 条有长度差异的差分网络均多算了 0.1 mil。线长容差为 0.000001 mil。原生线长对照覆盖 117 组差分对，不覆盖全部电源和普通信号网络。

**仍为 HOLD。** 离线筛查还提示 29 组需核对端点、3 组存在自由端点、0 组有分离图元、2 组含只读圆弧，分类可能重叠。此前记录的 5 组自由端点和 2 组分离图元包含封装原点计算错误造成的误报，详见[焊盘复核](BINDINGS.md)。原生零飞线与离线提示应同时保留。没有制造签核、回流路径或信号完整性结论。

## 避障与手工查看

两点圆弧按起终点和有符号角计算，正角为逆时针。走线间最短距离按直线、圆弧、过孔的几何关系计算。投影显示才使用折线。弧线不作为自动调长或重连目标，不计入平行直线覆盖。中心弧和异常弧拒绝自动差分布线。差分复核页面支持搜索网络并逐段放大圆弧，候选移除的直线显示为红色。全板复核页对含弧网络停用焊盘外长度读数。

在 297 条原有复核记录里，有 8 条可作为只读圆弧、276 条可建立保守避让轮廓。另补入原清单外的 4 个内层实心圆，共 280 个轮廓。覆盖圆角板框、实心铜、部分约束区、特殊焊盘和槽孔。板框用带弦高误差余量的折线，槽孔及复杂焊盘用包围圆。可能拒绝原本可用的空间。保留旧计数以持续提示未完整建模的对象。另有 4 条重复属性、3 条未解析封装和 6 条未匹配的焊盘网络。不能把包围圆当作导电连接或把这些限制当作已解决。

## 在独立副本复现

先按 [旧板复核步骤](LEGACY.md) 准备已激活的 PCB 副本。以下使用 PowerShell 7，变量 `$dir` 指向 scripts 的绝对路径，`$sid` 指向核实过的隔离会话。保存完整 JSON。所有导出脚本只读。先采集输入板的 ID 清单，核对待查询 ID 后再执行全量查询。

```powershell
$app = "$dir/routemind.mjs"
$hash = (Get-FileHash combined.candidate.epcb2).Hash.ToLowerInvariant()
lceda-pro invoke --session $sid --code-file "$dir/native-lines.js.txt" | Set-Content -Encoding utf8NoBOM arclab-ids.json
node $app probe-lines combined.candidate.epcb2 arclab-ids.json $hash line-check.request.json
$query = Get-Content -Raw line-check.request.json
```

在输入和候选各自的会话中执行下列采集操作。两次使用同一份查询清单，前缀分别为 arclab 和 arcfix。把 `$file` 设为该副本的实际磁盘板图。确认加载前后文件指纹一致。

```powershell
lceda-pro invoke --session $sid --code-file "$dir/native-lines.js.txt" --args $query --timeout 260000 | Set-Content -Encoding utf8NoBOM "$prefix-lines.json"
lceda-pro invoke --session $sid --code-file "$dir/native-pair-lengths.js.txt" --timeout 240000 | Set-Content -Encoding utf8NoBOM "$prefix-lengths.json"
lceda-pro invoke --session $sid --code-file "$dir/legacy-net.js.txt" --timeout 240000 | Set-Content -Encoding utf8NoBOM "$prefix-nets.json"
lceda-pro invoke --session $sid --code-file "$dir/native-check.js.txt" --timeout 420000 | Set-Content -Encoding utf8NoBOM "$prefix-drc.json"
lceda-pro format validate --file $file --max-problems 12000 | Set-Content -Encoding utf8NoBOM "$prefix-format.json"
```

输入采集完成后生成候选。仅在新的隔离工程中重开候选，采集第二组报告后执行最后一行。

```powershell
node $app pair-lengths combined.candidate.epcb2 arclab-lengths.json
node $app reconcile-lines combined.candidate.epcb2 $hash arclab-lines.json arclab-lengths.json arclab-drc.json reconciled.candidate.epcb2
node $app recheck-lines combined.candidate.epcb2 $hash arclab reconciled.candidate.epcb2 arcfix review.html
```

在仓库根目录可执行 `node RouteMind/tests/arcs-x86.mjs "试验目录"` 回放本次记录。要求前述报告、两份板图、两个副本子目录和固定样本指纹。完整私有测试目录不随包提供。独立测试执行 `node --test RouteMind/tests/*.test.mjs`。
