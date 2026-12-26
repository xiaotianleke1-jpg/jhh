# jhh 原生实验记录与复现步骤

测试基于 [FOC840 固定提交](https://github.com/xiaotian-R/foc840-jlc-eda/tree/4b3ca2b12543d3faac784405152beeafa3f0c81a/hardware/FOC840)，使用中国大陆版嘉立创 EDA 专业版 4.1.140.8cc86230。测试对象为完整工程副本，21 张原理图页和一张 PCB。板图 SHA-256 及原生复核摘要保存在 [native-foc840.json](evidence/native-foc840.json)。[源项目资料许可](https://github.com/xiaotian-R/foc840-jlc-eda/blob/4b3ca2b12543d3faac784405152beeafa3f0c81a/RIGHTS.md)未给硬件统一的开源许可，源码包不附带原工程、改造板图或带料号的网表。

## 原生实验结果

| 检查阶段 | 原生间距错误 | 原生网表错误 | 说明 |
| --- | ---: | ---: | --- |
| 未改动的基准副本 | 0 | 1 | 同版本回读 |
| 2 mil 局部间距的跨层候选 | 10 | 1 | 计算填充尚未重建 |
| 上述方案重铺后 | 2 | 1 | 两处走线到过孔间距约 5.5、5.3 mil，未通过 |
| 6 mil 局部间距的跨层候选 | 4 | 1 | 4 mil 网格失败，3 mil 网格成功 |
| 重铺 49 块铜区并重开 | 0 | 1 | 飞线 0，所有导线及过孔参数保持不变 |
| 仅修正通道标识并在另一份完整工程打开 | 0 | 0 | 原生布尔检查通过，详情为空，飞线计算开启，飞线为 0 |

注入故障只涉及 BOOT0 与 USART2_RX，两条网共移除四段线与两个过孔，保留其他图元。重新生成六段线和两个孔。6 mil 为本实验的局部近似间距，并非对整份工程规则矩阵的替代。没有调整原生 DRC 的检查项或间距规则。原理图和 PCB 原生网表都含 233 个器件和 711 个逻辑引脚，其中 25 个空网。磁盘 PCB 中 718 个器件焊盘对应 711 个引脚，7 个编号各有两个实体焊盘。另有 4 个独立空网焊盘，合计 722 个。

修复前，针脚到网络的映射已一致。额外的隔离副本经编辑器同步后，仅 233 条 COMPONENT 的 Channel ID 改变，另有 PCB 文档时间和客户端标记改变。jhh 的专用修复器只替换这 233 个值。与原生同步结果逐行比对，只有 DOCHEAD 不同。随后在独立工程重新打开 jhh 输出，采集两份新网表与原生检查结果。

**当前仍为 HOLD。** 基准与最终候选在严格 format validate 下均有 16 个错误，另有 1 项外部板号信息。旧版偏好和显示字段缺失 4 项，U131、U132、U133 的封装过孔映射共 12 项引用报错。独立反例中，填充偏好字段并将这 12 个 PAD_NET 改为 FOOTPRINT_NET 后，严格格式错误归零，但产生了 36 条新的原生间距错误。该转换已弃用。未打样，未上电，未进行 EMI、热或高速信号签核。不能把这个案例外推到从零自动完成整块控制板。

## 复现

1. 取固定提交中 hardware/FOC840 的完整目录。将整个目录复制到互不重叠的离线测试目录。开始前关闭这些副本的会话，保留原件。核对 PCB 指纹、板号、图页和版本。
2. 从仓库根目录运行 `node RouteMind/tests/cross-foc.mjs "reference/pcb/PCB1.epcb2" "six.candidate.epcb2" "injected.epcb2"`。脚本在内存中删除指定六个对象，按网络名重布并复检，输出使用全新文件名。ID 每次随机生成，跨次运行不比较新图元 ID。跨层测试另有 3 mil 全板环宽的假设实验，与这里的路线测试分开判定。
3. 将候选放入独立副本 six 的 pcb/PCB1.epcb2，工程文件为 six/FOC840.eprj3。保留 six.candidate.epcb2 用于对照。先运行 validate 并记录结果。本次实验在明确已知历史格式问题的隔离副本中进行诊断，不可用此结果覆盖原工程。
4. 用 CLI 的 open --headless --mode offline 打开测试工程。通过 session list 确认路径、模式、会话存活和来源。用 DMT_EditorControl 的 openDocument、activateDocument、waitForDocumentReady 打开并激活相应 PCB。在每次重开后查询新的会话和工程标识。具体调用见 [操作手册](skills/routemind/SKILL.md) 的原生检查与引脚复核一节。
5. 使用 native-check.js.txt 在 six 中重铺，保留完整回包为 six-repour.json。关闭独立会话并核实磁盘内容，使用 check-repour 检查范围。重开后采集 six-reopened.json 与 six-netlists.json。保留原始 CLI 回包，不能仅复制内部 value 数据。检查只有一条 Import Changes 网表错误及对应通道标识差异。
6. 使用 fix-channels 生成新文件。把它放到来自原版的另一份完整副本 jhh-test 的 pcb/PCB1.epcb2。重新打开后采集 jhh-netlists.json 与 jhh-check.json，核对前后哈希。用 native-audit 和 validate 交叉判定。源文件与候选流转时，不能复用旧网表或旧 DRC 结果。
7. `node RouteMind/tests/native-foc.mjs "本地试验目录"` 用于复核上述完整实验快照。除前述文件和目录，还读取 reference 副本的 eda-stage.js.txt 只读输出 ref-drc.json、旧版 2 mil 对照的 v3-repour.json 和模拟移除对象后的 injected.epcb2。该命令会调用已安装的嘉立创 CLI 格式检查，不会创建、编辑或打开工程。仅有摘要时无法复跑原生实验，须从固定样本独立采集。
