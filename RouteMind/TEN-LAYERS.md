# 嘉立创十层板练习

这两块板来自公开的四层和六层工程。jhh 在独立副本中构造十层测试板，复用器件位置，验证布线、补线和独立复查。叠层厚度仅作练习。原生十层设计的测试另见 [KiCad HDI 实验](TEN-HDI.md)。

## 能做到什么

| 练习 | 交给程序的输入 | 如何判断结果 |
| --- | --- | --- |
| `matrix` 整板 | Prompt Badge，295 个器件，719 个焊盘，74 个网络，无现成走线和过孔 | 嘉立创重铺后独立重开。飞线 621 → 0，PCB 报错 695 → 0，原理图仍有 1 条 ATTRMATCHCODE 和 24 条 CHECKFLOATPIN 提示 |
| `memory` 四组内存线 | H610，保留原孔和顶层扇出，移除 32 条数据线在物理 L9 的 2,718 段走线 | 新增 1,589 段线，0 个新孔。重开后飞线 32 → 0。其他 128 条内存网络长度不变。PCB 报错 1,128 → 1,064 |
| `channel` 全通道 | H610，同一层同时断开 A/0 到 A/7 的 64 条数据线，共移除 4,094 段。保留各组选通线 | 规划时要求八组都通过，缺任一组则不交付。验收还要求五次独立会话复核、其他 96 条内存网络长度不变和十层光绘对照 |

另设 `median` 对照。在公开原板上只统计八组中位长度作为指定目标，使用与 `channel` 相同的缺线方式。两者的求解器均不读取被移除线段的位置。`channel` 仅取缺线后保留的两条选通线的平均平面长度作为各组目标。四组练习则从同通道另外四个完整组推算。各实验目标不同，不能直接用偏差排名。

## 在本机复现

从 RouteMind 目录执行。基础测试只需要 Node.js 22 或以上版本。完整复现还需 Git 与 [嘉立创 EDA 专业版 CLI](https://github.com/easyeda/easyeda-cli-skill)，本次使用 4.1.140.8cc86230。先确认 `lceda-pro doctor` 能连接并且版本匹配。CLI 运行时会创建多个独立副本，大板会耗时较长。不要选择自己的工程作为练习输入。

```powershell
node --test tests/inner-channel.test.mjs
lceda-pro doctor
git clone --filter=blob:none --no-checkout --config core.autocrlf=false https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai.git D:/jhh-badge
git -C D:/jhh-badge sparse-checkout set board/rev3-4layer
git -C D:/jhh-badge checkout --detach 84560a02a06ae3804fc7fb548f816f890463e947
git clone --filter=blob:none --no-checkout --config core.autocrlf=false https://github.com/easyeda/easyeda-viewer.git D:/jhh-viewer
git -C D:/jhh-viewer sparse-checkout set samples/H610-eprj3
git -C D:/jhh-viewer checkout --detach 6afb7258e8e46bd636240e8113a48a883f9488f8
```

选择包含一个 `.eprj3`、`pcb` 和 `sch` 的目录。使用全新输出路径，保持样板的文件换行与内容完整。程序检查固定版本的板图、图纸和项目清单指纹，只为这两份练习生成确认请求。输出的板图、制版文件和原理图留在本机。

```powershell
$badge = (Get-ChildItem -LiteralPath D:/jhh-badge/board/rev3-4layer -Recurse -Filter prompt-badge-4layer.eprj3).DirectoryName
$h610 = 'D:/jhh-viewer/samples/H610-eprj3'
node --max-old-space-size=6144 examples/ten-board.mjs --run matrix $badge D:/jhh-ten-matrix
node --max-old-space-size=6144 examples/ten-board.mjs --run memory $h610 D:/jhh-ten-memory
node --max-old-space-size=6144 examples/ten-board.mjs --run channel $h610 D:/jhh-ten-channel
node --max-old-space-size=6144 examples/ten-board.mjs --run median $h610 D:/jhh-ten-median
```

每条命令单独运行。成功时退出码为 0，打印 `HOLD` 和测量值。打开 `verified/index.html` 看流程和保留问题。整板看 `verified/matrix-board-checked.html`，内存线看 `verified/inner-checked.html`，核对后使用 `verified/poured/Review.eprj3`。有记录后可不启动编辑器，逐项复算并对照原生检查记录。

```powershell
node --max-old-space-size=6144 examples/ten-board.mjs --replay matrix D:/jhh-ten-matrix/verified
node --max-old-space-size=6144 examples/ten-board.mjs --replay memory D:/jhh-ten-memory/verified
node --max-old-space-size=6144 examples/ten-board.mjs --replay channel D:/jhh-ten-channel/verified
node --max-old-space-size=6144 examples/ten-board.mjs --replay median D:/jhh-ten-median/verified
```

## 修改和验收边界

- 从顶至底铜层 ID 为 1、15、16、17、18、19、20、21、22、2，间隔九层介质。L9 对应 ID 22。更多叠层规则见[多层检查](MULTILAYER.md)。
- [Prompt Badge 原板](https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai/tree/84560a02a06ae3804fc7fb548f816f890463e947/board/rev3-4layer)先在副本中关联 U6，再清空走线和过孔。L2、L3、L5、L8 保留给铺铜。jhh 预布 48 条阵列主线，嘉立创原生布线器完成其余连线。独立重开检查了 1,815 段走线、323 个通孔和十层合计 3,230 个过孔曝光。详见[整板布线](MATRIX-BOARD.md)。
- [H610 原板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/H610-eprj3)练习新增两个地铜轮廓，将 160 条内存网络的 9,814 段内层线迁往 L7、L9。保持原有 6,646 个过孔，重铺 111 处铜区。之后仅在测试副本中移除指定数据线。程序从缺线状态开始搜索，不把原线路径交给求解器。
- 在内存试验中，检查原始缺线、单独重铺、对照重开、补线重铺、结果重开。对照必须保留断路。补线只允许预期走线和重铺填充发生变化，复核十层和 25 份有效制版文件。四组试验最大平面长度偏差 4.524834 mil，新线与既有障碍最小间距 4.085711 mil，新线之间最小间距 4.285281 mil。原有 1,064 项 PCB 报错与 1,384 项格式错误仍需处理。
- 所有结果保持 `HOLD`。未验证阻抗、参考面连续性、封装延迟、时序、串扰、电源完整性、装配工艺或打样。十层能布通的实例不能推广到任意十层板。

## 手工指定目标

目标文件使用 mil。它绑定当前缺线板图的 SHA-256，按同一通道的 0 至 7 顺序提供八个完整分组的目标。每组八条新线逐条核对 ±5 mil 阈值，另列组内最长线减最短线。目标须在工程的长度规则许可范围内。完整练习的 `length-targets.json` 展示格式。不要复用其他工程的目标或确认请求。

```powershell
node skills/routemind/scripts/agent.mjs D:/jhh-ten-channel/input --length-targets D:/jhh-ten-channel/length-targets.json --out D:/jhh-ten-preview
```

仅在图纸、器件、端点、过孔、内层和八组长度都能核实的情况下生成预览。打开 `inner-bank.html` 可逐网查看，添加避让框，核对既有盘中孔、端点和长度依据后再导出请求。导出的请求包含目标，执行时只传 `--request 选定的请求.json --repour`。任何一组失败、混用通道、目标表缺失或校验不一致，均不应将候选视为通过。操作和断点续查见[内层补线](INNER-BANK.md)及[中断恢复](RESUME.md)。
