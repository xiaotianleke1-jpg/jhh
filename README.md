# jhh · 嘉立创 PCB 设计助手

#嘉立创EDA AI生态热身赛

面对一块已有原理图和 PCB 的板子，jhh 可以检查错误，在独立副本中试修或布线，也可以只帮你查看手工选中的线和孔。Codex 等宿主可读取 [RouteMind 技能说明](RouteMind/skills/routemind/SKILL.md)，调用本地工具。**目前是工程试用版，所有结果都需要人工复核。**

| 我想做什么 | 如何开始 | 已验证的范围 |
| --- | --- | --- |
| 找出问题并试修 | 打开 [jhh.cmd](RouteMind/jhh.cmd)，选目录工程的 `.eprj3`，第一次选「否」只检查 | [四层板定位孔](RouteMind/HOLE-DETOUR.md)的 3 项间距报错修至 0。[六层 H610](RouteMind/NESTED-DRILLS.md) 的 PCB 报错从 1,064 降至 773，保留其他待查问题 |
| 让程序试布复杂板 | 先阅读[整板试布](RouteMind/MATRIX-BOARD.md)与[内存线重布](RouteMind/INNER-BANK.md#四组相邻内存数据线联合试布) | 在给定器件位置的四层板上布通 74 条网络。六层 H610 测试副本保留扇出与过孔，联合重布人为移除的 32 条内存数据线，飞线 32 → 0 |
| 自己画，随时检查 | 在嘉立创 PCB 中选中 1 至 32 个直线段或普通过孔，双击 [jhh-selection.cmd](RouteMind/jhh-selection.cmd) | [选区报告](RouteMind/SELECTION.md)列出相关间距、对象编号及网络长度，可比较两次手工检查。需要保留空间时可画避让框重新试布 |

### 第一次使用

Windows 需要 Node.js 22 或更新版本。读取工程还需要嘉立创 EDA 专业版桌面端和可用的 `lceda-pro` 命令。先保存工程，使用副本试验。打开[使用指南](RouteMind/DESKTOP.md)查看输入格式和各个按钮的作用。纯软件示例可以运行 `node RouteMind/examples/demo.mjs`。

多层求解器在 [EasyEDA Agent 固定版本](https://github.com/zhoushoujianwork/easyeda-agent/tree/add9e801a3351d8d56f85c3bb6a3749bca8f22c3) 上扩展。源码版请参照[构建说明](RouteMind/MULTILAYER.md)和[上游许可](RouteMind/solver/UPSTREAM-LICENSE)。试用包带有校验过的求解器，可直接打开包内的 `index.html` 查看示例。

### 如何理解结果

- DRC 指设计规则检查。飞线表示软件判定尚未布通的连接。两项都为零时，仍需检查原理图、电气设计、供电、阻抗、时序和实物表现。
- 六层板的多轮试修在公开测试副本上模拟了设计者确认，含采样短接和锁定孔处理。继续试移 145 个过孔后，报错降至 570，但因[重铺后的制版变化](RouteMind/CONTACTS.md)超出局部复核范围，**这份结果已被拦截**。六层内存布线使用另一个副本，不能把不同试验的改进累加。
- 所有样例均未打样通电。当前版本依赖已有设计和规则，无法从一句需求独立交付任意可生产的复杂板。

[全部功能与局限](RouteMind/README.md) · [脱敏测试记录](RouteMind/evidence) · [回归测试](RouteMind/tests)
