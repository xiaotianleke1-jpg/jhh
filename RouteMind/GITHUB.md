# jhh 的 AI 画板项目选型记录

2026-12-26 查询公开 GitHub 仓库，检索方向包含 PCB agent、KiCad AI、EasyEDA agent、PCB autonomous、PCB AI design、Altium agent，另核对 KiCad 自动布线工具和嘉立创 CLI。星数以本次 GitHub 搜索 API 快照为准，随时间变化。检索有遗漏的可能。以下只对公开材料作判断，未在本地从需求复刻这些工具的整板设计。

**结论**　能从文字自动完成部分板子的项目已有公开案例。高星的编辑器接入工具与完整开发流程要分开看。针对 jhh，先复现 EasyEDA Agent 的 CH340 成功例，再看四层板失败项。用 pcb-skill 补独立网表检查，用 KiCadRoutingTools 研究高速约束。单次成功无法推算复杂板的一次通过率。

## 从需求到板图

| 项目 | Stars | 已公开的证据 | 使用限制或待证实项 |
| --- | ---: | --- | --- |
| [EasyEDA Agent](https://github.com/zhoushoujianwork/easyeda-agent) | 1,684 | [五个案例](https://github.com/zhoushoujianwork/easyeda-agent/blob/main/docs/showcase-boards.md)记录输入、原生检查和人工介入。CH340 转串口板一次完成、DRC 为零、无人工干预 | ESP32-C3 四层板有两项封装 DRC，锂电板有三次人工介入。五例均未打样通电 |
| [Copperhead](https://github.com/copperheadhq/copperhead#board-routing-optional) | 795 | KiCad 从描述到布局初稿，外置 Freerouting 试布，DRC 后仅并入新线和过孔 | 未配路由器时仍可结束但保留飞线。差分对不自动等长 |
| [EDA Agent](https://github.com/salitronic/eda-agent#demo) | 538 | Altium 演示按规格生成四层圆形 RGB 板，放置 61 颗 LED 并导出制造文件。审查后整对重布 USB | 第二轮有人工提示，作者还建议打样前微调。不能把 Altium 的成果外推到其嘉立创和 KiCad 后端 |
| [EasyEDA Copilot](https://github.com/biosshot/easyeda-copilot) | 240 | 嘉立创专业版内的射频放大器、ESP32-C3 和四层 MIMXRT1011 演示。涉及检查点、重试和 DRC | 视频没有充分证明全程无人操作或射频实测达标 |
| [pcb-skill](https://github.com/daishuge/pcb-skill) | 220 | 嘉立创专业版加 Codex 或 Claude。[案例](https://github.com/daishuge/pcb-skill/blob/main/docs/case-study.md)记录独立网表断言发现 5 网误并 | 案例发布时尚未打样装配。重点借鉴工程检查流程 |
| [kicad-pcb-workflow](https://github.com/hminhphi/kicad-pcb-workflow) | 196 | 两层机器人控制板，两版均零 DRC 错误、零未布。人工审查重排后过孔 102→80，电池到降压电路走线 101→27 mm | 明确有人工复核和路径规划 |
| [AI-PCB-Generator](https://github.com/22507260/AI-PCB-Generator) | 107 | 作者描述自然语言到原理图、自动放置、走线、仿真和 Gerber | 暂作功能线索，复杂设计通过率及硬件可用性待复现 |
| [PCB-Agent-Teams](https://github.com/Zane456/PCB-Agent-Teams) | 90 | KiCad 选型、原理图、布局布线、复核和制造输出。两层 ESP32 继电器板有 114 个封装 | 样例输入含原理图、板框和固定位置，豁免了 3 项焊环问题。[许可为 PolyForm Noncommercial](https://github.com/Zane456/PCB-Agent-Teams/blob/main/LICENSE.md) |
| [嘉立创官方 CLI 案例](https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai) | 53 | 提供提示词以及从原理图到 Gerber、BOM 和坐标的操作方法 | 教程和测试基线，需要 Agent 宿主和 CLI |
| [EasyBoard](https://github.com/gjjjjjjjjjy/easyboard) | 46 | 嘉立创同赛题方向，按阶段核对规格、选型、仿真、原理图、PCB 与制造文件 | 仓库说明固件编译和烧录仍在开发中。重布会改动已有铜线，只能在副本中试 |
| [PCB Flow](https://github.com/NijoP/pcbflow) | 16 | 从 EasyEDA 导入 KiCad 后布线和复核 | 需要工程师参与验收，重点看跨平台数据一致性 |

## 高星基础工具与专项项目

| 项目 | Stars | 借鉴点 |
| --- | ---: | --- |
| [KiCAD-MCP-Server](https://github.com/mixelpixx/KiCAD-MCP-Server) | 4,145 | 给 AI 调用的工具接口，覆盖原理图、摆放、Freerouting、ERC/DRC 及导出。整板效果依赖宿主和流程 |
| [Freerouting](https://github.com/freerouting/freerouting) | 2,432 | 外部自动布线器，适合做固定元件布局的基线，不能独立完成需求和原理图 |
| [kicad-happy](https://github.com/aklofas/kicad-happy) | 2,166 | 设计复核、原理图和 Gerber 分析，适用于独立检查 |
| [Backplane](https://github.com/BackplaneWorks/Backplane) | 1,753 | 人机协作，按图层比较版本、在板上标记并验证制造数据 |
| [Konnect](https://github.com/mixelpixx/Konnect) | 1,468 | KiCad 的本地布线接口，按版本导出 DSN、运行 Freerouting、预览后导入 SES |
| [Kelvin](https://github.com/hridaya423/kelvin) | 1,142 | KiCad 工程交互编辑、长度提示、问题定位 |
| [KiCadRoutingTools](https://github.com/drandyhaas/KiCadRoutingTools) | 1,001 | KiCad，MIT。A* 自动布线、差分对、DQ/DQS 自动分组、过孔长度和传播延时匹配，适合研究复杂板 |
| [NextBoard](https://github.com/LeoKemp223/NextBoard) | 421 | 方案、器件和模块原理图。不能将 BOM 与方案输出计作整板布通 |
| [PCBCraft](https://github.com/tangency-labs/pcbcraft) | 410 | 人和 Agent 共用编辑器，显示未布线连接和改动 |
| [KiCad MCP Pro](https://github.com/oaslananka/kicad-mcp-pro) | 329 | 将只读检查与有写入权限的工具分开 |
| [Seeed KiCad MCP](https://github.com/Seeed-Studio/kicad-mcp-server) | 256 | 追踪引脚连接，批量运行 ERC 和 DRC |
| [pcb-layout-design](https://github.com/zhbi98/pcb-layout-design) | 223 | KiCad 布局约束与专题检查清单，不能直接移用案例中的数值 |
| [easyeda-cli-skill](https://github.com/easyeda/easyeda-cli-skill) | 146 | jhh 当前宿主接入基础，核实当前版本和文档后再调用 |
| [PCBRouteAgent](https://github.com/chip-ai-agent/PCBRouteAgent) | 104 | 把全局策略与局部布线分开，由失败原因驱动下一轮规划。Allegro 支持处于实验阶段 |
| [pcb-router](https://github.com/embeddedci-com/pcb-router#status-01-before-10) | 79 | KiCad 10。按阶段处理 BGA 引出、总线和 FPGA 换脚。作者披露双 BGA 八层密集板仍有约 50 到 65 个未连接项，Windows 尚未验证。 |

## 对 jhh 的选择

### 代码阅读入口

- [EasyEDA Agent 的内部模块](https://github.com/zhoushoujianwork/easyeda-agent/tree/main/internal)包含 connectivity、workflow 与 blocks。先看如何把电路模块和连通性检查放进同一流程。
- [Copperhead 源码](https://github.com/copperheadhq/copperhead/tree/main/src)将 agent、kicad 和 layout 分开。优先研究如何隔离试布线和编辑器写回。
- [KiCadRoutingTools 的布线源码](https://github.com/drandyhaas/KiCadRoutingTools/tree/main/py_router)中优先看 [route_diff.py](https://github.com/drandyhaas/KiCadRoutingTools/blob/main/py_router/route_diff.py)、[length_matching.py](https://github.com/drandyhaas/KiCadRoutingTools/blob/main/py_router/length_matching.py) 与 [rip_up_reroute.py](https://github.com/drandyhaas/KiCadRoutingTools/blob/main/py_router/rip_up_reroute.py)，分别研究差分对、等长与拆线重布。

### 验证顺序

- 在嘉立创里复测整板自动化，先选 [EasyEDA Agent 的 CH340 和四层 ESP32-C3 案例](https://github.com/zhoushoujianwork/easyeda-agent/blob/main/docs/showcase-boards.md)。前者用作小板基准，后者检查工具会不会主动报告未解决的封装问题。[许可证](https://github.com/zhoushoujianwork/easyeda-agent/blob/main/LICENSE)说明主仓库为 MIT，beautify 下的移植文件保留 Apache-2.0。
- 面向复杂板的路由与复核，先读 [pcb-router 的实际限制](https://github.com/embeddedci-com/pcb-router#status-01-before-10) 和 [Copperhead 的外部布线流程](https://github.com/copperheadhq/copperhead#board-routing-optional)。前者的逐网失败解释适合人工接管，后者适合研究如何只合入通过检查的新铜线。
- 如需评估可直接复用的实现，仓库页面标示 [EasyEDA Copilot](https://github.com/biosshot/easyeda-copilot#license) 和 [KiCAD-MCP-Server](https://github.com/mixelpixx/KiCAD-MCP-Server) 为 MIT，[Copperhead](https://github.com/copperheadhq/copperhead) 为 Apache-2.0。许可证范围及第三方组件仍需按选定提交核实。
- jhh 本轮 [FOC840 回归](evidence/sensors-foc.json)只验证已布局的 18 条网络。与上述不同板型的公开案例不能直接比通过率。

## 用高难板判断是否值得移植

- [差分复测](evidence/pairs-x86.json)基于嘉立创公开 X86 主板 PCB。只改动 6 条 LINE，2 条差分长度错误消失，其余 50 条封装内部间距报错维持不变。试验没有运行上述第三方 Agent，没有测试复杂板从零生成。
- 对照 KiCadRoutingTools 时，应分开记录平面内直线长度、过孔传播、叠层、阻抗和时序。jhh 目前只能对已声明差分对进行几何筛查和有限拐角调整，不能据此宣称高速签核。
- pcb-skill 的[案例](https://github.com/daishuge/pcb-skill/blob/main/docs/case-study.md)展示了 DRC 为零仍存在网络误并。建议用独立的原理图引脚表核对原板、重布结果和导出的制造数据。

## 建议用同一块板来比

1. 给各工具相同的器件、原理图、设计规则和禁止修改列表。先在副本注入错误，另留一份无错对照。记录发现数、漏检、误报和未经授权的修改。
2. 在相同的初始布局和待接网络上分别运行。计入放弃、超时、人工干预和规则变更。核对重开后的原生 DRC、未连、网表差异、线宽、长度与过孔数量。
3. 要求复核者能从问题跳到具体引脚，在写回前看清影响，并能拒绝局部改动。保留失败样本。原生检查通过后仍须按电路功能另作电气、制造与实物测试。

jhh 当前扩展官方 CLI 工作流，采用独立实现的几何检查与局部布线。表中其他项目是技术参考。复用代码前要逐项检查对应版本许可、依赖和署名要求。
