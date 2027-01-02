# jhh D10Q · 从 DRC 漏掉的错误说起

**HOLD，禁止上电、打样或投产。** D10P 和 D10P-R 历史工程把 U2.H1 参考电压误接到地，同时漏接 U2.J2 地脚。它们只用于复现错误。D10Q 已将 J2 接地，把 H1 从地网释放，尚未生成参考电压。原生规则检查依据当前网表工作，网表本身写错也可能得到零飞线。

## 先看这三个位置

打开试用包中的 `demo/ten-calibration.html` 或工程包的 `index.html`。选择“错误对照”，再选“仅修接地”和“接地和校准”。图中采用封装顶视图，内存实际旋转 180°。点击引脚或右侧清单可定位。

- U2.H1 是 VREFDQ。旧版误接 GND，新版待接 VREF。U2.J2 是 VSS，新版已接 GND。U2.J1、J9、L1、L9、M7 是 NC，必须留空。
- U1.J3 的 DDR_VTP 经 R1（49.9 Ω）接地。U2.L8 的 ZQ 经 R2（240 Ω）接到与 VSSQ 共用的 GND。两者均为 1% 0402 试验模型，未完成物料、额定值及装配复核。
- U1.J4、U2.H1、U2.M8 的参考电压仍待设计。检查器中 DDR_VREF 是目标网络名，用于识别漏接和直接接地等冲突。不能仅靠给这三处填上网名来完成电路。

数据来源为 [TI SPRS717L](https://www.ti.com/lit/ds/symlink/am3358.pdf) 第 15–17 页 ZCZ 顶视图、表 4-2 和第 172 页 DDR3 连接图，以及 Micron 4Gb DDR3L [Rev Q 第 17 页](https://www.ariat-tech.es/datasheet/2c/MT41K256M16TW-107-P-TR.pdf#page=17) 和 [Rev R 第 18 页](https://s3.amazonaws.com/snapeda/datasheet/MT41K256M16TW-107%3AP_Micron_Technology.pdf#page=18) 的图 7 与表 4。核对的是原图中的 x16、96 球封装。网页文字转录曾把 H1、J1、J2 错行，两个版本的原图一致。

## 同一检查口径下的三份结果

| 项目 | 旧版 D10P-R | 仅修接地 | D10Q |
| --- | ---: | ---: | ---: |
| 420 个球位中符合指定网名 | 181 | 182 | 184 |
| 已定义目标的错接 / 缺连接 | 1 / 5 | 0 / 5 | 0 / 3 |
| 未分配合计 | 238 | 238 | 236 |
| 试验规则报错 / 飞线 | 0 / 0 | 0 / 0 | 0 / 0 |
| 默认规则间距 / 过孔规格 | 444 / 254 | 443 / 254 | 456 / 260 |
| 默认规则合计 | 698 | 697 | 716 |
| 49 条主走线的参考铜待查中段 | 43 | 43 | 47 |
| 待查中段总长 mm | 91.383719 | 91.384711 | 94.359972 |
| 待查端部总长 mm | 152.769232 | 154.373452 | 155.025069 |

仅修接地组从原版移除 H1 到地的连接，挪动 RASn 给 J2 让出通孔。两条共线折点已合并，避免编辑器重新打开时改变线段编号。D10Q 另调整 DQM1 的转角和补长区，给 VTP 支路让位。全部 49 条原信号的原生读回长度相对历史记录变化均小于 0.00001 mil。49 条的统计不包含两条新增校准线。四个平面重新铺铜后核对 900 段线、260 个通孔、496 个焊盘和十层光绘。对比仅修接地组，新增校准支路同时增加 13 个默认间距报错、6 个过孔规格报错和 4 个中段，仍需优化。

236 个未分配球位包括 3 个参考电压、5 个内存 NC、2 个专项核对（保留脚和本密度不用的 A15），另有 226 个待系统定义。按引脚名初分为 78 个电源、参考及相关引脚，11 个时钟、复位和系统控制相关引脚，137 个其他接口或复用引脚。分类只帮助安排复核顺序，不能据此决定允许悬空或把电源域合并。

## 复现

在 RouteMind 目录使用 Node.js 24。离线执行以下命令，无需 npm 安装。新输出路径须不存在。

```powershell
node examples/ten-calibration.mjs --check
node examples/ten-calibration.mjs --html balls.html
node --test tests/ddr-calibration.test.mjs
```

预期网名符合 184，待定 226，专项核对 2，缺连接 3，内存 NC 5。七项测试包括历史错误、错接、重复球位、校准电阻断线、界面切换和读回长度。

```powershell
node examples/ten-calibration.mjs --audit "D:\boards\D10Q\jhh-D10Q.eprj3" "D:\reports\balls-01"
```

将路径替换为本机工程和新输出目录。只读取 D10 系列指定封装和网名的 PCB 记录，导出 balls.csv 和 balls.json。此命令不调用 EDA 或重新执行 DRC，也不检查线段连通、短接、阻值、器件库或混用其他型号的情况。审查旧版时应出现 U2.H1 冲突和 U2.J2 缺连接。若工程有改动，以重新采集的结果为准。

需要原生复核时，安装嘉立创专业版并确认 CLI 可用，本轮实测 4.1.140.8cc86230。各组使用独立离线副本，需要数分钟。

```powershell
lceda-pro doctor
node examples/ten-calibration.mjs --ground D:/reports/ground-new
node examples/ten-calibration.mjs --run D:/reports/cal-new
node examples/ten-calibration.mjs --kit D:/reports/cal-new D:/reports/kit-new
```

打开工程包中 D10Q/jhh-D10Q.eprj3，保留相邻 pcb 子目录。本机对照包另含 ground 目录的仅修接地组。电源树、复位、启动、时钟、电气仿真、高速信号完整性及实物功能均未完成。
