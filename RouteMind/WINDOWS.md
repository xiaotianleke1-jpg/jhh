# jhh Windows 试用包

解压整个 ZIP 后，先打开 `index.html`。点击“查看五个验收案例”，切换调整前后、分层查看路径，最后检查通道封死时程序是否停止。另有局部修复、四层、六层、补长及差分线的独立示例。示例由合成数据生成。另可打开 `demo/memory.html`，切换九份六层板的公开摘要，逐网比较平面长度和避让前后的变化。数据来自[脱敏统计](evidence)，原始工程和本机报告不随包分发。

## 使用自己的板子

1. 准备 Windows x64、Node.js 22 或更新版本、嘉立创 EDA 专业版桌面端和可用的 `lceda-pro` 命令。启动器先查找已安装的 Node.js，未找到合适版本时查询本机注册的 Codex 运行库。找不到时会明确提示。启动器不安装程序，也不修改系统环境变量。
2. 双击 `jhh.cmd`，选择保存好的目录工程 `.eprj3`，首次询问选“否”只检查。复核报告后按需要选择试修、指定约束或自动布线。请保留原始工程。有关输入格式、复核副本和未解决问题，见[整板指南](DESKTOP.md)。
3. 正在画板时可在嘉立创中选中 1 至 32 个铜层直线段或普通过孔，双击 `jhh-selection.cmd`。报告仅对应当次选区，刷新请再运行一次。操作示例见[选区检查](SELECTION.md)。`jhh-runtime.cmd` 是启动器查找 Node.js 用的辅助文件。
4. 本包的 `.jhh-output.local` 内容为 `./runs`，报告写到解压目录下的 `runs` 文件夹。可以把整个文件夹移到其他盘，请连同该设置文件和 `runs` 一起移动。也可以将设置文件改成一行已存在的绝对目录。命令行 `--out` 单独指定新目录时优先。未安装本地设置文件的源码版本会使用系统临时目录。
5. 使用 AI 宿主时，保留目录结构，让它阅读 [SKILL.md](skills/routemind/SKILL.md)。例如“只检查我在嘉立创选中的走线和过孔，列出直接相关的报错和建议，先不改板”。

设计规则检查清零不能确认电路功能、阻抗、时序或可制造性。所有样板仍须人工复核。使用前请查看[已验证范围](README.md)。

## 从已提交的源码生成试用包

先按[多层求解器构建步骤](MULTILAYER.md)构建固定版本。打包器只接受与已验证的 Windows x64 版本具有同一 SHA-256 的程序。自行构建的其他版本可按多层求解器文档使用 `--solver` 指定，不能直接作为内置二进制分发。

在 Git 仓库根目录执行。下面的 `packages` 和 `builds` 需事先存在，打包器不覆盖同名包。

```powershell
node --test RouteMind/tests/*.test.mjs
node RouteMind/solver/compare.mjs 'D:/Build/solver'
node RouteMind/windows.mjs 'D:/Build/solver/jhhsolver.exe' 'D:/Build/packages' 'D:/Build/builds'
```

打包器读取当前提交的 RouteMind 目录，校验每项 Git 对象，排除未提交内容并拒绝意外文件类型。保留上游许可证，将启动器转换为 Windows 行尾，加入固定求解器和演示。输出包含 ZIP、同名 SHA-256 文件和解压验证过的文件夹。`manifest.json` 记录版本和逐文件摘要，用于发现意外变化。校验值无法替代对来源的核实。测试用的构建目录保留在指定的最后一个路径下。
