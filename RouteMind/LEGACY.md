# jhh · 旧版 PCB 迁移、差分修复与封装复核

在 [EasyEDA Viewer 的 X86-PC 公开主板](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3) 上，使用独立工程副本依次做格式迁移和差分线修复。每一步重新打开对应的 PCB，导出嘉立创原生网表、设计规则、DRC 明细和飞线。三个阶段的文件哈希、约束和结果见 [验证摘要](evidence/legacy-x86.json)。

| 检查项 | 原板 | 格式迁移后 | 再修复 DP163、DP165 后 |
| --- | ---: | ---: | ---: |
| 格式错误 | 6253 | 0 | 0 |
| 格式警告 | 119 | 0 | 0 |
| 跨文档引用提示 | 1 | 1 | 1 |
| 差分对长度违规 | 2 | 2 | 0 |
| 封装内间距违规 | 50 | 50 | 50 |
| 飞线 | 0 | 0 | 0 |

**当前结论为 HOLD。** 本次只加载工程清单与 PCB。未接入原理图，未执行重铺、阻抗及信号完整性验证。独立板图无法验证 META.board 指向的工程文档。最终仍有 297 条记录未被离线解析器覆盖，另有 16427 条空载荷记录。测试不能证明板子可制造。

## 修改内容和边界

- 对照 1066 个器件、6496 个逻辑引脚和 6521 条有效实体焊盘映射。只处理有新版记录、且新版与宿主读取一致的重复旧映射。1792 条有效器件上的旧记录中，427 条网络名称与新版不同。另一个新旧冲突属于已失效的元件。旧记录带独有延时或其他未知字段时拒绝自动丢弃。
- 格式报告明确指出且板内确实没有父对象的 4832 条焊盘映射、52 条属性和 119 条覆铜缓存只从副本中移除。保留有效覆铜、走线和过孔。补齐 1066 项封装图元锁定默认值、167 项画布亮度、34 组未启用封装拼板的行列和间距。原件是回退依据。
- 三个器件缺少独立的封装属性，依据原生网表查找封装并核对局部焊盘。两处有多个封装属性值，要求最后一个值与原生网表相符。这五处均保留原属性并在结果中列出。
- 第二阶段仅移动六段直线的端点。DP163、DP165 的直线总长差分别从 1.980957、0.194848 mil 降到计算精度内的 0。两组最近铜边间距分别保持 5 和 4.5 mil。未调整检查规则。
- 三份宿主网表仅工程副本 ID 不同。去除动态编号后，差分对之外的 DRC 记录按完整内容和出现次数逐项一致。检查依赖本机导出的真实快照，无法用 UUID 或文件大小单独证明快照新鲜度。

## 人工复核

运行 `footprints` 可在离线网页按位号、封装和网络筛选。页面使用封装局部坐标，显示顶层矩形焊盘、受支持的多边形焊盘和圆形槽。圆弧仅为显示而采样。对象匹配依靠元件 ID 与局部图元 ID，冲突或不支持的情况进入未定位列表。原生定位标记可能被多项违规共用，不能当作精确接触点。

- 14 个疑似跳线封装共 42 项。两端间距 3 mil，中间无编号焊盘与两端各重叠 1 mil，两端属于不同网络。需核实跳线的默认开合、原理图及装配要求。
- MH5 和 MH7 各有 4 个接地焊盘，原始轮廓顶点与圆形槽边重合。需核实孔壁工艺和接地要求。
- 可为每个器件写笔记并导出带板图指纹的 JSON。关闭前请导出，本页不写回工程，不创建豁免。

## 复现

使用 Node.js 22+。从仓库根目录运行。原始板图、宿主网表和临时工程均保存在仓库外。在每个独立项目副本中先核对磁盘板图 SHA-256 和唯一 PCB，使用 [原生检查流程](NATIVE.md) 激活、等待就绪。下列采集命令使用 PowerShell 7，变量指向当前副本的文件和会话。保留完整 JSON，空字符串也可能是合法引脚键。

```powershell
$dir = 'RouteMind/skills/routemind/scripts'
$app = "$dir/routemind.mjs"
lceda-pro format validate --file $file --max-problems 12000 | Set-Content -Encoding utf8NoBOM "$prefix-fmt.json"
lceda-pro invoke --session $sid --code-file "$dir/legacy-net.js.txt" --timeout 240000 | Set-Content -Encoding utf8NoBOM "$prefix-net.json"
lceda-pro invoke --session $sid --code-file "$dir/native-check.js.txt" --timeout 420000 | Set-Content -Encoding utf8NoBOM "$prefix-drc.json"
```

从试验目录运行以下命令，把 `$app` 设置为脚本绝对路径。每生成一个候选，都先放入新的隔离副本，重新采集三份报告后继续。检查项用退出码 2 表示 HOLD，退出码 1 表示执行失败。输出文件必须不存在。

```powershell
$hash = (Get-FileHash X86-PC.epcb2).Hash.ToLowerInvariant()
node $app migrate-legacy X86-PC.epcb2 fpbase-fmt.json fpbase-net.json $hash migrate.candidate.epcb2
node $app recheck-legacy X86-PC.epcb2 fpbase-fmt.json fpbase-net.json fpbase-drc.json $hash migrate.candidate.epcb2 fpfix-fmt.json fpfix-net.json fpfix-drc.json
# 仅限本样本。将验证摘要中的 request 对象单独另存为 request.json
node $app tune-pairs migrate.candidate.epcb2 fpfix-drc.json request.json combined.candidate.epcb2
node $app recheck-tuned migrate.candidate.epcb2 fpfix-fmt.json fpfix-net.json fpfix-drc.json request.json combined.candidate.epcb2 combo-fmt.json combo-net.json combo-drc.json
node $app footprints combined.candidate.epcb2 combo-net.json combo-drc.json review.html
```

回到仓库根目录，执行 `node RouteMind/tests/legacy-x86.mjs "试验目录"`。脚本要求 fpbase、fpfix、combo 三个子目录的 pcb/PCB.epcb2 与各阶段文件逐字节一致，还会篡改内存中的一条间距规则作为反例，验证复核器拒绝同数不同内容的 DRC 报告。离线合成测试可直接运行 `node --test RouteMind/tests/legacy.test.mjs`。
