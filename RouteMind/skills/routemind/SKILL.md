---
name: routemind
description: 嘉立创 EDA 专业版高密度 PCB 走线检查、局部修复、指定器件自动布局与布线，或在独立副本中按网络组调用官方 CLI 并复查。用于已有工程与设计规则的 PCB，不负责从零选型、原理图生成或电气签核。
---

# jhh · RouteMind

处理 D10 系列时先按[球位复核](../../DDR-CALIBRATION.md)运行 `node examples/ten-calibration.mjs --audit 工程.eprj3 新目录`。D10P 和 D10P-R 含 H1 误接地及 J2 漏接，只有历史对照价值。D10Q 已纠正，仍缺参考电压。必须分开报告原生 DRC、球位检查及未验项目，不得按此表改动其他芯片或用户原件。

需要复核回流路径时，先确认信号层及相邻参考层，按[参考铜检查](../../DDR-RETURN.md) 在 RouteMind 目录运行 `node examples/ten-return.mjs --audit 工程.eprj3 信号层号 参考层号 新目录`。仅在离线副本检查，报告网名、覆盖范围、跳过项、最长中段坐标、默认或当前规则结果及局限。不得根据投影宣称信号完整性通过。自动移线仅用于独立 D10P 试验。

使用公开样板的十层练习见[嘉立创十层复现](../../TEN-LAYERS.md)。区分改层练习和[原生十层 HDI 局部补线](../../TEN-HDI.md)。八个字节组均缺线时，必须有工程对应的八组指定平面长度。不得把练习中使用的选通对均值当成实际设计约束。用 `--length-targets` 仅生成预览。执行只使用手工核对过的请求，并检查全部原有盘中孔和目标表。分别报告试算、独立重开与制版核对的实际结果。

[D10B 与 D10P](../../DDR-POWER.md) 从空板进行两个字节组匹配、DDR 局部电源及光绘复核。`node examples/ten-power.mjs --check` 验证固定版本。`--run 新目录` 会对独立副本重新采集。试验规则及等长读数不能证明阻抗、时序或实物功能。列出参考铜待查段和默认规则结果，禁止投产。

[D10 双 BGA 信号试验](../../DDR-TEN.md) 用 `node examples/ten-ddr.mjs --kit 新目录` 从零生成十层 DDR3L 信号练习。必须并列说明默认规则和 D10 规则的结果、322 个未分配焊盘、4 个预留层。不能上电或投产。不要把试验规则移植到用户工程。

[从空板生成 K10](../../KELVIN.md) 适用于十层四线电阻测试板。在 RouteMind 目录用 `node examples/ten-kelvin.mjs --kit 新目录` 生成工程。`--check` 只核对已发布的验证摘要和生成数据。重新采集用 `--run 新目录`。故障样本只做反例，勿用于生产。请区分专用样板生成、已有工程补线和高速板电气验证。

[十层联合补线](../../TEN-JOINT.md)面向在同一输入中同时缺少两个通道共 128 条完整数据线的情况。核对双通道表的端点、孔、层及间距。只从联合总览导出请求，两个通道必须一起重开复检。用 `inner-resume.mjs` 核对中断状态，`inner-compare.mjs` 比较恢复记录。仅在固定公开练习中使用已核验的样板约束。

用户要求同时控制两通道的全宽参考铜时，在两张完整长度表中都设置 `"referencePolicy": "full-width"`。用 `--reference-layer` 指定与所有走线层相邻且已核实用途的铜层 ID。先生成预览，核对工作层、端点、净距、选线和两份投影记录。只在副本按已确认请求执行重铺。原始板、未补线对照、补线板分别测量。出现中途投影漂移或无法用对照解释的端点差异时停止。报告剩余区间和涉及网络数，结合 `reference.html` 逐网检查。投影仅用于定位几何疑点，保留 HOLD。

[窄口分流与精调](../../TEN-JOINT.md)的 `autoSlot` 只能生成预览。核对候选网、展开后的分层和备用出口，不能在执行请求中保留未展开的自动选择。精调使用各通道的 `precisionMil`，最小 0.001 mil。按宿主逐网读回值报告，分开说明平面目标、全宽参考铜和实际时序。可在 `demo/ten-joint.html` 比较四次试布。格式试验仅适用于指定公开副本，须核实属性、双网表、规则明细和制板输出，勿在普通用户板上自动改写旧数据。

