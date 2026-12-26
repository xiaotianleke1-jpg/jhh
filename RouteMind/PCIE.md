# 跨层差分布线与 PCIe 复测

## 离线试用

执行 `node RouteMind/examples/demo.mjs` 后打开演示目录中的 pair-cross.html。四层合成样本从四个空焊盘开始，程序在顶层布线、转到底层绕障、再回到顶层。选择 L1、L2 可以检查两侧走线。选择 L15、L16 可以查看内层附近的过孔。图层叠加时不同层的线可能在屏幕上相交。页面是局部几何投影，不显示真实填充铜区。灰蓝是原有图元，青绿和橙黄是目标网络，紫色是窗口内其他任务新增的铜线。避让框作用于所有图层，导出的 JSON 需要通过 CLI 重新运行。

```powershell
$dir = '演示数据目录'
$cli = 'RouteMind/skills/routemind/scripts/routemind.mjs'
node $cli route-pair "$dir/pair.epcb2" "$dir/pair-cross.request.json" "$dir/new.candidate.epcb2" "$dir/new.html"
```

命令写入独立的新文件，返回 2 表示 HOLD。查看 written 并确认没有 reason。返回 1 表示输入或核验失败。实际操作不在已打开的工作工程中覆盖文件。

## 请求

基础字段见 [差分布线说明](PAIR-ROUTE.md)。一对信号使用一个请求对象。多对信号使用数组，每项必须引用同一份原件的 SHA-256，最多 12 对且不重复。按输入顺序串行布线，后面的任务将前面的新增铜线与过孔一起纳入避障。失败不返回半成品。搜索采用前向网格与 45 度转角，不保证覆盖所有可行路径。

以下是合成样本附加的 through 字段，单位为 mil。下单前应使用实际层叠与板厂规则，不能直接套用这些数值。

```json
{"through":{"layers":[1,2,1],"diameterMil":18,"holeMil":10,"minRingMil":4,"pitchMil":32}}
```

- layers 是实际走线经过的信号层，按沿主轴由小到大排序，首项等于 layer。两项表示单次换层，三项表示两次换层。不指定 through 时仅使用单层。
- diameterMil 和 holeMil 分别是盘径、孔径。minRingMil 是最小焊环。pitchMil 是正负两过孔的中心距，须留出对内铜边距及对称扇出所需空间。孔位先按网格搜索。可选 centers 数组逐组提供两孔中点的绝对板坐标。
- 仅支持普通通孔。每次在两个网络上同时插入通孔和对称扇出。检查所有已解析图层的线、孔、焊盘和禁布区。未解析对象与现存铺铜必须依靠原生检查。累计长度仅为平面直线长度，不含垂直孔深、传播延时、耦合或回流路径。

## 从原生 DRC 反馈修正孔位

每次采集都须核对离线副本路径、板号及实际文件摘要。使用 [native-check.js.txt](skills/routemind/scripts/native-check.js.txt) 默认 inspect 产生的完整 JSON。原生回包不含磁盘文件指纹。

```powershell
node $cli route-pair gap.epcb2 jobs.json first.candidate.epcb2 first.html
# 在独立离线副本采集 first-drc.json 后执行
node $cli refine-pair gap.epcb2 jobs.json first.candidate.epcb2 first-drc.json retry.request.json
node $cli route-pair gap.epcb2 retry.request.json retry.candidate.epcb2 retry.html
# 对照断线图与重开的修正版，先分别取得 gap-drc.json、retry-drc.json
node $cli recheck-pair gap.epcb2 retry.request.json retry.candidate.epcb2 gap-drc.json retry-drc.json
```

refine-pair 先重算并核对第一版，再检查通孔对象标识、原生报错与缓存铜区。只在两孔都报错、单次换层、有唯一匹配的四弧对称开窗时，尝试沿布线方向平移整组通孔。上限取 1 mil 与半个网格中的较小值。候选不能自动签核。坐标换算只接受与两孔中心和弧半径都相符的模式，其他情况交人工检查。

## 隔离重铺铜产生的额外变化

只在已核对的测试副本中用 repour-copy 执行重铺。保存、等待实际落盘、关闭重开并独立检查后，若保存同时改写了非预期的元数据，可以执行以下命令。

```powershell
node $cli isolate-pours retry.candidate.epcb2 saved.epcb2 repour.json final.candidate.epcb2
```

程序以重铺前的副本为基础，仅替换已验证归属的有效 POURED 缓存。排除新增显示项、保存元数据和未使用差分对的空选择器变动。若有效规则、铜线、过孔或元件等其他数据改变，拒绝输出。此工具不替代原生重铺，输出后应在新的独立目录打开，复查全部规则、飞线和格式。

## X86 主板实验

同一份 [嘉立创公开示例](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3) 的 PCB 副本，人工注入两处故障。删除 4 个通孔及相连的 8 段扇出线，截短 8 段线头。DP101 从顶层到底层，DP99 从底层回顶层。本次独立实验沿用样本原有的 2 项差分长度报错，未混入其他实验中的长度修整。

| 阶段 | 连接错误 | 飞线 | 新增铺铜间距错误 | 原生错误总计 |
| --- | ---: | ---: | ---: | ---: |
| 原板 | 0 | 0 | 0 | 52 |
| 人为断线 | 8 | 4 | 0 | 60 |
| 首次重布 | 0 | 0 | 10 | 62 |
| 根据间距报告重新布线 | 0 | 0 | 0 | 52 |
| 94 个铜区重铺、保存并重开 | 0 | 0 | 0 | 52 |
| 只保留 94 条铺铜记录的变化，再次重开 | 0 | 0 | 0 | 52 |

初次重布生成 16 条线与 4 个过孔，原生检查发现填充地铜到新增孔只有约 4.9 mil，要求至少 5 mil。程序沿 X 和 Y 轴分别修正 +0.25 和 −0.25 mil。最终四孔中心、孔径和盘径均与注入故障前一致。两对各自新增的平面长度相等，均为每侧约 135.592 mil。

实际保存还清空了 DP158、DP161 的空选择器并新增 13 项显示设置。试验的隔离版保留重铺前的规则与显示设置，只更新有效铺铜记录，通过逐行比对和原生复测。未解析 6921 条记录，另有 16427 条空载荷，格式诊断仍有 6253 个错误、119 个警告和 1 条信息。原生检查剩余 50 项封装内间距问题及 2 项差分长度问题。未核对完整原理图、回流、阻抗、时序、PCIe 眼图或硬件功能。本次仅证明指定故障在此样本上得到了修复。

[验证摘要](evidence/pcie-x86.json)包含请求、文件摘要与复测结果。[回归脚本](tests/pcie-x86.mjs)需要本机的原始板图、各版测试副本、格式诊断与原生记录。源码包未附带第三方板图。
