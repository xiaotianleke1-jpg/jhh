# jhh 多层走线与人工避让

在已经有器件和规则的嘉立创 EDA 专业版目录工程里，修复普通两端信号的断路。程序在独立离线副本中检查断点、重布、重铺、保存、重开和复检。先看输出目录里的 `index.html`，再打开对应的 `case-1/reopened/Review.eprj3` 复核。出现错误时该轮停止，未生成 `verified.json` 的中间文件不能作为验证结果。

## 直接试用

Windows 试用包带有 `solver/jhhsolver.exe` 和两个可离线打开的演示页。源码仓库需要先按下文构建。Node.js 测试版本为 24，真实工程还需可用的 `lceda-pro` 命令及完整原理图。下列命令在 RouteMind 目录执行，输出文件夹必须是新路径。

```powershell
$solver = '.\solver\jhhsolver.exe'
node .\solver\demo.mjs $solver .\demo-new
node .\solver\native.mjs $solver 'D:\项目\板图目录' 'D:\复核\第一轮' .\solver\example.json
```

1. 在页面选择网络和铜层，查看周围固定铜、焊盘和新路径。灰色障碍是近似范围，页面未绘出动态铺铜。
2. 选择避让层，在图上拖出矩形。可撤销，最多八个框。导出 `jhh-constraints.json` 后，传入下次试算。导出的条件绑定了原板摘要，修改原板后需重新生成。
3. 想并排比较多种约束，可在同一条命令后附上 1 到 4 份参数文件。每份从相同输入独立求解。各轮会写入单独的副本与复核报告。输出含私有工程数据，应放在仓库外。

```powershell
node .\solver\native.mjs $solver 'D:\项目\板图目录' 'D:\复核\第二轮' .\solver\example.json 'D:\复核\jhh-constraints.json'
```

参数使用 mil。`width` 是候选线宽，必须在该板默认规则和可用通孔尺寸的候选范围内。`step` 是网格步长，可选 2、3、4、5、6、8 或 10。`detour` 是在端点外允许搜索的距离，取 0 到 200 的整数。`maxVias` 是每个网络的通孔上限，取 0 到 4。`layers` 指定允许走线的层和偏好顺序，必须包含顶层 1，底层为 2，内层从 15 开始。示例中的 16 仅适用于开放该层的工程。`zones` 的每行是 [层号, 左, 下, 右, 上]，层号 0 代表所有层。矩形边长至少 3 mil，须位于全部端点包围框外扩 145 mil 的范围内。保留至少 12 mil 间距。更改约束会重新计算，画框不会直接更改工程。

## 从 GitHub 源码构建

使用 [EasyEDA Agent 的固定提交](https://github.com/zhoushoujianwork/easyeda-agent/tree/add9e801a3351d8d56f85c3bb6a3749bca8f22c3) 和 [上游设计说明](https://github.com/zhoushoujianwork/easyeda-agent/blob/add9e801a3351d8d56f85c3bb6a3749bca8f22c3/docs/pcb-solver-community-design.md)。仅使用 MIT 授权的四个 Go 算法包，保留[版权声明](solver/UPSTREAM-LICENSE)。构建器核验源码、许可证及测试数据摘要，在新目录生成两个隔离的源码树。构建和测试禁用 Go 依赖下载，不改原仓库。上游 go.mod 要求 Go 1.26.3 或更高，本次使用 Go 1.27.5。

```powershell
git clone https://github.com/zhoushoujianwork/easyeda-agent.git ..\easyeda-agent
git -C ..\easyeda-agent checkout --detach add9e801a3351d8d56f85c3bb6a3749bca8f22c3
node .\solver\build.mjs ..\easyeda-agent ..\solver-build
node .\solver\compare.mjs ..\solver-build
$solver = '..\solver-build\jhhsolver.exe'
node .\solver\run.mjs $solver 6 ..\six-report.json
```

命令行也接受包含 board 和 request 的 JSON，结构见 [sample.mjs](solver/sample.mjs)。输入最多 16 MiB。求解器进程只读取标准输入，不调用编辑器。每份候选均在新进程中使用相同输入重建并复检。两个进程共用几何规则，原生复检是另一道检查。incomplete 只表示给定网格、预算或路径组合内未求得答案。

## 具体改进

上游的底层寻路器已有换层能力。此次在布局和多网布线的联合入口接入它，保留原双层入口及其测试。新增四层、六层物理叠层校验，逐网选择路径，按需排除已使用的层尝试备选，所有备选共用搜索预算。通孔从顶到底穿过全部铜层，必须避开焊盘、孔、其他网络和禁孔区。重放时逐段核对网名、线宽、端点、所属层和换层孔。

独立求解器允许显式的参考平面。输入含平面时需为每个需求提供相邻的 referenceLayer 和实测铜区，走线投影不得越过区域边缘或空洞。该检查不模拟阻抗、回流或动态负片开窗。真实工程适配器目前只接受四层或六层信号叠层，排除内层 GND 铺铜所在层的信号布线，按需重铺后核对多孔铜区连接。适配器只为两个顶层贴片端点且整网未布线的普通网络生成候选，最多六网，原有器件固定。差分、等长、带专用规则的网络和盲埋孔不属于此流程。候选通过全板几何检查才进入独立副本。

## 验证记录

[汇总数据](evidence/solver-multilayer.json) 只保留测试方法和统计。仓库不含原工程、现场截取数据或编译好的程序。

| 测试 | 结果 |
| --- | --- |
| 原双层用例和上游 EasyDuck 测试 | 两个版本的结果一致 |
| 四层障碍样例 | 两条网络均走 1 → 16 → 1，共四个通孔 |
| 六层障碍样例 | 两条网络均走 1 → 15 → 18 → 1，共六个通孔 |
| 四层器件组反馈样例 | 移动一组器件 60 mil 后布通两网 |
| 负例 | 拒绝 22 份篡改候选，覆盖少孔、多孔、错层、错误线宽、网名、孔径和端点。另测未使用层障碍、缺失平面、平面开槽和预算耗尽 |

嘉立创专业版 4.1.140.8cc86230 离线试验使用 233 个器件、711 个引脚的四层 FOC840 副本。人为移除 ENCB_3V 的四段线和两个通孔，出现两个连接错误和一条飞线。对相同断线副本分别试算。

| 约束 | 路径 | 孔数 | 新线总长 | 重开 DRC 错误 / 飞线 |
| --- | --- | ---: | ---: | ---: |
| 8 mil 线宽，4 mil 网格 | 顶层七段 | 0 | 262.4306 mil | 0 / 0 |
| 8 mil 线宽，5 mil 网格，顶层避让框 | 顶层和底层共六段 | 2 | 255.8031 mil | 0 / 0 |

两组参数同时改变了步长和避让条件，不能只用避让框解释长度差异。第二版距避让框最近 31.1444 mil，重铺前存在四个与旧铺铜相关的间距错误，重铺后清零。两版均保留 49 组同区过孔连接，741 条飞针记录通过核对。原板另有一段仅在源文件可见的 SWCLK 短线，仍需人工确认。两版均保持 HOLD。这里只修复了一个受控断线，六层仅验证了合成数据，尚未验证整板自动生成、信号完整性、载流、打样或上电。
