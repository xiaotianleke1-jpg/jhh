# 十层板双通道联合补线

[上一步练习](TEN-LAYERS.md#在同一块十层板保留双通道-128-条数据线)分两批补齐 A、B 通道。这次用同一份同时缺少 128 条数据线的输入，一次输出完整候选。保留所有原有引脚、扇出、过孔、选通线与元件位置。两个通道在内存中有先后顺序，写入前共同核对。任何一组失败都停止。

## 从公开工程复现

在 RouteMind 目录运行。先按[十层练习的准备说明](TEN-LAYERS.md)准备固定版本的 H610 目录工程、Node.js 和嘉立创专业版 CLI。将 `$h610` 指向解压得到的 `H610-eprj3`。所有输出路径都用新目录。板图、图纸和制版文件仅在本机生成。

```powershell
node --max-old-space-size=6144 examples/ten-joint.mjs --run $h610 D:/test/ten-joint
node --max-old-space-size=6144 examples/ten-joint.mjs --replay D:/test/ten-joint/verified
```

第一条命令先将公开六层样板扩展成十层练习副本。只在副本中采用[已做过独立复核的 B59 锁定孔方案](TEN-LAYERS.md#从-a-通道结果继续验证-b-通道)，保留两孔中与原线端对齐的孔。该步骤在断线输入生成时完成，单独计数。脚本核对规定的样板和候选走线几何，才会自动执行。第二条命令只读取之前存下的五次会话。切勿将此样板的孔位取舍、层分配或长度目标照搬到产品工程。

也可从已有的 `channel`、`median` 或 `guided` 的 **input 目录**继续。这里需要同时断开第一通道的原始练习输入。脚本校验整个图形，允许两处文档保存元数据及填充块的临时编号不同。每次试算、请求和恢复仍绑定本次真实板图及图纸指纹。

```powershell
node --max-old-space-size=6144 examples/ten-joint.mjs --prepare D:/test/guided/input D:/test/pair
node --max-old-space-size=6144 skills/routemind/scripts/agent.mjs D:/test/pair/input --length-targets D:/test/pair/length-targets.json --reference-layer 21 --out D:/test/preview
```

打开 `preview/inner-bank.html`，搜索 B14 或 A28，查看所在层、平面线长、目标偏差及所在组的极差。通过“查看完整路径”核对实际端点、分层和避让条件。确认两个通道后把联合请求另存为 `D:/test/jhh-inner-pair.json`，再执行下面的命令。

```powershell
node --max-old-space-size=6144 skills/routemind/scripts/agent.mjs D:/test/pair/input --request D:/test/jhh-inner-pair.json --repour --out D:/test/verified
node --max-old-space-size=6144 examples/ten-joint.mjs --replay D:/test/verified
```

在 `verified` 打开 `inner-checked.html` 查看总览，`reference.html` 对照最终 L8 铺铜，`poured/Review.eprj3` 查看重开后的工程副本。预览和复检分开保存。中断时使用[五步恢复](RESUME.md)，先查询 `inner-resume.mjs` 的状态。完整记录支持离线恢复和 `inner-compare.mjs` 逐份比较。

## 已验证的联合方案

| 检查项 | 同时断线 | 仅重铺对照，独立重开 | 联合补线，独立重开 |
| --- | ---: | ---: | ---: |
| 飞线 | 128 | 128 | 0 |
| PCB 错误 | 1,319 | 1,319 | 1,063 |
| 过孔 | 6,645 | 6,645 | 6,645 |
| 直线段 | 24,019 | 24,019 | 30,528 |

- A 通道 64 条线使用物理 L9，B 通道 63 条线在 L7、B14 在 L9。逐段核对新增的 6,509 段走线，在 L7 新增 3,546 段、L9 新增 2,963 段。另有 32 条内存网络长度不变。L7、L8、L9 在这份叠层中对应嘉立创 ID 20、21、22。
- 逐线最大平面长度偏差分别为 4.147960 和 4.638842 mil。对应的八线组最大极差分别为 5.894950 和 5.359170 mil。L9 两通道新增走线之间最小净距为 4.45 mil。L7 最小净距为 4 mil，刚好达到本次几何规则下限。
- 两次独立原生试验均检查了 111 个重铺铜区和 25 份制版输出。两份重开的板图在 111 行铺铜内只有 12,624 个填充块编号不同。两次运行的 25 份有效制版内容一致。另一次读取同一套采集记录进行离线恢复，板图和 25 份文件逐字节一致。见[联合实测摘要](evidence/ten-joint.json)。

## 使用条件

每个通道需要完整的八组长度表。求解器先为第一个通道搜索并按指定参考层做等长平移，再把其路径作为第二个通道的障碍。除每组的线宽及净距外，还会用两种实际线宽检查同层跨通道距离。参考铜层必须同时相邻。过孔出口、连接器截面、窄口排列和备用层由[样板约束](examples/ten-dual-guides.mjs)指定。只在已核实的固定通孔和插槽之间走线。没有给求解器输入被删线段。

在 `--prepare` 或 `--run` 命令末尾增加 `--margin` 可试算另一套约束。B37 改走 L9，窄口重排为八根线。局部优化只沿相邻直线移动折点。要求新增净距至少为 4.05 mil，仍需通过全板检查。原有铜之间的违规不在该阈值的检查范围内。

**保持 HOLD。** 两种方案均使用测试叠层和选通对平均长度。宿主长度含 B28 扇出分支及两段孔内选通线。还需复核选通方向、盘中孔、时序、阻抗、回流和板厂工艺。联合补线原版仍有 1,014 项间距错误、48 项封装内间距错误、1 项网表错误，另有 1,384 项格式错误。缺少实物打样和上电验证。
