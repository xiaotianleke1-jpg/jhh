# 原生十层 HDI 断线修复

本例验证从残留线头恢复同一层内的局部连接。使用 [Tau Zero 固定版本](https://github.com/CopperPilot/tau-zero-rpi-clone/tree/769210b477d05ccbee607356cd48cd81ab11d1c7) 的硬件设计，沿用十层叠层、器件布局和已有微盲孔。原设计归上游作者所有，遵守上游 CERN-OHL-S-2.0 许可。本仓库提供 jhh 代码和数值记录，运行时从本地读取用户提供的固定版本。结果仅供复核。

## 复现

在 RouteMind 目录运行。无 KiCad 时也可以用 Node.js 22 以上版本运行第一条测试。完整复现需安装 [KiCad 10](https://www.kicad.org/download/) 及对应官方库，实测版本为 10.0.9。请把下列目录换成实际位置，输出必须是新目录。保持 hardware 下的本地库、映射表、原理图和规则文件完整。

```powershell
node --test tests/ten-hdi.test.mjs
git clone --no-checkout https://github.com/CopperPilot/tau-zero-rpi-clone.git D:/Reviews/tau-zero
git -C D:/Reviews/tau-zero checkout 769210b477d05ccbee607356cd48cd81ab11d1c7 -- hardware
$hardware='D:/Reviews/tau-zero/hardware'
node examples/ten-hdi.mjs --inspect "$hardware/tau-zero-rpi-clone.kicad_pcb"
node examples/ten-hdi.mjs --run $hardware D:/Reviews/ten-01 'C:/Program Files/KiCad/10.0/bin/kicad-cli.exe'
node examples/ten-hdi.mjs --replay D:/Reviews/ten-01
```

- `--inspect` 只读 KiCad 10 板图。列出各层线段数、平面长度、铜厚和孔跨层范围。要求铜层名称从 F.Cu、In1.Cu 至 In8.Cu、B.Cu，物理部分有对应铜层和九层介质。
- `--run` 核对 76 个输入文件的内容指纹，在本地创建五个目录。原始对照在 reference，受控缺线输入在 damaged，首次补线在 blind，引入长度目标之后的候选在 tuned，KiCad 重新填充铜区并保存的复检板在 reopened。打开 `reopened/tau-zero-rpi-clone.kicad_pcb` 看最终副本。检查未完成时不要使用中间文件。
- `--replay` 无需启动 KiCad。重新构造故障、重新求解并核对留存的原生报告、板图、铜层和钻孔。要取得新的原生检查记录，请改用新目录执行 `--run`。
- 提示原生 DRC 或库不符时，先查看 reference/drc.json。保留警告和原理图一致性检查。不要忽略缺库错误。

## 一次完整运行

| 阶段 | 未连接 | DRC 记录 | 原理图差异 | 新走线段 |
|---|---:|---:|---:|---:|
| 干净对照 | 0 | 0 | 0 | 0 |
| 主动移除 32 条数据网的中间线段 | 32 | 64 个悬空端警告 | 0 | 0 |
| 从剩余线头求解 | 0 | 0 | 0 | 171 |
| 按目标平面长度调整并重开 | 0 | 0 | 0 | 201 |

[逐网数值与板图摘要](evidence/ten-hdi.json)记录了 32 条网、五个布线层和全部十层的制版读回。故障生成器移除约 412.955 mm 走线和旧的铺铜缓存。首次求解只接收缺线板图、项目规则与原生 DRC。保留两端焊盘、扇出和全部 1,066 个过孔。第二次求解额外接收故障前每条网络的总平面长度数值，未传入原走线路径。最大绝对偏差从 1.415168 mm 降至 0.011587 mm。0.025 mm 是练习设定的比较门槛。

保存后用独立 KiCad 进程再次执行全板 DRC 和原理图一致性检查。比较除铺铜填充缓存和记录顺序之外的全板数据。读回 Gerber X2 的 3,938 段曝光、8,196 处孔环。逐孔确认 308 个 L1 到 L2 的微盲孔和 758 个贯通十层的通孔。Excellon 钻孔坐标有 0.001 mm 取整精度，允许每轴最多 0.0005 mm 偏差。Gerber 线段坐标、线宽和网络按原值匹配。

## 能力边界

- 此例在已有原理图、布局、扇出和过孔的板上恢复部分数据网。不会自动决定高速叠层、改变盲埋孔工艺或从零设计整块处理器主板。
- 仅在原生报告明确提供唯一的同层线头对时求解。无法取得全组通路时停止输出。本例的 CAM 读回器针对指定版本的导出格式，未检查全部阻焊、丝印、器件孔、装配或生产参数。
- 平面几何长度没有包括过孔与封装内部延迟。DRC 通过也无法证明阻抗、回流路径、串扰、功耗或时序合格。未打样、未上电，结果始终为 HOLD。
