# jhh · 嘉立创 PCB 设计助手

#嘉立创EDA AI生态热身赛

面对一块已有原理图和 PCB 的板子，jhh 可以检查错误，在独立副本中试修或布线，也可以只帮你查看手工选中的线和孔。Codex 等宿主可读取 [RouteMind 技能说明](RouteMind/skills/routemind/SKILL.md)，调用本地工具。**目前是工程试用版，所有结果都需要人工复核。**

## 目标验收表

| 我想做什么 | 如何开始 | 已验证的范围 |
| --- | --- | --- |
| 找出问题并试修 | 打开 [jhh.cmd](RouteMind/jhh.cmd)，选目录工程的 `.eprj3`，第一次选「否」只检查 | [四层板定位孔](RouteMind/HOLE-DETOUR.md)的 3 项间距报错修至 0。[六层 H610](RouteMind/NESTED-DRILLS.md) 的 PCB 报错从 1,064 降至 773，保留其他待查问题 |
| 让程序试布复杂板 | 先阅读[整板试布](RouteMind/MATRIX-BOARD.md)与[内存线重布](RouteMind/INNER-BANK.md#四组相邻内存数据线联合试布) | 在给定器件位置的四层板上布通 74 条网络。六层 H610 测试副本保留扇出与过孔，联合重布人为移除的 32 条内存数据线，飞线 32 → 0 |
| 自己画，随时检查 | 在嘉立创 PCB 中选中 1 至 32 个直线段或普通过孔，双击 [jhh-selection.cmd](RouteMind/jhh-selection.cmd) | [选区报告](RouteMind/SELECTION.md)列出相关间距、对象编号及网络长度，可比较两次手工检查。需要保留空间时可画避让框重新试布 |

**线长相同，走的路也相同吗？** [四组路径对照](RouteMind/SCATTERED.md#四组路径对照)按网名比较两份独立试布。在 28 条和 32 条方案里，A10 都是 2569.821730 mil，实际走线分别有 28 段和 26 段。点「同长但路径不同」即可定位它。AI 助手也可运行 `node RouteMind/examples/memory-review.mjs --compare 28 32` 获取变化清单。

**整组和零散缺线也能一起补。** 在[混合缺线练习](RouteMind/SCATTERED.md#整组与局部同时缺线)选「补 16 条」，查看四组各补 2、3、8、3 条的方案，原有 16 条保留线不动。再点「查看 8 + 8 的记录」，可对照两组全部重布的方案。两份副本都补了 16 条，其中只有 11 条网名相同。

**不想重画已经布好的线？** [跨组补线](RouteMind/SCATTERED.md)会按每组实际缺线规划。在六层 H610 公开样板的四份独立练习副本里，分散在不同组的 2、8、12、28 条飞线都在重铺、重开后归零。28 条案例保留 A7、A15、A23、A31，未新增过孔。原板 1,064 项 PCB 报错仍在，尚未验证时序或实物。

**手画一个避让框，能少动几条线吗？** 在 28 条缺线的练习中，A9 的两个拐点右移 42 mil，另 27 条新线路径逐点保持不动。[离线对照页](RouteMind/SCATTERED.md#只挪动两个拐点)可拖动 A9，查看它离红框和 A11 还有多少间距。选「补 28 条」后点「人工避让后」即可试用。

**能补六条，为什么五条反而停了？** 在六层 H610 公开样板上，每次从一份新副本移除内层数据线。保留 A7，从 A6 开始增加缺线，缺 1、2、3、6、7 条的五份副本重开后飞线归零。缺 4、5 条与单独缺 A3 的三份副本中，A3 超出线长上限，程序停止。[五线和六线的输入只差 A1](RouteMind/INNER-BANK.md#同组只缺一条或几条)。五线时 A1 必须保留，六线时可以一起规划。超长定位页会标出值得复核的锁定线段，原板保持不动。

**同样只缺两条，能补回吗？** A6、A22 两条可补齐。把 A6 换成 A3 后，在联合布线窗口内即使让 A3 独占空间，也至少超长 1.994159 mil。两条飞线均保留，详见[同条件对照](RouteMind/SCATTERED.md#两条飞线的对照)。

**是这次绕远了，还是空间确实不够？** 在单独缺 A3、缺四条和缺五条的三份副本上，即使只考虑 A3，保留当前窗口、内层、端点和线宽间距，它也至少超长 4.795456 mil。程序通过[线长下界](RouteMind/INNER-BOUND.md)识别这种情况，提前结束重复搜索。下界不足以判断时继续试布。

**A3 超长时，先复核哪些原线？** 在下界计算中保留 A0、A1，即使让同组另外五条原线全部让出空间，A3 仍然超长。用三份独立缺线副本[对照这条建议](RouteMind/INNER-BOUND.md#先复核哪些原线)，A3 和 A0 或 A1 一起缺失时都能补齐，和 A2 一起缺失时仍被拦截。程序不自动解锁或移除原线。

完整的[验收表与判定方法](RouteMind/ACCEPTANCE.md)列出输入、预期结果和未验证项。[AI 宿主复现步骤](RouteMind/AGENT-RUN.md)给出任务提示词和工具命令。

## 安装与运行

准备 Git 和 Node.js 22 或更新版本。用 PowerShell 执行以下命令，无需执行 npm install。已下载源码的用户直接进入仓库根目录，执行最后两行。

```powershell
git clone https://github.com/xiaotianleke1-jpg/jhh.git
Set-Location jhh
node --version
node RouteMind/examples/acceptance.mjs
```

打开终端最后打印的 `index.html`，可切换前后状态和铜层。同目录的 `checks.json` 保存每项输入的指纹和计算结果。这五项使用内置合成数据，可以离线运行，无需嘉立创客户端、模型账号或密钥。

想看六层板的实测线长，可在验收页点击「对照六层板的 26 份实测摘要」。先选「5 条拦截」，再点「对照六条缺线的副本」查看差异。选「补 3 条」，把试看范围从 ±5 改为 ±0.5 mil，原先 3 条新线都在范围内，此时只有 2 条。点 A5 可查出它的偏差为 +0.590418 mil。五条保留线只参与整组极差计算。试看不会改板或放宽实际约束。

只核对这 26 份公开记录可运行 `node RouteMind/examples/memory-review.mjs --check`。预期为 21 份复检摘要和 5 份超长拦截记录通过核对。去掉 `--check` 可单独生成页面。此步骤根据仓库数据复算数值，重新执行嘉立创原生检查请按[六层样板说明](RouteMind/INNER-BANK.md)操作。

### 五个可单独复现的案例

| 案例 | 从仓库根目录执行 | 预期结果 |
| --- | --- | --- |
| 局部试修 | `node RouteMind/examples/acceptance.mjs repair --check` | 接触疑点 1 → 0，调整三段线，锁定接地孔不动 |
| 四层试布 | `node RouteMind/examples/acceptance.mjs window --check` | 四条网分别从两段断开的铜线变成一个连通整体，新增过孔 0 |
| 跨层连接 | `node RouteMind/examples/acceptance.mjs cross --check` | 仅 SIG0 借两个通孔绕到底层再返回，断路提示 1 → 0 |
| 人工避让 | `node RouteMind/examples/acceptance.mjs assist --check` | 两条差分线同时改道，各约 496.274 mil，平面长度差为 0 |
| 异常拦截 | `node RouteMind/examples/acceptance.mjs blocked --check` | 通道封死，输出 `candidate:false` 和原因，不生成路线 |

每条命令应打印对应案例的 `PASS`，退出码为 0。最后一项以正确拦截为通过条件。`--check` 只检查，不生成页面。一次验证全部案例可用 `node RouteMind/examples/acceptance.mjs all --check`。运行完整回归可用 `node --test RouteMind/tests/*.test.mjs`。

### 在嘉立创中试用

内存补线复检遇到关机中断时，双击 [jhh-resume.cmd](RouteMind/jhh-resume.cmd)，选择原结果中的 `selected.json`。[恢复指南](RouteMind/RESUME.md)说明如何在新副本上继续、离线复核完整记录，以及对比两次输出。

Windows 上另需嘉立创 EDA 专业版桌面端和可用的 `lceda-pro` 命令。先保存工程，使用副本试验。打开[使用指南](RouteMind/DESKTOP.md)查看输入格式和各个按钮的作用。可以从公开样板[生成缺线练习](RouteMind/INNER-BANK.md#自己生成练习输入)。在同一份六层 32 线练习中[加入避让框](RouteMind/INNER-BANK.md#在-32-条线中为一处空间改道)，复检结果只有 M_DATA_A6 改道，铜边净距为 13.9 mil。

多层求解器在 [EasyEDA Agent 固定版本](https://github.com/zhoushoujianwork/easyeda-agent/tree/add9e801a3351d8d56f85c3bb6a3749bca8f22c3) 上扩展。源码版请参照[构建说明](RouteMind/MULTILAYER.md)和[上游许可](RouteMind/solver/UPSTREAM-LICENSE)。试用包带有校验过的求解器，可直接打开包内的 `index.html` 查看示例。

### 如何理解结果

- DRC 指设计规则检查。飞线表示软件判定尚未布通的连接。两项都为零时，仍需检查原理图、电气设计、供电、阻抗、时序和实物表现。
- 六层板的多轮试修在公开测试副本上模拟了设计者确认，含采样短接和锁定孔处理。继续试移 145 个过孔后，报错降至 570，但因[重铺后的制版变化](RouteMind/CONTACTS.md)超出局部复核范围，**这份结果已被拦截**。六层内存布线使用另一个副本，不能把不同试验的改进累加。
- 所有样例均未打样通电。当前版本依赖已有设计和规则，无法从一句需求独立交付任意可生产的复杂板。

[全部功能与局限](RouteMind/README.md) · [脱敏测试记录](RouteMind/evidence) · [回归测试](RouteMind/tests) · [演示步骤与复现](RouteMind/DEMO.md)
