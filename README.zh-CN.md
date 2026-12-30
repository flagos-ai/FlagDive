<h1 align="center">FlagDive</h1>

<p align="center"><strong>开源、可私有部署的实时多模态电脑操作智能体</strong></p>

<p align="center">
  <a href="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml"><img alt="离线检查" src="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT 许可" src="https://img.shields.io/badge/license-MIT-237a57"></a>
  <img alt="Apple 芯片 Mac" src="https://img.shields.io/badge/macOS-Apple%20silicon-24292f">
  <img alt="开发预览" src="https://img.shields.io/badge/status-development-orange">
</p>

<p align="center">
  <a href="README.md">English</a> · 简体中文 · <a href="#快速开始">快速开始</a> · <a href="docs/setup.md">搭建与运行</a> · <a href="docs/architecture.md">架构</a> · <a href="docs/benchmarks.md">测量方法</a>
</p>

FlagDive 直接操作现有的 macOS 软件。当前实验覆盖跨窗口传递信息、编辑文稿和中途改口。Keynote 用于回归测试复杂的多步任务，下一阶段优先完善[通用跨应用操作](docs/roadmap.md)。

[第一阶段](docs/phase-1.md)只运行 MiniCPM-o，验收入口不开放委派。通用能力过关后，再核实私有部署条件，开展[第二阶段双模型实验](docs/local-planning.md)。

**FlagOS 同时支撑模型推理和智能体执行。** 内网的 MiniCPM-o 5.5 结合语音和实时窗口画面决定下一步操作。Mac 上的 FlagDive Harness 校验工具调用、操作原生应用，并根据实际保存的文件检查结果。

> **开发中，尚未发布。** 主分支供源码研究和复测。当前的实时视频实验与麦克风面板是两个独立入口。首个版本 `0.1.0` 计划在实时看屏、语音打断、工具执行和结果核验能在同一个会话中稳定协作后再发布。

## 现在可以做什么

| 入口 | 已验证的能力 | 使用条件 |
| --- | --- | --- |
| [跨应用控制](docs/computer.md) | 观察访达文件夹，可选读取 Safari 本地网页，向文本编辑输入并回读 | 离线检查使用脚本指定的 Pi 调用。内网测试单独评估模型自主调用，视频轨只传中性画面 |
| [真实窗口视频对照](docs/pixels.md) | 用原始录音和实时窗口画面测试键鼠操作，分别评估纯视觉和 AX 辅助 | 无任务文字提示、无第二模型。[首批实测](docs/phase-1.md)可打开文件，尚未完成跨应用摘录 |
| 离线检查 | 校验音视频时钟、工具约束、硬编和解码 | 单元测试可单独运行。硬编测试需要 Apple 芯片 Mac |
| WebRTC 连通测试 | 向网关发送 5 秒中性画面和静音，检查 50 帧确认 | 需要内网网关及兼容的 Realtime 服务，不开麦、不采集桌面 |
| [Keynote 实验](docs/keynote.md) | 实时共享新文稿窗口，模型提交多页内容，本机通过 Keynote 原生接口逐页编辑、保存、导出并核验 | 已在中文 Keynote 16 上验证。使用任务录音，可选同文文字稿。关闭 M4 |
| [实时交互](docs/live.md) | 原生悬浮语音条、增量听写、暂停改口、停止、接管与当前页单文本框修改 | [Pi Core 工具分发](docs/pi.md)。已用录音测试，麦克风需另行实测 |
| 桌面实验 | 回放中文指令，在预览中读表或用计算器运算，写入指定的文本编辑副本 | 需要下文列出的外部组件。M4 关闭，开启本机语音识别和 Vision 核对 |
| 语音面板 | SwiftUI 面板、双向语音、停止播放、确认后委派 | 旧版双工音频服务。面板尚未接入上面的 WebRTC 视频轨 |

## FlagOS 软件栈

[![FlagDive 六层架构，涵盖 macOS 应用、智能体执行框架、MiniCPM-o 5.5 推理服务、框架适配插件、FlagOS 核心库与异构 AI 芯片。](docs/assets/architecture.zh-CN.svg)](docs/assets/architecture.zh-CN.svg)

