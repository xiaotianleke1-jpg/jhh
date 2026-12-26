# jhh · 物理焊盘与封装引用复核

在 [嘉立创公开 X86-PC 主板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3) 的[直线复核副本](ARCS.md)上，用两个独立离线工程分别重开输入和候选。检查结果和两份板图的 SHA-256 见[测试摘要](evidence/bindings-x86.json)。

## 哪些内容发生了改变

- **修正离线算法。** 库中焊盘的坐标先减去封装画布原点，再按器件角度旋转，最后加器件在板上的位置。此前遗漏了第一步，影响 PCIEX1_1 的 38 个焊盘和 PL10 至 PL16、PL18 的 16 个焊盘。两组差分对的断开提示随之消失。没有移动板上的器件或焊盘。
- **修改副本的隐藏属性。** R297、AFB1、AFB8 的默认封装与编辑器实际使用的封装一致，补入三条显式引用。C333 和 EC17 各删除一条未采用的隐藏封装引用及一条重复隐藏位号。其余所有行原样保留。对锁定、分组、声明冲突、缺失模板或隐藏属性另有引用的情况停止处理。
- **保留工程疑点。** 编辑器重开后物理焊盘、PCB 网表、规则、DRC 明细均未变化。单独验证 PCB 格式有一项 META.board 跨文档引用无法验证的提示。未导入原理图、重铺铜或验证实物。

| 检查 | 输入 | 候选 |
|---|---:|---:|
| 器件 / 物理焊盘 | 1066 / 6521 | 1066 / 6521 |
| 可直接建模 / 仅做避让的焊盘 | 6382 / 133 | 6388 / 133 |
| 未解析封装 / 未匹配焊盘映射 / 重复封装或位号属性 | 3 / 6 / 4 | 0 / 0 / 0 |
| 离线复核记录 | 297 | 284 |
| 飞线 / 封装内间距违规 | 0 / 50 | 0 / 50 |
| 格式错误 / 警告 / 提示 | 0 / 0 / 1 | 0 / 0 / 1 |

程序将物理 ID、父器件、位号、焊盘号、网络、角度和位置与宿主交叉核对。原生 API 的中心坐标有取整，本次各轴最大绝对差为 0.05 mil。284 条记录中有 276 条仅按包络避让，8 条为只读圆弧。133 个特殊焊盘包含在避让项中。另有四个内层实心圆加入避让。包络不能证明导通。

## 人工复核顺序

1. 在生成的 HTML 中选“修正封装原点”，搜索 PCIEX1_1。对比嘉立创读数、离线计算和旧算法结果。图上只显示中心，未按实物外形绘制。
2. 选“疑似断线端点”，查看 DP80 对应的 USB1.2 和 USB1.3、DP84 对应的 USB1.11 和 USB1.12、DP162 对应的 U5.16。五处均有同网络且层兼容的焊盘与端点重合，四处为槽孔、一处为多边形。请在原生编辑器中逐点确认。仍保留 3 组自由端点、29 组端点复核、2 组圆弧复核提示，分组可能重叠。
3. 选“孔信息待核对”。81 个多边形焊盘的文件没有声明孔，接口返回圆孔。F_USB1 与 F_USB3 的 1 脚各有一处圆孔宽高字段不一致。此阶段未改孔，后续核对见[制版文件验证](CAM.md)。50 项原生间距违规需另用[封装复核](LEGACY.md)查看，不能批量豁免。

## 复现

使用 PowerShell 7、Node.js 22+ 和嘉立创 EDA 专业版 CLI。按 [ARCS](ARCS.md) 准备输入文件。以下假定当前目录是实验目录，`$dir` 指向本技能 scripts 的绝对路径，`$sid` 是已核对的离线项目会话，已激活对应 PCB 页。不要在采集期间切换图页或编辑文件。

```powershell
$app = "$dir/routemind.mjs"
function Export-BoardProof($sid,$prefix,$file) {
    $hash = (Get-FileHash -LiteralPath $file).Hash
    foreach ($item in @(@('legacy-net','net'),@('native-pads','pads'),@('native-check','drc'))) {
        lceda-pro invoke --session $sid --code-file "$dir/$($item[0]).js.txt" --timeout 420000 |
            Set-Content -Encoding utf8NoBOM "$prefix-$($item[1]).json"
        if ($LASTEXITCODE -ne 0) { throw '采集未完成' }
    }
    lceda-pro format validate --file $file --max-problems 12000 |
        Set-Content -Encoding utf8NoBOM "$prefix-fmt.json"
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $file).Hash -ne $hash) { throw '复核未完成' }
}
$source = 'reconciled.candidate.epcb2'
$hash = (Get-FileHash $source).Hash.ToLowerInvariant()
Export-BoardProof $sid pinlab $source
node $app pad-audit $source pinlab-net.json pinlab-pads.json
node $app bind-footprints $source $hash pinlab-net.json pinlab-pads.json bound.candidate.epcb2
```

将候选复制进另一个独立项目，在新会话中激活对应 PCB，确认两次磁盘 PCB 与各自输入指纹一致。把新会话 ID 赋给 `$second`。两次必须使用不同项目 ID，且 PCB 文档 UUID 一致。

```powershell
Export-BoardProof $second pinfix bound.candidate.epcb2
node $app recheck-bindings $source $hash pinlab bound.candidate.epcb2 pinfix review.html
```

三个命令完成时均以 2 退出，表示 HOLD，不能投产。生成的 HTML 含焊盘和网络数据，留在本机。候选和 HTML 使用新文件名，禁止覆盖。回放可在仓库根目录执行 `node RouteMind/tests/bindings-x86.mjs "实验目录"`，需要上述两套报告、两份板图及 pinlab、pinfix 子目录下的 pcb/PCB.epcb2。完整采集数据不随包提供。独立测试运行 `node --test RouteMind/tests/*.test.mjs`。