[十层双通道练习](../../TEN-LAYERS.md#在同一块十层板保留双通道-128-条数据线)按 A、B 两次补线，复核同一块板的结果。表中有 `corridors` 时，逐网检查出口、连接器、最窄截面、备用内层及每层净距。改动约束必须重新生成预览和确认，不能复用旧候选。多层投影必须让参考铜层与所有参与走线层相邻。样板的层选择和窄口设置依赖手工约束。

需要核对相邻层时，先从工程的物理叠层核实铜层 ID。用 `reference-review.mjs 已复核目录 相邻层ID 新目录` 在本机生成逐网图。中心线和整个线宽的待查值分开列出，明确两端与中途的统计范围。若用户需要试调，按[相邻层复核](../../TEN-LAYERS.md#相邻层铺铜复核)增加 `--reference-layer`，先预览、核对请求，再在副本执行。光绘几何覆盖不证明回流路径或电气性能合格。遇到重叠锁定孔、微小扇出分支、孔内短线时，单独解释位置与长度统计，请用户核对后再处理。不要把公开样板的锁定孔假设沿用到用户工程。试用包的 `demo/ten-review.html` 用于离线查看实测记录。

八层、十层任务先读[多层求解器](../../MULTILAYER.md)。没有工程时可在 Windows 包运行 `node solver/run.mjs solver/jhhsolver.exe 10 新报告.json` 并查看 `demo/10-layers.html`。这是合成障碍测试。真实工程核对 PCB 的 LAYER_PHYS、独立重开的启用层、物理叠层和制版文件。不得把隐藏层当成停用层。遇到缺层、盲埋孔或不完整焊环，停止自动改线并说明原因。

用户要试用或验收功能，又没有提供工程时，在 RouteMind 目录运行 `node examples/acceptance.mjs all --check`。需要交互演示时去掉 `--check`，给出程序打印的页面路径。分别解释合成案例的检查结果、尚待原生复核的候选、通道封死时拒绝生成的原因。不得把合成图形或预期拦截当成实际工程的 DRC 结果。详见[验收表](../../ACCEPTANCE.md)。

用户要核实六层板的布线表现且未提供工程时，在 RouteMind 目录执行 `node examples/memory-review.mjs --check`，按实际输出解释结果。需要图表时去掉 `--check`。区分新线最大绝对偏差和包含保留线的整组极差。每个字节组有自己的推算目标。注明这是已采集数据的离线复算，试看更严的范围不会改变实际约束。切勿将超长拦截计为成功布通。详见[逐线复核](../../INNER-BANK.md#对照每条线的长度)。

用户要求检查当前选中的过孔或直线时，先读[画板选区检查](../../SELECTION.md)。用 selection.mjs --list 确认窗口，按用户所选的可见会话运行 selection.mjs --session 窗口编号。不激活、编辑或关闭用户窗口。报告关联问题和整板报错的区别，区分工程 ID 和显示编号。坐标、孔距和网络长度只用于复核，仍保留 HOLD。需要改动时另行使用整板副本流程。

遇到密集锁定孔阵列，读[扩展移孔与铜环接触复核](../../CONTACTS.md)。展示 via-contacts.html，说明普通移距、扩展移距、黄点和锁定原因。仅按设计者核对后导出的 jhh-via-contacts.json 配合 --request 与 --repour 试算。报告 PCB 报错、原生飞线、接触、余量、未选问题和逐层制版差异。reviewOnly 为真时明确说明该副本已拦截，仍用原输入。其余情况也保持 HOLD。不能直接投产。

遇到器件孔与锁定过孔重叠时，读[焊盘内重叠钻孔](../../NESTED-DRILLS.md)。优先展示 nested-drills.html，由设计者逐组核对并明确确认锁定状态、减少的钻孔及保留的焊盘。仅在提供对应请求时用 --request jhh-nested-drills.json --repour。报告核实的焊盘、减少孔数、余下报错、未选重叠孔和每层变化。复检通过后仅以 retained 为人工复核副本，poured 仅作独立重铺对照。必须披露被拦截的光绘变化，保留 HOLD。

当原板已有走线、无飞线且只有 Slot Region to Track 报错时，读[定位孔局部改道](../../HOLE-DETOUR.md)。先查看 hole-detour.html。选用 --trial --repour 或 --request jhh-hole-tracks.json --repour 在副本中改道。报告原始净距、每组路径、重铺前后和重开后的实际结果，检查未改动的钻孔、其他网络与局部铜面变化。保留 HOLD 和原理图警告，复核新增小铜区与槽孔焊盘连接。

对于器件已布局、带行列阵列和铺铜轮廓、完全无走线和过孔的多层工程，读[整板阵列试布](../../MATRIX-BOARD.md)。优先预览 matrix-board.html，可用 --route-blank 执行默认方案，或 --request 读取 jhh-matrix-board.json 执行已选孔位和优先网络。程序会自动重铺。只在报告复检通过后使用 poured 副本。检查较细走线、机械孔净距和原理图警告，可加载同源 recheck.json 比较逐网指标。区分保留布局后的布线与从零设计，明确未完成电气与实物验证。

当单页工程无飞线，只剩一条网表错误且存在纯丝印无引脚标记时，读[丝印标记关联](../../MARKER.md)。仅在单独的标记关联流程中使用核实后的 jhh-marker.json 和 --request，不重铺。先在 probe 副本读出原理图真实通道，检查 linked 副本的原生报告、制版输出和图页。说明 BOM 影响、保留的原理图警告及槽孔证据，禁止将此例外扩展到普通电气器件。

同层贴片焊盘成排断路时，先读[阵列补线](../../PAD-ARRAY.md)。在 pad-array.html 展示端点、备选绕行和保留的网表问题。使用设计者核实后导出的 jhh-pad-array.json 配合 --request 和 --repour。对照只重铺组和布线组重开后的记录，若飞线或任何保留问题不符则停止。用 array-checked.html 和 poured 副本报告几何验证结果。阵列补线保留无引脚板上对象的原标识，不在其他流程跳过原有身份检查。

若行列两个方向同时断开，按[跨层阵列](../../PAD-ARRAY.md#两个方向同时缺线)核对固定驱动端及贯通孔规格。预览可以按网调整孔位方向，须使用核实新增孔后导出的 jhh-matrix.json。核对只重铺对照、原有走线和孔、新增铜环、钻孔图文字变化与各层铺铜。保留 HOLD，明确尚未验证的实物和电气问题。

密集锁定过孔另有 [via-field.html 复核流程](../../LOCKED-OPTIONS.md#密集孔阵列与固定引线)。按原板报错编号和工程 ID 定位，按层核对固定引线。由设计者逐组勾选，涉及固定走线时另行确认。仅将该页导出的 jhh-via-field.json 配合 --request 和 --repour 用于原输入的独立副本。不要与普通移孔、合并过孔或自动试修叠加。分别报告已消除和剩余问题，保留 HOLD 状态。

如果全部未连通网络构成一至四个完整的内存字节组，每组八条，原有顶层扇出和过孔完整，另一端是插槽通孔，使用[内存整组内层布线](../../INNER-BANK.md)。在 inner-bank.html 按组查看起止引脚、选通对、长度依据、组间最近位置、铜区和避让框。分别报告每组长度极差及单线相对目标的最大偏差。实际工程由设计者确认固定端点、通道、选通标识。如出现线宽变化，还须核对原有扇出、换层过孔及叠层阻抗。只接受同一输入导出的 jhh-inner-bank.json 配合 --request 和 --repour。报告缺线输入、只重铺对照、试布及独立重开结果。原有报错单列。维持 HOLD，程序不能证明高速时序或实际阻抗满足要求。

若飞线分散在同一通道的二至四个八线组且其中至少一组有保留线，按[跨组补线](../../SCATTERED.md)逐组核对。每组可缺 1 至 8 条。整组缺线须能逐条核实八对端点，其他组须列出各自保留线。不要仅凭缺线总数判断整组。通过预览查看保留线和组间最近处。仅使用经设计者核对的请求，保留 `reviewedSubset.byGroup`、保留线长度、避让区及所有风险确认。若有额外飞线、归属不清、跨通道或复检不一致，停止整次试布。分别报告新线最大偏差、同组八条线的极差和仍在的原板问题。

若全部飞线只涉及一个八线组中的 1 至 7 条数据线，先确认缺失的是整段内层路径，再按[同组部分补线](../../INNER-BANK.md#同组只缺一条或几条)复核。区分待补与保留网络，核实保留清单和原有线长。必须使用设计者确认同组保留走线后导出的请求。分别报告新线偏离推算目标的最大值和含保留线的整组极差。若长度不合格，展示具体原因，禁止生成虚假候选或擅自放宽容差。

若报告含 `detour`，可打开 `inner-detour.html`，给出需复核的保留网名、线段编号、坐标和锁定状态。比较时用同一网格的基准长度，不把假设路径当作已通过检查的候选。不同网的缩短量不可相加，不据此解锁或调整保留线。离线公开摘要仅提供网名和统计，不含定位坐标。

若 `innerBound` 存在，说明在这次窗口和规则下，即使只给超长的网络找路径，也已超出允许上限。单组和跨组都应停止这次试布。若另有 `detour.reduced`，分别列出完整保留的 `fixed` 和仅在复算时忽略内层线段的 `ignored`。后者一起让出空间仍无解，建议先复核固定的路径、布线窗口和推算目标。不要把定位图中标黄的局部线段数量当作所有相关线段数，也不能据此认定单独一条线有错。详情见[保留线对照](../../INNER-BOUND.md#先复核哪些原线)。

要比较公开样例的两次独立试布，在仓库根目录运行 `node RouteMind/examples/memory-review.mjs --compare 28 32`。先报告共同试布的网络和只在一份副本中试布的网络，再看 `sameLengthDifferentVertices`。相同的长度和段数也可能对应不同的路径。对照用户工程时要使用实际复检记录，不能套用样板数值。

用户要比较本机两份已完成的内层补线时，运行 `node --max-old-space-size=6144 scripts/inner-diff.mjs <第一份完整复检目录> <第二份完整复检目录>`。默认只读。需要交互页时才追加 `--out <输入目录外的新目录>`，页面含工程坐标，留在本机。报告共同补线、保留范围变化、`changed[].section` 对应的前后段号和 `sameLengthDifferentVertices`，有 `shift` 时说明位移方向。若核验失败，不要降级为按网名或读数直接比较。详见[本机试布对照](../../INNER-DIFF.md)。

人工框选后可用「查看位置」定位受影响的新线及同组保留线。只按预览值提示，不能声称框内所有铜都已清空。更改避让区后重新核对确认项。比较前后时按网名核对路径点和长度，两者须分开报告。[双拐点避让](../../SCATTERED.md#只挪动两个拐点)可能改变路径但保持线长。离线滑块只复算局部净距。

跨组停止时，按 `innerBound` 确认命中网络和联合窗口下界。若有 `detour.byGroup`，逐组列出保留的飞线。区分整个联合窗口的下界和单组的绕行定位点。不能把局部网格或临时占位当成所有试布顺序均不可行的证据。

若报告含 `detour.bound`，按[平面长度下界](../../INNER-BOUND.md)区分试算超长量和至少超长量，说明窗口、层、端点、保留线、线宽间距和走线角度限制。缺少下界时只能报告本次尝试的结果。先请设计者核对推算目标及布线范围，保留 HOLD。

无飞线但有网表或孔距错误时，打开 [整板钻孔和网表核对](../../TRACK-ENDS.md) 对应的 board-evidence.html。区分过孔之间的重叠、全部实钻重叠和孔距违规，保留原生网表错误。锁定差分线端需由设计者在 track-ends.html 复核锁定原因、过孔和极性后导出 jhh-track-end.json。仅在副本中配合 --request 和 --repour 单独试算。若出现 track-end-held.html，展示差异并保留原输入，不能把试验中的报错下降记为已修复。公开工程的对照假设不能替代设计者确认。

若上述拦截页能定位顶层局部铺铜边界，向设计者展示每段变化、位移上界和受影响范围。只有设计者单独接受此处变化、导出 jhh-track-end-local.json 后，才用原输入配合 --request 和 --repour 再次复核。核实 recheck.json 中的 repeat、额外重铺和重开结果、剩余报错。此流程的最终副本在 reopened。不得以局部位移很小、报错下降或重复输出稳定作为投产依据。

出现带 3 号空网焊盘的 ISEN_SHORT /NI 时按[编号采样连接](../../NUMBERED-LINKS.md)处理。先展示 contacts.html，说明同一封装覆盖的所有实例、锁定位置和飞针点变化。用户需要在页面核实每个短接位置和测试点用途。只用该工程确认后导出的 jhh-numbered-links.json 配合 --request 和 --repour。不得替用户确认。操作只在独立副本中进行。复核 contacts-checked.html、recheck.json 和 poured 目录，并报告剩余错误。公开样板的回归假设不代替真实工程的设计确认。

普通孔距页的锁定孔组只显示最小改动孔数下限及一种端点组合，不能据此移动过孔。涉及单侧移孔时同时报告保留孔和焊盘边缘余量的变化。

如需复核锁定孔，先看[锁定过孔](../../LOCKED-OPTIONS.md)和 locked-options.html。让设计者按组核对锁定原因、拟移动孔、保留孔及删除的记录。只使用用户核实后导出的 jhh-locked-vias.json，单独配合 --request 和 --repour 在副本中运行。不要批量替用户确认。复检通过后展示 locked-checked.html、poured 副本和剩余冲突，说明工艺、电气与实板尚待确认。

若选网页提供 USB 四触点模板，用户选用时通过该页导出带 guide 网名的 --request 请求。仅适用于与样例方向和分支结构一致的布局。不要把普通优先级与引导线混用。复检后分别报告接口触点与排针支路的长度差、USB 过孔和整板过孔变化，不能按平面等长推断时序或阻抗合格。见 [USB 四触点与排针支路](../../BLANK.md#usb-四触点与排针支路)。

空板布线支持已验证的器件库封装映射、同号金属化槽孔和机械孔避让。涉及连接器时查看 blank.html 下方实际孔位，用户指定网络优先时通过“优先”导出请求。同一工程显示零飞线时仍须核对是否有新增 PCB 规则违规，失败的试验目录不能作为成果。比较不同方案请在 blank-checked.html 选择相同物理端点，报告平面路径长度、经过的过孔以及整板过孔数。区分没有连续中心线和物理断路。明确报告通用检查遗留问题和未经验证的电气条件。

出现原生孔对孔间距报错时，先看[孔距复核页](../../STITCH-SPACING.md)。可在 stitch-spacing.html 按网名和编号定位孔对，区分原生报错与独立钻孔重叠提示。按用户选择使用 --request jhh-spacing.json --repour。希望自动试移所有合格孔组时用 --space-stitches --repour，不移动锁定过孔。仅在复检通过后展示 poured 工程、stitch-checked.html 和 recheck.json，说明实际消除的孔对、其余报错与电气验证边界。

多板工程请直接选择 pcb 目录中要检查的 .epcb2，按 [多板选图与未布线板试布](../../BLANK.md) 确认关联图纸。检查识别到 route-blank 时，若用户只要求部分网络，请使用 blank.html 导出的 JSON 与 --request。仅在已授权对全部合格网络试布时用 --route-blank。两者均不加 --repour。检查 blank-checked.html、recheck.json 和 trial 副本。报告完整接通数、保留网络、未消除的断路和原图疑点。HOLD 不代表投产许可。原理图对照页提供的原生辅助定位坐标不得代替待补的封装模型。

多焊盘布线和跨电容布线均会尝试[成对绕障](../../SPINE.md)。打开「并排区段」，定位最长未并排段。需要对比时选择旧版推荐，逐项比较总线长、未并排长度、近距平行占比和目标净距附近的占比。后者的 ±0.01 mil 仅为几何统计范围。不要根据占比判断阻抗或时序合格。

若多个空网络与另一外层的折角断口通过串联电容相连，先按[联合布线说明](../../LINKED.md)在 linked.html 逐通道核对两端的引脚。分清两侧声明顺序和实际极性。已获授权时用 --trial --repour 在独立副本自动试修，人工选路时用导出的 linked.json 和原输入执行 --request 并允许重铺。检查 linked-checked.html、poured 工程和两层新增曝光。分别报告单侧及合计长度差、近距平行占比和图纸问题，保留 HOLD 与 ENDPOINT_REVIEW。几何合计差不能证明信号时序。

整组差分网络没有任何残线，每根有多个已编号焊盘时，按[多焊盘布线说明](../../CHAINS.md)核对对齐方向和串接顺序。检查时打开 chains.html，比较两种偏好、长度差和近距平行占比。用户已授权自动布线时可用 --trial --repour，选择特定候选时用原输入和导出的 chains.json 执行 --request 并允许重铺。复核 poured、chains-checked.html、曝光和引脚提示。请保留 ENDPOINT_REVIEW 并向用户指出飞线不足以证明中间负载和回流设计正确。

出现整组同层差分线转角断路时，先按[差分折角说明](../../CORNERS.md)核对每个线头的飞线、原生错误、线宽和方向。仅预览时打开 corners.html，查看组内长度差和与推荐中心线的偏移。已授权自动试修时用 --trial --repour，按用户指定位置时用当前完整工程及导出的 corners.json 执行 --request 并重铺。只能试修新副本，复核 poured、原生差分长度和新增曝光，分开报告原理图和 PCB 剩余问题。不能把长度差通过当作阻抗或时序通过。

遇到 Import Changes 时先检查通道和引脚。按[自动网名与桥接铜复核](../../AUTO-NETS.md)检查有未编号非金属化圆孔的器件，逐孔确认并保留。若通道已对齐且自动网名的完整端点相同，请用户核对 auto-nets.html 中的名称重叠、桥接铜和锁定器件引用。只能使用对应输入重新导出的整批请求，并允许重铺。复核 poured、飞针名称及原理图警告。原生 PCB 检查为零时仍须报告剩余引脚和图页提示，保留 HOLD。不要把原生全量导入用作自动修复。

发现未配对的空网孔、重复 NC2 或排针缺脚时，按[空网孔和图页封装复查](../../EMPTY-PADS.md)使用 empty-pads.html 和 pin-diff.html。请用户根据规格书和实物核对孔位，不能推断金属化孔用途或替用户选择 NC1。编号修改会改变飞针名称。排针移孔时单独确认是否同步本地图页封装，必须重铺复查。串联试验前从上轮复查通过的副本重新导出请求。保留锁定器件，分别报告引脚、通道、原理图 DRC、图页格式和 PCB DRC 的剩余问题。

遇到 16 个接地引脚对应 4 个实体接地焊盘时，按[安装孔图页复核](../../GROUND-SYMBOLS.md)查看 ground-symbols.html。先请用户核实实物和接地要求，地符引用与安装孔选择分开确认。只用本次导出的请求在独立原理图副本试修。逐项核对 ground-checked.html、ground-pins.html 和原板文件，区分图页格式、原理图 DRC、双网表引脚差异和 PCB 告警。禁止直接同步到原 PCB。

发现电感采样跨网铜桥时，先对照 [采样铜桥说明](../../TIES.md)、原理图和实际接触位置。不能自行推断跨网意图，也不能替用户勾选。仅接收用户在 ties.html 逐处确认导出的请求，使用同一工程并启用重铺复检。注明飞针点变化，板级补片不会随器件移动。分别报告剩余的 DRC、引脚差异和通道差异，不得据此签核。

需要在已连通的内存数据线上补长，或原冲突位置空间不足时，先查看[另选直段补长说明](../../LENGTHS.md)。在 lengths.html 选择目标总长，用同一输入工程执行 plan-lengths 预览。修复后继续补长时，应选择前一轮的 poured 工程。核对 length-preview.html 的原段、端点、引脚与新路径，按已确认的 tune-lengths 请求启用重铺。分别报告最大目标偏差、其他内存线变化、原有错误和锁定记录。不能把几何补长当作时序通过。

按 DQS 目标调整整组时，先核对每组选通对、用户指定的目标偏差和容差。缺目标时只读报告，不得照搬实验参数。按[分组说明](../../LENGTHS.md#按-dqs-偏差调整整组)导出 plan-lengths 请求。缩短绕行会替换连续多段，必须核对原路径和新路径。换位时保留所有排除图元。重开后分别报告缩短、补长和保留数量，按每条数据线核对容差，不能只看中位数。若 length-review.html 提示全部达标，保持工程不变。

整组试算时分别给出组内长度差和数据线中位长度相对选通对均长的偏差。选通极性声明与名称顺序不同或未声明时单独标明。不得把组内最长线当成默认时序目标。遇到 length-review.html，区分单线受阻和多线相互冲突，只能按用户新选择重新选段。旧铺铜与本轮新增走线的临时间距错误应按阶段列出，重铺和重开都必须恢复原有错误集合，否则拒绝方案。

内存板零飞线但有跨网走线间距错误时，先查看[内层走线复核](../../CLEARANCE.md)。从 clearance.html 逐处核对引脚、被替换段、固定邻线与长度要求。按获准的完整请求在同一故障源上执行 `--request jhh-clearance.json --repour`。检查 opened 的临时断点、重铺后稳定的原有错误与光绘变化。只报告经过复核的结果。既有采样铜桥需单独复核。

同一工程同时有未布内存数据线与内层断点时，读取[混合修复说明](../../MEMORY-HYBRID.md)。查看 memory-banks.html 和 memory-preview.html，确认网络、每组长度目标、断点、锁定对象和原理图差异。使用同一份联合请求在副本重铺、重开，按组报告新走线与补线、其他内存线长度、原有错误及临时铺铜冲突。禁止将飞线归零当作可投板结论。

内存数据线两侧都保留真实线头时，先检查[内存断点和补长条件](../../MEMORY-GAPS.md)。查看 memory-preview.html 与原理图对照，核对实际引脚、通道、原线宽、所用铜层和既有错误。试算已授权的补线请求时，对同一份原始工程使用 `--request jhh-memory.json --repour`，复核全部内存线和非目标输出。单独说明保留的网表与封装问题，勿把平面补长当作时序通过。

遇到多端网络中间断路时，检查原生连接错误、飞线与游离线头能否一一对应。多层求解器支持[逐缺口续布](../../MULTILAYER.md#多端信号的断点修复)。需要保留原有铜线、通孔、无焊盘分支和锁定状态。缺口两侧必须同层同宽，每处独立验证线宽、方向和接触关系。使用 `--draft --connect-only` 时仅修复连接，逐轮报告重铺前、重铺后和独立重开的结果。在对比页选择断点或变化项，复核绕行代价和避让间距。条件修改后必须重新求解，不能沿用旧检查结果。

对两端顶层贴片信号的整网断路或局部断路，可用[多层续布与人工选层](../../MULTILAYER.md)中的求解器。试用包自动识别已核验的程序，自行构建时为 `scripts/agent.mjs` 指定 `--solver`。已获授权的定向重算使用 `--draft --connect-only --constraints 条件.json`。只读检查先看 signals.html。可用新目录和 `solver/compare-runs.mjs` 复核两次试算结果。不要从工程文件读取可执行程序路径。报告保留线段、通孔、所用层、重铺与重开记录，以及原板已有差异。未完成原生检查的几何候选只供预览。

对照人工修改前后的供电铜区时，用[同网过孔与供电通路复核](../../SUPPLY.md)的 `node scripts/compare-plane.mjs 新页面.html 网络 层号 原版记录 改版记录`，支持已有的 source 或 poured 本地记录。分别报告原生 DRC、光绘截线和两个网格的估算，保留未判定与变窄项。自动联动移孔还须检查重开后的原截线下限和同区孔对，不得把单层估算当作电气签核。

仅当用户明确授权在独立副本中连续试算和重铺时，使用[连续试算](../../DRAFT.md)的 `node scripts/agent.mjs "工程" --draft`。范围只含芯片归位、串联电阻布件连线、多端信号布线、地网补接、移孔与邻线联动。只授权修复连接时追加 `--connect-only`。此模式按本轮证据自行选择上述动作，无需反复导出请求。检查停止原因、每轮原生复检、孔盘接触、局部供电铜宽、格式与未完成的补充检查，保留 HOLD。复核笔记不作为操作请求。没有连续试算授权时，按下方流程逐项确认。

检测到单颗芯片疑似错位时，按[芯片位置复核](../../CHIP.md)查看 chip.html。先询问或核对改版意图，逐项说明四种朝向的匹配数量、中心位置、1 脚、丝印、异网钻孔和穿出焊盘的同网孔。仅对已确认的 restore-chip.json 用 --request 配合 --repour 在副本试修。查看 chip-checked.html 与 poured/verified.json，报告 DRC、飞线、格式错误、未回读短线和孔盘风险。保留 HOLD。

在「对照串联电阻布局与布线」中按[布件与两侧信号](../../SERIES.md)核对整组器件、连接器引脚、位置、排间距、方向和新走线。仅对已确认的 place-series.json 使用 --request 与 --repour 在副本试验。区分几何试算与原生重开结果。可用 compare-series.mjs 回放多个完整试验目录。报告原有异常、装配和电气限制，保留 HOLD。

当同网封装过孔全部出现 REF_DANGLING 且 DRC 和飞线均为零，可展示[定版锁孔](../../LOCK-VIAS.md)复核页。先说明锁定孔不随器件移动，核对所有关联图页。使用确认过的 lock-board-vias.json 与 --repour 在副本执行。检查复检报告与制版输出一致性。继续编辑请回到原工程。

对多端信号的试算，按[逐网选宽与底层地孔避让](../../WIDTHS.md)核对每网下限、低于默认值的网络及保护圈。修改下限或避让区后，先用 signal-replan.mjs 重新预览。无解时保留用户下限。仅对已确认的整组请求在副本中重铺和重开，报告新增线宽、地孔保护与剩余问题。

「试算孔位」对应[双排插针缺脚试验](../../HEADERS.md)。先说明 PCB 内嵌封装会与原理图库和 3D 模型不同。仅在逐个确认全部实例和独立试验范围后使用 headers.json 搭配 --request 与 --repour。保留 HOLD，报告重铺前后的告警、钻孔、内层避让和未核实的装配要求。禁止回写或用于投产。

若出现「追踪电感采样路径」或「对照原理图引脚与实钻孔位」，区分已核对的局部引脚、未验证的装配意图和全板告警。检查原理图、实物及防呆方向，禁止根据网络别名、图纸缺脚或跨网铜桥自动改号、移孔或切铜。参见[只读路径与孔位](../../SENSE.md)。

如出现「逐孔查看接地焊盘」，说明接触面与阻焊、锡膏开口的变化。须由用户逐孔确认并提供 mounting.json，使用 --request 配合 --repour 在副本试修。仅复核通过后展示结果，保留 HOLD 和剩余违规。不得推断铜桥的默认开合意图。详见[安装孔退让](../../MOUNTS.md)。

即使没有飞线，封装过孔也可能在宿主中丢失网络。若发现「核对封装空网过孔」，逐个核实原理图、焊盘、铜区和原生过孔。明确告知恢复网络会产生封装引用格式错误。收到逐孔确认及兼容性确认的 `restore-via-nets.json` 后用 `--request` 和 `--repour` 在独立副本试修。报告 DRC、格式错误和制版对照，保留 HOLD。详见[空网过孔复核](../../FLOATING.md)。

封装过孔与焊盘异网时，核对 `package-links.html` 的图页、网络、飞线和孔位。请用户逐孔确认，显示字段另选。收到确认的 `package-links.json` 后使用 `--request` 和 `--repour` 修正并重开。仅补显示字段无需重铺。保留 `REF_DANGLING` 及原记录，报告剩余问题。详见[封装过孔复核](../../PACKAGE.md)。

已有顶层分支时先只检查。若生成「保留原线并续布」，引导用户核对保留的图元和两类出口。若需避让，用 `node scripts/signal-replan.mjs "检查目录" "wire-zones.json" "新方案.html"` 离线重算。避让框请求只能预览。用户确认新方案并导出 `wire-signals.json` 后才可执行 `--request` 和 `--repour`。报告锁定图元数、重开后实测净距、飞线、DRC 及遗留问题。详见[保留出线](../../LEADS.md)。

一组多端信号完全未布线时先只检查。若生成 `signals.html`，引导用户核对信号类型、整组范围、线宽、孔径和层。获得用户确认的 `wire-signals.json` 后，使用 `--request` 和 `--repour` 试布。报告实测前后飞线、规则错误、线段数、过孔和未验证项。详见[从飞线布线](../../SIGNALS.md)。

地网断路时先只读检查。若生成 `copper.html`，请用户复核网络、孔位与内层影响。仅在获得用户确认的 `stitch-plane.json` 后对同一输入使用 `--request` 和 `--repour`。检查 `copper-checked.html`、复检报告和未解决项。详见[地网补孔](../../GROUND.md)。

基于 easyeda/easyeda-cli-skill 的扩展工作流。先做离线诊断和改错，再做分组布线。脚本相对本文件所在目录解析，Node.js 22+，无需 npm 依赖。所有板上数值使用 mil。保留原件，不向云端传输工程。

## 用户给了工程，未提供规则或命令

优先用 `node scripts/agent.mjs "工程.eprj3"` 或指定工程内的 `pcb/板图.epcb2`。先按照 easyeda-cli 技能确认本机 lceda-pro 可用。命令自行创建单板工作副本、激活和关闭本次无头离线会话。不要在用户活动会话运行采集脚本。多板工程请用户指定一块。报告目录包含敏感数据，保留在本地。

要求试修时加 `--trial`。用户选好了差分补线或圆孔请求则改用 `--request "文件.json"`，核对板图指纹与授权范围。此入口不接受内存补长请求，按照下节处理。只把报告中有 trial 字段且通过独立复检的结果列为试验候选。回复中给出 index.html、前后飞线和 DRC 数、受阻原因及 HOLD 限制，勿把试验目录当完整工程或交付生产。

若用户希望进一步重铺检查，组合使用 `--trial --repour` 或 `--request "补线.json" --repour`。仅在外层补线制版验证通过、无飞线后，才会另开独立工作副本重铺保存。核实 `report.json` 中的 `trial.poured` 和 `poured/verified.json`，仅将保留原库的 poured 副本列作重铺结果。对缺少该字段、失败或跳过重铺的结果，说明原因。对用户原工程不要运行保存脚本。

## 原理图和 PCB 对照

目录工程含一套同板原理图时自动带入离线副本。读取报告的 schematic、schematic.html 和各项 notes，区分逻辑引脚、器件焊盘、映射差异和通道标识差异。给用户指出图页、位号、引脚、两侧网络和坐标。存在连接差异或双网表采集失败时不得自动布线或改网。仅元件通道标识不同且符合检查条件时可按试修授权运行 `--trial` 或 `--request "channels.json"`，不叠加重铺。确认 trial.type 为 channels，对比独立工程重开后的网表、DRC、飞线、格式错误、仅在磁盘核对的短线和制版文件数量。保留原有格式与孔形差异提示。此流程不验证电路功能。

## 多端信号跨层重布

有多个可行方案时，比较消除交叠数、总线长增量、最大单网增幅、过孔数和未修改网络。若请求含 anchor，说明原位保留孔的焊盘和工艺风险，确认用户选择包含保留孔的整组方案。复检时核实 retained 和 bottomMil 两项，以及保留孔没有被移动。

在同板原理图、孔位和连通性核对通过且存在板级孔盘交叠时查看 tree-routes.html。说明替换组、保留原线的网络、各网长度增减和过孔变化。选择单网只控制显示。用户确认整组后用同一工程和 `--request "tree-routes.json" --repour`。不得按普通试修自动替换整网。只报告 trial.type 为 route-trees 且通过全板重开复检的 poured 副本。重铺后即使仅有一条未选网络产生飞线也须弃用。保留 HOLD，提示复核驱动时序、回流和原有格式问题。

## 未布的内存总线

用户要恢复一次已确认的内存补线复检时，先运行 `node --max-old-space-size=6144 scripts/inner-resume.mjs <旧结果目录> --status` 并核对组号与指纹。五步齐全用 `--restore` 离线复算。缺步骤时仅在用户已授权继续原请求、输入工程一致的情况下使用 `--finish --input <原目录工程.eprj3> --repour`。另存新目录，保留原件。记录有缺口、错配或明确失败时停止。检查 `recovery.json` 和最终复检结果，保留 HOLD。若需要对照独立的两次结果，用 `scripts/inner-compare.mjs <历史目录> <恢复目录>` 分别报告原始指纹与有效输出差异，此结果不替代严格验收。

转换工程提示「器件属性重复」时，查看[标识修正与引脚分类](../../IDENTIFIERS.md)。区分同端点异名、缺脚、无编号、焊盘模型和图页差异。器件标识修正仅在用户选择并确认相应范围时使用 --request jhh-identifiers.json。在 trial 副本复核保留通道、网表、铜图元和制版文件，说明保留的 DRC 和原理图提示。此流程不修改引脚或铺铜。

若原理图对照页有「按原理图恢复焊盘网络」，先向用户说明每个错接引脚的位置、旧网、目标网络、接触的铜线或铺铜及判断局限。仅在用户核实原理图意图并逐脚确认后，使用导出的 `--request "restore-pads.json"`。普通 `--trial` 不会代替确认。获准重铺时追加 `--repour`。只读取 trial.type 为 restore-pads 且有 recheck.json 的复检结果，核对飞针变化、剩余通道差异、格式告警及其他制版输出。若有 poured/verified.json，复核 poured 工程。若有通道差异，保持独立流程，不能混改。任何失败均不使用中途副本，不将 HOLD 当作生产许可。

若报告含 drills，打开 drills.html 核对板级与封装过孔、孔边伸出和共享封装实例。说明板级过孔与贴片焊盘的零直径孔字段相互独立。仅在用户确认各组引脚和所有受影响器件后，使用复核页导出的 `--request "smd-holes.json"` 在新副本试修，保留原铺铜。复核 trial.type 为 smd-holes、recheck.json、drills-checked.html 和残留格式报错。不要据此移动过孔、删除封装映射、豁免通用检查或承诺可投产。

若报告有 escape，打开 fanout.html，说明目标孔、受影响的邻线、原有固定接点、线长变化和保留原位的原因。用户认可整组改动及重铺后，才在新目录运行页面导出的 `--request "fanout.json" --repour`。核对 trial.type 为 escape-vias 且有 poured/verified.json，报告 DRC、飞线、铜区分组、剩余孔边问题及格式提示。检查采样线回流和电源去耦，保持 HOLD。单独的局部移孔请求不能替代这组复核。

若联动请求包含 relief，逐项说明目标网络、供电孔调整和关联的改线。对已通过重开复检的结果，查看 fanout-checked.html 中的实际 Gerber 轮廓和 trial.escape.sections 中的局部铜宽，说明线长代价和未验证的电气风险。截线遇到多个铜段或缺少可靠边界时应报告未判定。若仍有孔边问题，经用户复核后可对 poured 工程重新检查，生成新请求。

若首页有 moveCount，打开 via-moves.html。逐孔向用户说明所连接的网络、两侧线段、孔径、位移、线长变化及可能的工艺和回流影响。过孔交叠可能是有意的。只有用户确认选择和重铺时，才将页面导出的 `--request "via-moves.json" --repour` 交给 agent.mjs。核对 trial.type 为 move-vias 且有 poured/verified.json。只复核 poured 副本。明确报告旧铺铜冲突、最终 DRC、剩余交叠、穿出焊盘的孔边、格式及未验证的时序和电气风险。

对已布器件的目录工程，优先运行 `node scripts/agent.mjs "工程.eprj3"`。若报告有 bus 字段，查看组名、同通道参考数、选通均长、估算目标和人工避让区。自动计划支持一至四组，已用单组和双组样例验证。所有飞线须属于待布组的数据网络，其他内存网络有可核对的原生读数。多组时按 bus.banks 分别复核每组的选通、未参与试布的对照组、目标和容差，按 trial.banks 报告各组原生长度极差。缺少依据时保留问题，不编造板级参数。组名依据网络命名推断，使用前核对引脚表。

用户要求在副本中完成自动布线与重铺时运行 `node scripts/agent.mjs "工程.eprj3" --trial --repour`。已从页面导出修改请求时用 `--request "bus-request.json" --repour`。允许调整各组的目标、容差、避让区和可选的延时模型。保留原板及请求内的分组顺序。确认 report.json 的 trial.type 为 bus 且含 trial.poured，核对四个阶段的飞线与 DRC、剩余问题、原生线长极差和未改网络数。trial 目录使用旧铺铜，优先展示 poured 复核副本及 bus-checked.html。禁止把同组长度统计当作时序设计约束或制造签核。

已知顶层、内层每毫米延时和逐线封装、过孔预算时，可按组设置 `timing`。具体输入见[按估算延时匹配](../../BUS-TIME.md)。无可靠参数时保留几何模式，不代填示例值。核对请求覆盖的网络和时间单位，分别报告每组的估算延时极差、最大绝对目标偏差以及原生平面长度极差。区分假设参数、工程参数和实测结果。

## 已布内存组的局部补长

1. 详见项目 LANES.md。先用 `node scripts/routemind.mjs lane-map board.epcb2` 推测分组。逐组对照引脚表核实 8 条数据线、正负选通信号和起止器件。不得依据名称修正极性。对不能确认的分组，只报告疑点。
2. 在无头离线工程副本运行 capture-lanes，随后用 lane-scan 输出复核页。识别同通道几何偏移异常。只有具备板层、封装、过孔和允许时序偏差参数时才可用 lane-delay 估算。没有这些数据时不得推断时序合格。
3. 只按明确的设计目标或隔离实验参数，在用户选定的组内用 tune-lane 试算。不得把参考中位数直接当作设计规范。保留已有转折点、选通信号、过孔与其他组。用独立工程采集试算、重铺和隔离重开结果，再用 recheck-lane 验证。任何阶段都保留 HOLD。

## 封装间距、钻孔及制版资料

1. 对照项目 CAM.md，只在已经核对过的无头离线副本中执行 `node scripts/routemind.mjs capture-cam session-id board.epcb2 prefix`。输出包含完整制版包、板图几何与工程资料，留在本地实验目录。用 `cam-audit board.epcb2 prefix review.html` 生成页面。解释原生 DRC、顶层跨网铜片、非金属化孔及接口与钻孔文件的差异，不把几何相连推断成设计错误。
2. 仅对用户或试验明确选定的引脚组，使用页面导出的 JSON 调用 `normalize-rounds board.epcb2 prefix request.json out.candidate.epcb2`。核对所有共享封装实例。不能从这一步推断器件所需的实际钻头规格。
3. 在另一个全新工程重开候选，使用不同前缀重新 capture-cam。执行 `recheck-rounds board.epcb2 prefix request.json out.candidate.epcb2 next-prefix`。一旦制版绘图、钻孔、原生检查或网表发生额外变化，报告差异并拒绝替换。通过也保持 HOLD。不得自动切断桥接、增加间距豁免或下单。

## 从顶层焊盘到连接器的成组布线

1. 先按下节 capture-terminals 采集输入。仅处理两个位号之间、原生飞线与两端断路报告对应、尚无走线的点对点普通网络。拒绝特殊网络、成对网络及已声明等长组。确认扇出节距、孔径、内层、约束区、线宽间距及平面长度窗口。请求格式及命令见项目 BUS.md，不得照搬实验板参数作为时序要求。
2. 用 route-bus 写新候选与本地复核页。可框选避让区后导出新请求，针对原输入重新计算。若无法完成整组，保留原文件并说明原因。不得删除用户走线以腾出空间。
3. 用 capture-bus 采集第二个副本。第三个副本重铺并另存，按下一节隔离铺铜缓存。第四个副本用 capture-bus 复查。用 recheck-bus 核对四份工程，报告剩余 DRC 和未验证的电气条件。输出一律 HOLD，禁止替换用户工程或声称可生产。

## 特殊焊盘上的差分线头

1. 遇到 FREE_END 时，先区分原生断路和仅有离线提示的线头。只在已激活 PCB 的独立无头离线项目中运行 `node scripts/routemind.mjs capture-terminals session-id board.epcb2 prefix`。核实实际文件路径属于该项目的 pcb 子目录。程序会采集六份原生报告，核对前后指纹并输出判断。旧格式、未解析封装、网表不符或报告不完整时先完成前置复核。报告留本机。
2. 对 AT_PAD 保留提示并展示原生读数，不补线。REVIEW 交人工复核。只对 OPEN 且已核对设计意图的目标拟定 JSON。填入 sha256、acceptIgnored、acceptDeleted 和 jobs。逐项复制 net、label、pad、widthMil。结合板图默认差分规则和任务范围确定 rule、clearanceMil、maxLengthMil、maxSkewMil。regions 默认为空数组。只有单独复核过的纯 SAFE 约束区才能列入，逐个写入 id、safeRule 和 clearanceMil。不得把禁布区当作间距区。多边形孔属性存在差异时须单独核对后才可在副本试算中使用 reviewPolygonHole。保留钻孔警告。
3. 用 `repair-terminals board.epcb2 prefix request.json - preview.html` 先预览。用户可在页面里按差分对选择范围、导出新的请求。用 `repair-terminals board.epcb2 prefix request.json out.candidate.epcb2` 写入新副本。任何一项失败均不输出部分修复。把候选放进全新离线工程后重新采集报告，用 `recheck-terminals board.epcb2 prefix request.json out.candidate.epcb2 after-prefix [review.html]` 验证。
4. 重铺只能在独立副本执行。使用 `isolate-pours` 隔离缓存，只有核对被整份移除的库文档在板上无引用时才可显式指定 `--preserve-unused` 保留原库。再将隔离结果放入新工程采集并运行 `recheck-terminal-pours`。参数见 --help。上述流程退出码 2 表示 HOLD。保留未处理违规，禁止据此宣布可制造。

## 物理焊盘与封装引用

1. 对已迁移的顶层器件，在离线副本中用 `scripts/legacy-net.js.txt` 和 `scripts/native-pads.js.txt` 读取同一 PCB 页。保存完整的 -net.json 和 -pads.json。用 `node scripts/routemind.mjs pad-audit board.epcb2 net.json pads.json` 对照物理焊盘、器件、网络和坐标。加载前后核对磁盘指纹。不得以离线位置偏差为由搬动器件。
2. 只有封装库、宿主和网表指向同一封装且已确认可编辑时，用 `bind-footprints board.epcb2 sha256 net.json pads.json [out.candidate.epcb2]` 预演或另存到新文件。仅处理能唯一确认的隐藏属性。保留特殊焊盘、孔信息差异和锁定图元。
3. 原板和候选分开在独立项目中加载。每个项目前述两份报告外，另导出只读 native-check 的 -drc.json 和完整格式检查的 -fmt.json。使用 `recheck-bindings board.epcb2 sha256 before-prefix out.candidate.epcb2 after-prefix [review.html]`。退出码 2 表示仍需人工审核。不要把重合位置、仅避让包络或零飞线解释为电气验证通过。

## 圆弧与原生图元对照

1. 差分对显示断线、接触或长度有差异时，先用 `scripts/native-pair-lengths.js.txt` 在已激活的独立 PCB 副本读取原生长度。运行 `node scripts/routemind.mjs pair-lengths board.epcb2 lengths.json`。两点圆弧可读且受保护。中心弧或未知弧停止自动重布。圆弧不计入直线平行覆盖。
2. 通过 `scripts/native-lines.js.txt` 读取宿主 ID，再运行 `probe-lines board.epcb2 ids.json sha256 out.request.json`。只有直线 ID 集存在差异才需要下一步。将查询 JSON 作为 --args 再运行原生脚本以独立核对缺失对象和全部保留直线。禁止按线长阈值批量删除。
3. 使用 `reconcile-lines board.epcb2 sha256 lines.json lengths.json inspect.json [out.candidate.epcb2]`，仅预演或输出新的副本。输入和候选各使用一个隔离工程，采集同前缀的 -lines、-lengths、-nets、-drc 和 -format 五份 JSON，分别对应 native-lines、native-pair-lengths、legacy-net、只读 native-check 及完整格式检查。两次原生直线查询传入相同清单。用 `recheck-lines board.epcb2 sha256 before-prefix out.candidate.epcb2 after-prefix [review.html]` 逐项比较，保留 HOLD。
4. 差分布线和调长使用圆弧、受支持的实心铜、槽孔、特殊焊盘和板框的保守避让范围。不得用这些避让形状推断电气连接，仍要说明未建模、覆铜、重复属性和缺失的封装。无法获得新鲜宿主证据时保留原始记录。

## 旧板兼容与封装复核

1. 对旧版板图，在独立副本采集完整的 `lceda-pro format validate --file board.epcb2 --max-problems 12000` 输出。激活目标 PCB 后用 `scripts/legacy-net.js.txt` 与只读 `scripts/native-check.js.txt` 导出 PCB 网表和检查结果，保留命令完整 JSON。核实每次加载前后 PCB 的实际文件指纹。避免把带有空引脚键的网表转换为普通 PowerShell 对象。
2. `node scripts/routemind.mjs migrate-legacy board.epcb2 format.json pcb-net.json sha256 [out.candidate.epcb2]` 可预览或生成迁移副本。复核冲突、缺失及重复封装属性。仅当新版物理焊盘与宿主网表相符，才清理重复旧映射。不能据此推断原理图意图。
3. 重开新副本并采集新报告。用 `recheck-legacy` 核对两套数据。若随后使用 `tune-pairs`，每次重新核实输入摘要、忽略项、空记录及间距约束，并在下一次独立重开采集后用 `recheck-tuned` 验证。参数顺序见 `node scripts/routemind.mjs --help`。任何不一致均保留原件并停止后续自动操作。
4. `node scripts/routemind.mjs footprints board.epcb2 pcb-net.json inspect.json review.html` 为顶层封装间距违规生成本地复核页。核对未定位项、无编号桥接焊盘、圆形槽与接地焊盘的设计意图。复核笔记仅供人工对照，不能变成豁免、删铜、改规则或签核。以上流程均为 HOLD。

## 先查错

1. 从用户确认的工程定位独立、已落盘的 .epcb2 单板文件。不要把 .eprj3 清单当作板图。将候选保存在同步目录外的全新文件中。没有工程时运行随项目提供的演示，不将演示结果描述成用户工程。
2. 以用户确认的设计规则、数据手册和制造约束为准。rules.json 可含 clearanceMil、minWidthMil（网络名称到数值的映射）、minRingMil、maxGapMil、protectNets。未提供规则时只做基础几何扫描。绝不擅自降低间距或修改网络定义。
3. 运行 `node scripts/routemind.mjs scan board.epcb2 rules.json`。输出为 JSON。退出 2 表示有检查项，退出 1 表示命令失败。核对 sha256、net、layer、id、otherId 和 atMil。未读到的结构显式说明。CONTACT 是铜面接触疑点，GAP_HINT 只是同网同层共线小间断，不代表已证实开路。
4. 选一个修改目标。没有已知正间距，不生成修复。给出改动范围和理由。普通线只处理得到授权的副本，差分、等长、时钟、敏感电源、特殊工艺网络优先保护。检查是否有焊盘、铺铜、弧线、禁布边界或功能性开槽。不得以离线结果为依据直接应用到原件。

## 差分对复核与离线对照

大板优先运行 `node scripts/routemind.mjs pairs board.epcb2 limits.json pairs.html`。以空对象开始，按项目依据填写限制。按工程定义判断极性，不从名字猜测。先看声明矛盾、断开、自由端和间距疑点。若未覆盖全部记录，必须注明。裸几何投影不代表原生短路、传播时间或信号质量。

用户明确选择目标后，独立副本可在匹配的原生零容差长度报错下试算 `node scripts/routemind.mjs tune-pairs board.epcb2 drc.json request.json`。请求必须包含 sha256、names、clearanceMil、maxStepMil、acceptIgnored、acceptDeleted。未确认具体间距和遗漏项时停留在诊断。只允许在末尾追加一个全新 .candidate.epcb2 和可选 .html 路径。退出 2 表示 HOLD，检查 written 字段。不可替换原件，不改变普通修复命令对敏感网络的保护。逐行核对候选，重开并复查 DRC、飞线、铺铜、引脚网表、参考平面和时序，任何未覆盖项交由工程师。详见项目根目录 PAIRS.md。

## 差分布线和人工避让

对于有四个对齐空焊盘，或正负两网各有一处中断的工程声明差分对，可调用独立的 `node scripts/routemind.mjs route-pair board.epcb2 request.json`。先用 pairs 查声明和分段，核对来源独立的引脚对应表，以及用户授权的图层、边界、宽度、间距、线长、时序和避让区。非目标网或特殊网络不能通过普通 route 绕过保护。不要照搬样板数值。未核实的旧文件只用于隔离试验。

仅在独立目录使用两个新的输出路径 `out.candidate.epcb2 review.html`。在 HTML 中检查两路轨迹与邻近铜线，用户可框选避让区并下载 JSON。新请求始终针对最初的输入板。命令返回 2 时读 written、reason 和 warning。无解时保留原件并说明受阻位置。分开采集原板和重开副本的 native-check.js.txt inspect 完整输出，用 `node scripts/routemind.mjs recheck-pair board.epcb2 request.json out.candidate.epcb2 before.json after.json` 复核。localRouteVerified 只表示确定性重算和局部原生记录一致。未重铺、缺少网表与时序证据时保持 HOLD。详见 PAIR-ROUTE.md。

### 跨层、复查和重试

按 [项目说明](../../PCIE.md) 的 through 字段给出已经核对的层序、过孔盘径、孔径、孔距与最小焊环。沿主轴坐标从小到大排列起止层。最多两次换层，只支持通孔。核对回流、过孔残桩和实际层叠，缺少证据时保持 HOLD。多对任务按数组顺序处理，先布的铜线影响后续任务。任一失败整批不写板图。原生检查前后的中间文件不混用。

若初次候选新增过孔与填充铜区的间距问题，用 `refine-pair` 读取完整的候选原生检查并生成新请求。重新对原始断线图运行 `route-pair`，再在独立副本打开并重跑 DRC、飞线与 `recheck-pair`。不要降低间距或更改规则来处理违规。经授权重铺后若编辑器引入额外元数据，使用 `isolate-pours` 将经过核对的有效 POURED 缓存单独提取到新副本。该副本仍需重开并与基准核对，任何无法解释的变化均交人工确认。

## 核对引脚网络

将独立确认的网表或原理图关键引脚写入 rules.json 的 `"expectedPads":{"U700.46":"BOOT0","U700.11":"USART2_RX"}`。只检查列出的引脚。必须对应唯一的已解析焊盘和已声明的非空网络。若出现 PIN_NET，暂停 fix、detour、repair 和 route，核对位号、引脚号与上游网表。不可根据待查板自动构造预期值并声称验证成功。缺少独立参考时明确说明未查设计意图。引脚名符合预期亦不能证明物理连通或电气正确。

## 在核实的空白区域放置器件并布线

适用于已有网表、固定器件与矩形板框的设计。仅允许在独立副本中平移明确指定的顶层器件，不改角度、底层器件或网络定义。核对原生工程的机械外形、丝印、固定器件本体、连接器空间、安装孔与禁放区。程序使用提供的区域和占用矩形，不自动从三维模型计算相邻器件的装配空间。没有核对这些数据时不能确认 reviewedAreas。不要自行拆掉旧线来满足输入条件。

1. 使用与 route-netlist 相同的原生双网表、引脚校验、布线区域和 jobs。目标器件涉及的网络均须明确授权且无旧线或过孔。每个可移动器件至少要有一个固定的同网焊盘作为选位依据。
2. 在请求顶层增加 placement 对象。parts 数组给出 1 至 12 个器件，每项包含 ref 位号和 envelope。envelope 为相对封装原点的 [最小 X, 最小 Y, 最大 X, 最大 Y]，以板图坐标轴计算，需包住本体、焊盘和随动位号。areas 是已核对可用的绝对坐标矩形数组，使用相同的坐标顺序。stepMil 为放置网格，gapMil 为各占用范围间距，不能小于铜间距。trials 取 1 至 8，默认 3。确认后设 reviewedAreas 为 true。封装、位置和间距均为 mil。示例见 examples/layout.mjs。
3. 运行 `node scripts/routemind.mjs place-route board.epcb2 rules.json jobs.json netlists.json out.candidate.epcb2`。将标准输出保存为 report.json。省略末项可先试算。核对 faults、counts、attempts、moves、quality、routing 与状态。通过后用 `node scripts/routemind.mjs review-layout board.epcb2 jobs.json netlists.json report.json out.candidate.epcb2 check.html` 查看前后板图。普通 compare 会阻止器件移动。review-layout 会核对允许的平移，然后对布线执行独立 compare。
4. 依照下文在副本中重建铺铜并重开工程，保留重铺前文件。可在上述 review-layout 命令的 HTML 文件名后依次追加重铺落盘的 PCB 文件、重开后采集的网表和只读 DRC 报告。该流程会核对重铺范围。只有通过相应检查的离线候选才能进入下一阶段，仍须核对实物和工程要求。

## 部分断线的混合修复

先对照原理图、原生飞线及铺铜，确认确实要修复的普通信号。使用下节 route-netlist 同样的任务格式，heal 的 jobs 只收 net、widthMil 和可选 via。不要填 escape。初始请求不填 allowRebuild。不要把电源平面、差分对或受阻抗、长度、回流等约束的信号交给此流程。板图必须有已确认的布局，网表须与当前工程对应。

1. 运行 `node scripts/routemind.mjs plan-heal board.epcb2 rules.json jobs.json netlists.json plan.html`。在独立复核页核实网络、断口和拟移除的旧铜。只存在两个不相连的同层等宽自由端点，或能唯一配对空闲过孔时，程序优先试补线。桥接不会移动原孔或新打孔。有分叉、多个盘中孔、出线层不明等情况须人工排查。确定唯一盘中孔时自动保留其原出线层。
2. 允许整网替换时才勾选对应网络并导出 heal-request.json。导出会包含可直接补线的任务、选中的重布任务、允许移除旧铜的 allowRebuild 和原始网络范围 monitorNets。不得根据 needed 自动代替用户批准扩大修改范围。浏览器只写 JSON，不操作 EDA。只需补线时可以不选整网重布。
3. 运行 `node scripts/routemind.mjs heal board.epcb2 rules.json heal-request.json netlists.json [out.candidate.epcb2]`。省略输出路径表示试算。未许可的整网删除、越界、组内或锁定铜、缩窄旧线及网表不符均应拦截。报告中核对 bridges、plans、removed、added、unselected、outstanding。after 仅覆盖已选择的检查范围。未选任务仍有断口时应明确告知。
4. 整网重布采用独立对照，先核对获准移除的旧铜，再对剩余记录执行 compare，要求所有其余旧铜逐字节一致。直接对故障原板和整网重布副本执行普通 compare 会报告删除，不可用它替代流程内检查。生成新副本后按下文重铺、重开并执行原生复查。不得把网页或离线通过当作可制造结论。

## 从焊盘开始连接普通信号

1. 明确授权的网络、线宽、间距、换层、区域和障碍。只处理已有器件布局的普通信号。对照设计约束，把敏感网络加入 protectNets。UNROUTED 只表示没有解析到这条网络的线和过孔。先核对实际铺铜及飞线。已有走线使用下方局部修复命令，不可为匹配输入而删除已有设计。
2. 优先运行 `node scripts/routemind.mjs route-netlist board.epcb2 rules.json jobs.json netlists.json [out.candidate.epcb2]`。方括号表示可选。netlists.json 是 native-netlists.js.txt 同工程采集的完整回包。命令先比对原理图、PCB 网表与磁盘焊盘，从原理图提取 expectedPads，从 PCB 网表提取 trackPhysics。报告中的 rules 可用于 review。若手中已有独立核对的全套引脚映射，可改用 `node scripts/routemind.mjs route-pads board.epcb2 rules.json jobs.json [out.candidate.epcb2]`，在规则中提供 expectedPads，在 jobs.json 中提供 trackPhysics 作为工程规则的单位参照。
3. jobs.json 需要 sha256、reviewedWindow 为 true、bounds 为 [左,下,右,上]、stepsMil 为一至四个正步长、jobs 为一至三十二项。每项含 net、widthMil。使用通孔时提供 via 对象，含 layers、diameterMil、holeMil、minRingMil、maxVias 和 penaltyMil。每网最多四个新孔。可在顶层用 maxOrders 限定一至六种选网顺序。只支持每网二至十二个编号唯一的焊盘。如必须沿用唯一现有焊盘内过孔，需在该网络明确给出 escape 对象，含 id、pin、layer，分别为原孔标识、所属引脚名和授权出线层。禁止自行新增盘中孔。
4. 工程规则只处理默认值和直接 NET 选择器的单组线宽与通孔尺寸。校准须能与毫米网表交叉验证。区域、继承和分组尺寸规则需要额外复核。间距、板边、层叠、阻抗与制造能力必须独立确认。全组成功才输出新文件。输出后仍需重铺、重开、原生复核、格式检查与工程评估。

## 生成受限候选

- 线宽、断口和孔环使用 `node scripts/routemind.mjs fix board.epcb2 rules.json request.json new.candidate.epcb2`。将报告里的 sha256、kind、id 写入请求，GAP_HINT 同时使用 otherId。支持 THIN、GAP_HINT、VIA_RING。每次只选一个疑点，生成后重新扫描。
- 孔环默认只查。经确认同时给出 minRingMil 和 maxRepairViaMil 后，fix 和 repair 可试算普通通孔的外径，按钻孔直径加两倍最小环宽计算。超出外径上限、引入同网焊盘接触或违反已解析的避障条件时拒绝修改。不改钻孔和中心位置。blockingPad、beforeMil、afterMil 可定位新接触风险。不得因扩环受阻而自动缩孔或移动孔位。
- 局部避障使用 `node scripts/routemind.mjs detour board.epcb2 rules.json request.json new.candidate.epcb2`。请求含 sha256、ids（连到中段起点的支线、中段、连到中段终点的支线，三项按序）、stepMil、maxShiftMil。只接受水平或垂直中段与正交或 45 度邻段。外端点固定，尝试双向平移。受保护、无法找到合法候选或结构不符时报告原因，不扩大权限。
- 用 `node scripts/routemind.mjs compare board.epcb2 new.candidate.epcb2 rules.json NET1 NET2` 复核候选，只传预期改动的网络。HOLD 时逐项分析，不能自动采纳。NEEDS_NATIVE_REVIEW 只说明可以送入原生复检。候选永远保留在副本中。

## 自动寻找修复与人工复核

在 scan 后先列出故障网络、预计影响和未覆盖项。未经确认不得扩大网络范围。新规则 matchGroups 形如 `[{"nets":["DP","DN"],"maxSkewMil":5}]`，returnVia 形如 `[{"nets":["CLK"],"reference":"GND","maxDistanceMil":40}]`。数值仅示例。两项均为几何提示，前者按网络所有直线长度之和比较，后者比较过孔中心距。保护这些网络、差分及等长组记录和锁定层，缺数据时列为待核查。

1. `node scripts/routemind.mjs review board.epcb2 rules.json before.html` 生成可缩放、可选层的离线页面。含工程数据，仅本地保管。可导出所选网络的 scope.json。用户授权一个网络意味着允许在该网络上寻找多个点，不代表可以改原文件。
2. `node scripts/routemind.mjs repair board.epcb2 rules.json scope.json` 在内存中试算。scope 包含 sha256、nets、stepMil、maxShiftMil，可加 maxSteps（默认 4，上限 32）。从接触和间距问题搜索可移动三段线，也尝试修复线宽。每一步复扫，最多试算 96 次。缺口需人工确认，禁止批量猜测连接。HOLD 时无输出板图。
3. 核对每步修改和剩余疑点。追加新文件名 `out.candidate.epcb2` 才会写候选。再次执行 review，在 HTML 文件名后添加候选路径以叠加修改，使用新的 HTML 路径。对照规则和原理图核实。

## 焊盘、边界与断点

读入 PCB 独立焊盘和内嵌 FOOTPRINT。用器件 ID、焊盘号和局部 ID 关联 PAD_NET。底层翻转器件、特殊分层焊盘、未支持的弧形或带洞区域等计入 unsupported，有未解析对象就停止自动修改。支持圆形、直角矩形和长圆焊盘，板框与禁布区支持圆、未旋转的直角矩形和直边多边形。对已解析图元，线到异网焊盘沿用 clearanceMil。板边和禁布区额外退距分别指定 edgeMarginMil 和 keepoutMarginMil，未给定时只检查越界或接触。

用 checkNets 显式列出需要检查的网络。OPEN_HINT 表示可识别的铜对象分成多组。铺铜可能连通分组，因此只作定位依据。运行 `node scripts/routemind.mjs suggest board.epcb2 rules.json ENCA ENCB` 获取自由端点、层号与距离。确认实际飞线和设计意图后，可以用 net 替代下面单个连接里的 from 和 to，例如 `{"net":"ENCA","stepMil":2,"bounds":[600,500,1900,750]}`。仅当几何上有两组、两个自由端点且属于不同组时才尝试按网络推断。不能将只凭距离得到的建议直接用于生产。复核页面支持输入位号加焊盘号（如 C100.1）后按回车定位。

## 局部自动布线

对明确知道必须相连的普通网络，先核实焊盘、铺铜、弧线、板框和禁布范围。只有用户已确认可用窗口才允许 reviewedWindow=true。运行 `node scripts/routemind.mjs route board.epcb2 rules.json windows.json [out.candidate.epcb2]`。省略输出只做预演。请求示例

```json
{"sha256":"替换为实际指纹","reviewedWindow":true,"connections":[
  {"from":["原走线ID","b"],"to":["另一段ID","a"],"stepMil":5,"bounds":[0,0,200,100]}
]}
```

a 是起点，b 是终点。区域依次为最小 X、最小 Y、最大 X、最大 Y。连接的自由端点应同网、同宽，默认同层。允许保留网格外的实际端点。最多 8 项连接，尝试轮换顺序，按长度及过孔代价比较完整方案。A* 避开已解析的直线、普通过孔、焊盘、板边和禁布区，不移动元件。预演和写入会各自分配新图元 ID，以最终写入的哈希为准。

确认叠层、孔径和制造限制后，才可在单个连接中增加 `"via":{"layers":[1,2],"diameterMil":14,"holeMil":6,"maxVias":2,"penaltyMil":25,"minRingMil":3}`。数值仅用于演示。layers 需要列出允许走线的 2 至 8 个信号层并包括起止层。仅支持普通通孔，逐层核对沿途障碍，包括未选作走线层的内层。不能以选层限制通孔实际贯穿范围。不支持盲埋孔或平面层打孔。每个连接可设 1 至 4 个新孔上限。penaltyMil 为每个换层过孔的等效长度代价。全局或连接必须给出正的最小环宽，同时提供时新孔取更严格值。全局规则仍检查旧孔。点击复核页面的新孔按钮，核实新孔所接走线与各层铜面。

## 候选准入

route 请求的顶层还可指定 `"fallbackStepsMil":[3,2]`。每个连接仍须有初始 stepMil。首轮所有网络顺序都失败时，依次尝试最多三个额外网格。每轮从原图重新开始，保持原有规则与范围。检查 attempts 中的 steps 和每次失败原因。

对所有候选运行 compare、review 及 `node scripts/routemind.mjs validate board.epcb2 out.candidate.epcb2`。validate 需要本机大陆版 lceda-pro 在 PATH 中，调用 format validate。HOLD、工具不可用或名单不完整时停止交付。即使 added 为空也要看原有错误。FORMAT_ONLY 仅表示文档格式检查无错误或警告，仍须核实跨文档引用。之后再在独立副本中核对原生 DRC、未连接数、器件和网表、覆铜及制造文件。未通过不能标称可生产。

## 对接上游自动画板 Skill

### 原生检查与引脚复核

在独立副本对应的 OFFLINE、headless、origin=cli 且 status=alive 的会话中检查。核对 session list 的 path 与真实文件路径、PCB UUID、工程 ID 和 tabId。检查工具先查当前版本文档。invoke 返回 ok 只表示执行完成。全程记录文件 SHA-256、CLI 版本和会话来源。报告及网页包含工程数据，勿公开上传。任何超时先核查原会话与文件变化，不可重复发起写入。

- 对已激活的 PCB 使用 `<cli> invoke --session <sid> --code-file scripts/native-check.js.txt`。默认只读，保存完整 JSON 回包为 inspect.json。读取布尔 DRC、详细分组、飞线状态和全部分页。分组长度不能当作错误总数。
- 仅对已获准的可丢弃副本，明确传入 `{"action":"repour-copy","confirmCopy":true,"project":"工程ID","uuid":"板号","tab":"标签ID"}`。提前留存完整重铺前文件。重铺可能自动落盘。关闭本次专用会话后运行 `node scripts/routemind.mjs check-repour before.epcb2 after.epcb2`，只接受 PCB 时间信息和可确认的计算填充变化。重开副本再取只读 inspect.json，不能直接复用重铺报告。
- 核实同一板对应的原理图页，再以同样的 invoke 调用 scripts/native-netlists.js.txt，传入 `{"pageUuid":"页号","pcbUuid":"板号","project":"工程ID"}`。脚本会切换标签页并尝试回到原 PCB。完整 JSON 回包另存 netlists.json。采集前后核对同一工程指纹，防止混用旧报告。
- `node scripts/routemind.mjs native-audit board.epcb2 netlists.json inspect.json` 交叉比对两份 JLCEDA 2.0.0 网表与磁盘 PCB。多个实体焊盘共享引脚编号时逐一核对。检查 issues、channels、violations、active、ratlines 和 unsupported。HOLD 时绝不交付。VERIFY_FORMAT_AND_ENGINEERING 仍需独立格式和电气复核。
- 唯一原生错误为 Import Changes 网表错误，且唯一差异是通道标识时，可用 `node scripts/routemind.mjs fix-channels board.epcb2 netlists.json inspect.json sha256 [out.candidate.epcb2]`。仅限核实过的副本。不得自动全量同步。对变化的器件逐一确认 from 和 to。此专用检查只修改已有 Channel ID，不能用通用走线 compare 放行。用独立的新副本打开修复结果，重新采集网表、飞线、DRC 并进行格式校验。
- `node scripts/routemind.mjs review original.epcb2 rules.json out.html candidate.epcb2 netlists.json inspect.json` 会实时对候选调用本机 CLI 格式检查，并展示原生报告和通道变化。只能与采集时的同一文件配套使用。严禁把旧工程中的封装过孔 PAD_NET 自动替换成 FOOTPRINT_NET，已观察到编辑器内 GND 连接丢失的风险。

### 分组自动布线

使用本机 easyeda-cli Skill 的只读探测脚本和版本对应的 --help、doctor、session list、doc api。先确认 CLI、会话、工程路径和当前 PCB，确认单独工作副本，不能仅凭 UUID 判断已复制。版本不提供所需接口时停止原生阶段。检查 PCB_Document.autoRouting、PCB_Drc.check、DMT_SelectControl.getCurrentDocumentInfo 和 IPCB_AutoRoutingProps。代码参数属于异步函数体，不能直接用 Node 运行。

1. 在已授权的独立工程副本中先执行只读命令 `<cli> invoke --session <sid> --args '{"action":"inspect"}' --code-file scripts/eda-stage.js.txt`。核对 target、before.nets、before.details。任何原生 DRC 项先处理。未连接项如果在该版本也被归入 DRC，此阶段会保守拒绝，不绕过规则。
2. 根据引脚密度和阻挡情况给普通网络排序，先走出口稀少的网络。排除特殊布线和锁定对象。说明选择理由、规则和放弃条件。避免对全板发出无参布线。只在明确获准、且核实路径不是原工程后，替换上一步 args 为含 action="route-copy"、confirmCopy=true、project、uuid、tab、nets 的 JSON；标识对应最新 target.parentProjectUuid、uuid、tabId。每次只处理一个小组。脚本请求 existingPrimitiveMode=keep，不主动保存。遇到超时先查询状态，避免重复执行。
3. HOLD、例外或超时可能意味着副本已变化。停止该组，检查副本，必要时从原件另建副本。REVIEW_CONNECTIVITY 仍需核对剩余飞线、焊盘连接、网表、差分和等长、设计规则及非目标线路。已授权保存副本时重开复检，并用 compare 核对。新走线可能触发保守的端点检查，按具体位置人工核对。
4. 记录模型版本、输入指纹、每轮工具参数、失败方案、修改前后 DRC 和未连数、人工操作及未验证项。没有实际运行的指标标为未知。功能可用性、高速信号、热和可制造性需要独立验证。