图中展示了面向桌面智能体的 [FlagOS 架构](https://docs.flagos.io/zh-cn/latest/overview.html)。可按所用框架选择 Torch-FL、vllm-plugin-FL 或 sglang-plugin-FL。底层由 FlagGems 提供算子，FlagTree 负责编译，FlagCX 负责集合通信。

FlagDive Harness 负责会话时序、权限检查、打断与结果核验。Pi Agent Core 只校验和分发模型发出的工具调用。Keynote 与桌面插件分别提供适用于当前任务的原生操作。

Mac 端直接把窗口像素缓冲交给硬件编码器。网关只取最新解码帧，根据音频时间戳转成模型接口接受的 JPEG。当前 WebRTC 会话终止在网关。模型端每秒处理一组输入，视频轨速率与模型收图频率分别测量。

## 快速开始

只运行逻辑测试需要 Node.js 22.19.0 或更新版本，测试不会连接模型、读取屏幕或操作桌面。

```sh
git clone https://github.com/flagos-ai/FlagDive.git
cd FlagDive
npm ci --ignore-scripts
npm test
```

在 Apple 芯片 Mac 上准备 Xcode 26 或更新的 SDK 和 Python 3.12。执行下列命令会在项目内生成辅助程序，并用中性画面做编码测试。无需设备控制权限。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r FlagDive/rtc/requirements.txt
scripts/build-media.sh
.venv/bin/python -B -m unittest discover -s tests -v
```

下一步可按[内网配置](docs/setup.md)连接已有的模型服务，先运行静音测试。要做真实桌面实验，还需要可信的 CPM-o Desktop、本机中文语音资源和测试副本。模型权重、第三方桌面程序和服务端部署包需要单独准备。

## 实测记录

以下各行来自不同的开发试次，使用中文录音和真实应用。唯一的决策模型是 MiniCPM-o 5.5。

| 实验 | 观察结果 | 适用范围 |
| --- | --- | --- |
| [六页 Keynote 导出](docs/pi.md) | Pi 组在语音附逐字稿条件下通过 3/3 | 同组的纯语音试次未写入。样本不足以推断成功率。 |
| [插话改标题](docs/live.md) | 只改标题，正文保持原样，导出与重开核验通过 | 该次改口后重连耗时约 2.87 秒。 |
| [中止六页任务](docs/live.md) | 检测到插话后 24 毫秒停止派发，只保留第一页 | 当时播放器空闲，未测扬声器停播延迟。 |

## 项目结构

| 路径 | 作用 |
| --- | --- |
| [FlagDive/](FlagDive/) | macOS 面板、音频、增量语音识别和本机控制接口 |
| [FlagDive/solo/](FlagDive/solo/) | 窗口采集、H.264 编码、Realtime 时钟与工具执行 |
| [FlagDive/rtc/](FlagDive/rtc/) | Mac 发送端和网关接收端共享的 WebRTC 实现 |
| [FlagDive/plugins/keynote/](FlagDive/plugins/keynote/) | 工具定义、原生文稿操作和独立 PPTX 核验 |
| [FlagDive/pi/](FlagDive/pi/) | Pi Agent Core 工具分发、参数校验和执行回执 |
| [bench/](bench/) | 合成测试素材生成器、语音任务、独立观察器和评分器 |
| [scripts/](scripts/) | 原生组件构建和无桌面连通测试 |
| [tests/](tests/) | 传输、网关和硬件编码测试。任务级测试位于 [bench/voice-tools/](bench/voice-tools/) |
| [docs/](docs/) | 设计、部署、测量口径和发布条件 |

## 当前限制

最新一轮同配置三题中，三次都提前切到目标窗口，两次正确写盘。一次模型口头给出了正确编号，但没有发出保存调用。**能传 10 FPS 与能可靠完成任务是两个独立指标。** [实验记录](docs/benchmarks.md)列出了解码速率、遮罩帧、重复帧及工具失误。

真实实验会切换窗口、输入文字并保存指定测试文件。请使用隔离的测试环境，先阅读[数据与权限说明](SECURITY.md)。不应把实验工具直接用于日常文稿。

## 参与开发

当前优先解决漏调用、改口撤销和麦克风与视频合流。[发布条件](docs/roadmap.md)列出仍需验证的行为。请阅读[贡献指南](CONTRIBUTING.md)。欢迎提交带有复现步骤和脱敏计时数据的 [Issue](https://github.com/flagos-ai/FlagDive/issues) 或 Pull Request。

FlagDive 源码使用 [MIT 许可](LICENSE)。模型、系统语音、第三方程序及其依赖沿用各自的许可。
