# jhh · 从 PCB 复核到制版输出比对

对于符合条件的四瓣接地安装孔，另见[逐孔退让和制版差异验证](MOUNTS.md)。

以[公开 X86-PC 主板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3)的[内存布线实验](BUS.md)重铺结果为输入。在本地嘉立创 EDA 专业版 4.1.140.8cc86230 运行，使用三个独立离线工程。所有结果保留 HOLD。对照[实验摘要](evidence/cam-x86.json)和[回放程序](tests/cam-x86.mjs)。

## 可以修改的字段

F_USB1 和 F_USB3 的 1 脚共用一条库焊盘定义，孔类型为 ROUND，宽 43.308 mil、高 31.4961 mil。安装版本的 `lceda-pro doc format --class-name THoleDef` 说明圆孔的宽高均应为直径。焊盘 API、飞针测试文件与金属化钻孔文件均指向约 31.4961 mil，即 0.800 mm。候选仅将该条记录的宽改成 31.4961，其他内容原样保留。此修正消除了两项字段异常，没有改变导出钻孔。仍须根据实际连接器的规格书和工艺确认孔是否合适。

在两个独立工程重开该候选，两次均与输入的 18 个文件比对。钻孔与飞针结果保持不变。12 层光绘文件存在编号或未使用的光圈定义差异。比较时去除生成时间，按绘图顺序将每次光圈选择替换为实际定义，保留宏、极性、位置与绘图指令。两次有效指令均与输入一致。ZIP 压缩字节会变化。

## 保留的问题

| 复核对象 | 证据 | 建议 |
| --- | --- | --- |
| PR26 等 14 个器件，42 项 DRC | 两端属于不同网络，顶层 Gerber 中间矩形与两端各重叠 1 mil | 对照原理图确认是否有意用铜片短接。直接删除可造成断路 |
| MH5、MH7，8 项 DRC | 封装多边形接触孔边，两处在非金属化钻孔文件中均为直径 4 mm | 确认接地、孔边留铜与板厂加工要求 |
| 81 个多边形焊盘 | 源文件没有孔，接口返回圆孔。飞针文件孔径为零，钻孔中心列表中没有对应孔位 | 保留接口差异提示，中心核对未覆盖全部轮廓相交情形 |

逐项保留原有 50 项间距错误，全板飞线为 0。没有修改 DRC 规则、跳线或安装孔。未验证原理图、实际生产、装配或电气功能。飞针文件是测试输入资料，未执行实物飞针测试。

## 操作步骤

使用 PowerShell 7 和 Node.js 22+。按[原生检查说明](NATIVE.md)准备隔离的本地工程副本 A，激活待查 PCB，核对项目路径、板图 UUID 和会话 ID。以下变量分别替换成本机的离线项目会话与相应 pcb 子目录下的文件。命令从仓库根目录执行。请使用仓库外的实验目录和新前缀。采集时不要编辑、保存或切换页面。

```powershell
$app = (Resolve-Path 'RouteMind/skills/routemind/scripts/routemind.mjs').Path
Set-Location -LiteralPath $lab
node $app capture-cam $sidA $boardA before
node $app cam-audit $boardA before review.html
```

页面可按位号、网络筛选封装，查看曝光重叠、钻孔及接口差异，导出复核笔记。展开顶部制版文件核对，确认共享的全部实例后，导出请求 JSON 保存为 request.json。请求只有当前板图 sha256 和 pins 数组，示例见实验摘要。以下步骤只针对明确要规范化的引脚组。将新候选放进另一份独立工程 B，保持 PCB 文档 UUID 不变，再次激活并采集。

```powershell
node $app normalize-rounds $boardA before request.json round.candidate.epcb2
# 工程 B 中的 $boardB 须与 round.candidate.epcb2 字节完全一致
node $app capture-cam $sidB $boardB after
node $app recheck-rounds $boardA before request.json round.candidate.epcb2 after
```

退出码 2 表示步骤完成、结果待复核，1 表示拒绝或失败。输出文件采用新建模式。capture-cam 会生成以 -net、-pads、-drc、-fmt、-lines、-lengths 和 -cam 结尾的 JSON 文件。最后一份含完整制版包，禁止将其当作公开摘要。脚本不会下单、保存工程或修改当前板图。

## 核对范围

- 以 PCB 画布原点换算输出坐标。1,066 个器件、6,521 个物理焊盘与飞针文件逐项定位。此版本的 DIP 项在飞针文件中成对重复，必须内容吻合。飞针文件中的网络别名可能与网表不同，网络身份取自原生 PCB 网表和焊盘映射。
- 检查 1,093 个金属化焊盘孔（含 48 条 G85 记录）、4,542 个过孔、15 个非金属化焊盘孔及 9 个圆形挖空。过孔单独文件与金属化总表分别复核，计数只算一次。匹配坐标与直径容差为 0.001 mil。非零槽长还检查角度。
- 仅支持本次验证的绝对毫米坐标、带小数点的钻孔行、4.5 光绘格式、顶层矩形直接曝光及当前导出器的文件命名和指令。包含未支持语法、特殊层极性、重复位置、偏心孔或缺失证据时可能拒绝处理。非通用 Gerber 渲染器。
- 规范化只接受已定位、未锁定、未分组、金属化圆孔，宽大于高且高与实际导出孔径一致，所有引用实例必须同时指定。重新打开后比对网表、焊盘、规则、格式计数、DRC 记录、飞线和制版文件，不自动覆盖原工程。

独立测试运行 `node --test RouteMind/tests/*.test.mjs`。完整实验运行 `node RouteMind/tests/cam-x86.mjs "本地实验目录"`，依赖 camprobe、camfix、camtest 三份工程和采集文件、ddr-poured.candidate.epcb2、cam-request.json 与 camfix.candidate.epcb2。公开仓库不包含原始板图和制版包。
