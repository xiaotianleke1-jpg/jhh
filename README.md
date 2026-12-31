# jhh · 嘉立创 PCB 设计助手

#嘉立创EDA AI生态热身赛

面对一块已有原理图和 PCB 的板子，jhh 可以检查错误，在独立副本中试修或布线，也可以只帮你查看手工选中的线和孔。Codex 等宿主可读取 [RouteMind 技能说明](RouteMind/skills/routemind/SKILL.md)，调用本地工具。**目前是工程试用版，所有结果都需要人工复核。**

## 目标验收表

| 我想做什么 | 如何开始 | 已验证的范围 |
| --- | --- | --- |
| 试用十层布线 | 先看[十层实测对照页](RouteMind/TEN-LAYERS.md#直接查看实测结果)，另见[原生十层 HDI 补线](RouteMind/TEN-HDI.md) | 嘉立创改层副本的 74 个网络整板布通，另一份副本[分两次补回 128 条内存数据线](RouteMind/TEN-LAYERS.md#在同一块十层板保留双通道-128-条数据线)，逐段核对并保留 1,063 项原有 PCB 报错。KiCad 原生十层板从残留线头恢复 32 处断路。均未做电气签核 |
| 找出问题并试修 | 打开 [jhh.cmd](RouteMind/jhh.cmd)，选目录工程的 `.eprj3`，第一次选「否」只检查 | [四层板定位孔](RouteMind/HOLE-DETOUR.md)的 3 项间距报错修至 0。[六层 H610](RouteMind/NESTED-DRILLS.md) 的 PCB 报错从 1,064 降至 773，保留其他待查问题 |
| 让程序试布复杂板 | 先阅读[整板试布](RouteMind/MATRIX-BOARD.md)与[内存线重布](RouteMind/INNER-BANK.md#四组相邻内存数据线联合试布) | 在给定器件位置的四层板上布通 74 条网络。六层 H610 测试副本保留扇出与过孔，联合重布人为移除的 32 条内存数据线，飞线 32 → 0 |
| 自己画，随时检查 | 在嘉立创 PCB 中选中 1 至 32 个直线段或普通过孔，双击 [jhh-selection.cmd](RouteMind/jhh-selection.cmd) | [选区报告](RouteMind/SELECTION.md)列出相关间距、对象编号及网络长度，可比较两次手工检查。需要保留空间时可画避让框重新试布 |

## 先试这三个问题

| 你想知道什么 | 建议先看 | H610 样板上观察到的结果 |
| --- | --- | --- |
| 这根线补不回，先查哪里？ | [A3 超长定位](RouteMind/INNER-BOUND.md#先复核哪些原线) | 固定 A0、A1 时，即使在计算中忽略同组另外五条原线，A3 仍至少超长 4.795456 mil。优先检查这两条线附近的通道，不自动解锁原板 |
| 部分线路已经画好，能否只补缺失的部分？ | [跨组补线](RouteMind/SCATTERED.md#整组与局部同时缺线) | 同样补 16 条，既可以处理两个完整组，也能处理四组各缺 2、3、8、3 条的情况。第二份副本保留了这四组的另外 16 条原线 |
| 加了避让框，实际改动有多大？ | [拖动 A9](RouteMind/SCATTERED.md#只挪动两个拐点) · [本机叠图](RouteMind/INNER-DIFF.md) | 在 28 条练习中，仅 A9 两个拐点向右移动 42 mil，线长和段数均未变。其他 27 条新线路径逐点相同 |

**比较自己的两次试布**　双击 [jhh-diff.cmd](RouteMind/jhh-diff.cmd)，依次选择两个完整复检目录里的 `recheck.json`，等待离线复算。叠图会标出变化的线段，支持逐个顶点查看坐标。输入记录不完整或原板还有其他改动时停止比较。

**没有工程也可以看结果**　按下方步骤运行离线案例，打开[四组路径对照](RouteMind/SCATTERED.md#四组路径对照)。在 28 条和 32 条独立试布中，A10 的线长都是 2569.821730 mil，路径却分别有 28 段和 26 段。点「同长但路径不同」即可找到它。AI 助手也可运行 `node RouteMind/examples/memory-review.mjs --compare 28 32` 查看变化清单。

[五份密集补线结果](RouteMind/SCATTERED.md#从-28-条到-32-条)覆盖同一块六层公开样板分别缺 28、29、30、31、32 条数据线的情况。每份重开后飞线都归零，未增加过孔。各自原有的 1,064 项 PCB 报错仍在。

<details>
<summary>为什么有时缺六条能补齐，缺五条反而被拦截？</summary>

[五线和六线的输入只差 A1](RouteMind/INNER-BANK.md#同组只缺一条或几条)。五线副本保留 A1，A3 在当前窗口和规则下至少超长 4.795456 mil。六线副本可以把 A1 一起规划，重开后飞线归零。程序只在得到超限下界时才据此结束重复搜索。

[同样缺两条的对照](RouteMind/SCATTERED.md#两条飞线的对照)也有不同结果。缺 A6、A22 能补齐，改成缺 A3、A22 后，按这两组共同的布线窗口和对应长度目标，A3 至少超长 1.994159 mil，保留两条飞线。

</details>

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

想看六层板的实测线长，可在验收页点击「对照六层板的 28 份实测摘要」。先选「5 条拦截」，再点「对照六条缺线的副本」查看差异。选「补 3 条」，把试看范围从 ±5 改为 ±0.5 mil，原先 3 条新线都在范围内，此时只有 2 条。点 A5 可查出它的偏差为 +0.590418 mil。五条保留线只参与整组极差计算。试看不会改板或放宽实际约束。

只核对这 28 份公开记录可运行 `node RouteMind/examples/memory-review.mjs --check`。预期为 23 份复检摘要和 5 份超长拦截记录通过核对。去掉 `--check` 可单独生成页面。此步骤根据仓库数据复算数值，重新执行嘉立创原生检查请按[六层样板说明](RouteMind/INNER-BANK.md)操作。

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
