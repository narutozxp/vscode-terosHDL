> 本项目基于 [TerosHDL 原仓库](https://github.com/TerosTechnology/vscode-terosHDL) 修改，由 `narutozxp` 维护。

[English](README.md) | **简体中文** | [开发者文档](DEVELOPMENT.md)

# ZHDL

![ZHDL 图标](resources/images/zhdl-icon.png)

面向 ASIC / FPGA 开发的 VS Code 扩展，提供 Verilog、SystemVerilog 和 VHDL 编辑、项目管理及工具集成。

## 8.0.12 版本更新

- Verilog 和 SystemVerilog 整数悬停以表格显示十进制、十六进制、八进制和二进制。
- ZHDL 在 VS Code 格式化菜单中只显示一次，并按插件配置选择格式化工具。
- 将语法检查或风格检查设为 **Disabled** 后，插件会跳过该检查并清除已有诊断。

## 主要功能

- 语法高亮、代码片段与模板生成。
- Verilog / SystemVerilog 关键字和符号补全。
- 跨文件模块补全、实例化模板、命名端口与参数补全、层次端口补全。
- 跳转定义、Hover、Outline、层次结构与依赖查看。
- 语法检查、Verible 风格检查与代码格式化。
- HDL 文档生成、原理图查看与状态机工具。
- 集成 GHDL、Verilator、Icarus Verilog、Yosys、Vivado、Quartus、VUnit、cocotb 等工具。

## 模块与端口补全

索引优先使用包含当前文件的 ZHDL 工程。没有匹配工程时，默认使用当前打开的 Verilog / SystemVerilog 文件；也可以选择 `workspace`，索引当前工作区内支持的 HDL 文件。

在 **Open Global Settings Menu → General** 中设置索引范围和实时解析。配置保存在 `~/.zhdl_config.json`：

```json
{
  "general": {
    "general": {
      "indexing_scope": "openFiles",
      "live_parsing": false
    }
  }
}
```

`indexing_scope` 可设为 `openFiles` 或 `workspace`。工作区扫描包含 `.v`、`.sv`、`.vh` 和 `.svh`，并排除常见依赖及构建目录。在设置页面保存后立即生效；直接编辑 JSON 后需要重新加载 VS Code。

在模块体的空行输入模块名并选择补全项，会插入带命名参数和端口的实例。使用 **Tab** 依次编辑实例名、参数值和端口连接；能够确定时，生成的注释会显示端口方向和位宽。

在已有实例中：

- 在连接列表中输入 `.`，补全尚未连接的端口。
- 在 `#(...)` 中输入 `.`，补全参数。
- 输入 `u_instance.`，补全被实例化模块的端口。
- 在 `.port(...)` 内部，使用当前源码上下文中可见的信号补全。

索引只解析 HDL 语法，不执行预处理或 elaboration，因此完全由宏生成的接口可能不完整。

## 未保存内容的实时解析

在 **Open Global Settings Menu → General** 中启用 **Live parsing (experimental)**，即可根据未保存的 Verilog / SystemVerilog 内容更新补全、Hover 和脏缓冲区 Outline。

文件首次打开时建立 Tree-sitter 语法树，后续编辑复用该语法树，通常只更新受影响的声明或区域。工程中的其他文件提供轻量的模块、参数和端口信息；已打开且未保存的工程文件提供其当前接口。

实时快照支持 module、port、register、net、instance、constant、macro、function、task、class、typedef、enum/struct 成员，以及 interface、package、program、checker、modport、property、sequence 和 covergroup。函数参数及局部变量在补全和 Hover 中会限制在对应父容器范围内。

当前限制：

- 宏和 include 不会展开为编译器级语义。
- 修改头文件后，尚不能使所有预处理依赖文件自动失效。
- package import、继承和其他类型关系不做完整 elaboration。
- 虚拟文档可以本地实时解析，但不具备全部文件工程能力。
- 大型工程的内存占用和端到端界面延时仍需更多真实测试。

关闭实时解析即可恢复基于保存文件的索引流程。

## 数值悬停

将鼠标移到 Verilog 或 SystemVerilog 的整数字面量上，例如 `123` 或 `8'shFF`。悬停框顶部显示位宽和有无符号属性，下方列出各进制的值。

| 进制 | `8'shFF` 的显示值 |
|---|---|
| 十进制（无符号） | `255` |
| 十进制（有符号） | `-1` |
| 十六进制 | `0xFF` |
| 八进制 | `0o377` |
| 二进制 | `0b1111_1111` |

两种十进制读法相同时合为一行。二进制按位宽补齐前导零，每四位一组。换算依据赋值前的字面量位模式。含 `X` 或 `Z` 的值会显示说明，`'1` 等填充值会提示位宽由上下文决定。长数值中的 `…` 表示省略的部分。

## 代码格式化

在 **Open Global Settings Menu → Formatter → General** 里选择工具。Verilog 和 SystemVerilog 支持 iStyle、S3SV 和 Verible，VHDL 支持 Standalone 和 VSG。在 VS Code 的 **Format Document With…** 中选 **ZHDL**，格式化整份文档或选区时都会使用插件配置的工具。

## Lint 更新

在 **Open Global Settings Menu → Linter → General** 中分别配置语法检查和风格检查。将某项设为 **Disabled** 并保存，即可关闭该项并清除它已有的诊断。已启用的检查可以在打开、编辑和保存文件时刷新。

## 离线使用

VSIX 内含 HDL 解析器、Yosys、Pyodide、SQL.js、所需 Python wheel、Webview 资源和内置原生辅助工具，这些组件运行时无需下载。

请安装与扩展宿主环境兼容的 VSIX。使用 Remote SSH、WSL 或容器时，工具路径和原生二进制兼容性以远端环境为准。Vivado、Quartus、GHDL、Verilator 等外部工具仍需预先安装，在线文档和可选下载仍需网络。

内置辅助工具版本：

- Verible LSP：`v0.0-4219-g3275ab72`，支持 Linux x86_64 和 Windows x64。
- Universal Ctags：`6.2.0 (ab95af1)`，支持 Linux x86_64、macOS Intel 和 Windows x86。

## 配置与迁移

| 文件 | 用途 |
|---|---|
| `~/.zhdl_config.json` | 全局设置、工具路径、linter、格式化和索引 |
| `~/.zhdl_prj.json` | 工程列表及工程数据 |

Windows 中 `~` 对应 `%USERPROFILE%`。使用 Remote SSH、WSL 或容器时，这些文件属于运行远端扩展宿主的用户。

ZHDL 不再自动读写 TerosHDL 的 `.teroshdl2_config.json` 和 `.teroshdl2_prj.json`。可以通过 **Load Settings** 导入旧配置；迁移工程列表前，请关闭相关扩展宿主并备份已有 `.zhdl_prj.json`。

默认构建目录为 `~/.zhdl/build`。Output 通道、命令和工程视图使用 `zhdl` 标识；引用 `teroshdl.*` 的自定义快捷键需要更新。

## 文档与反馈

- [开发者文档：架构、实时解析流程、测试、打包与 TODO](DEVELOPMENT.md)
- [实时解析评估与详细基准](docs/live_parsing_review.md)
- [离线包精简与验证](docs/package_cleanup.md)
- [仓库文档](docs/)
- [问题反馈](https://github.com/narutozxp/vscode-terosHDL/issues)
- [TerosHDL 上游文档](https://terostechnology.github.io/terosHDLdoc/)

## 致谢

感谢 [Teros Technology](https://github.com/TerosTechnology) 及 [TerosHDL 原仓库](https://github.com/TerosTechnology/vscode-terosHDL) 的维护者和贡献者。本项目的基础功能和架构来自其开源工作。

## 许可证

沿用原项目的 [GNU GPL v3 许可证](LICENSE)，并保留源文件中的原作者版权声明。
