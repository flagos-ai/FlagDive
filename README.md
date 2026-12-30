# FlagDive

**让 Mac 上的语音助手边听、边看窗口、边执行。** FlagDive 是一个基于 MiniCPM-o 5.5 的 macOS 桌面智能体实验项目。它用真实应用、固定语音指令和独立的文件观察器，检验模型说出的结果有没有真正写进文稿。

[English overview](docs/english.md) · [架构](docs/architecture.md) · [搭建与运行](docs/setup.md) · [测量方法](docs/benchmarks.md) · [贡献指南](CONTRIBUTING.md) · [MIT](LICENSE)

> **开发中，尚未发布。** 主分支供源码研究和复测。当前的实时视频实验与麦克风面板是两个独立入口。首个版本 `0.1.0` 计划在实时看屏、语音打断、工具执行和结果核验能在同一个会话中稳定协作后再发布。

## 现在可以做什么

| 入口 | 已验证的能力 | 使用条件 |
| --- | --- | --- |
| 离线检查 | 校验音视频时钟、工具约束、硬编和解码 | 单元测试可单独运行。硬编测试需要 Apple 芯片 Mac |
| WebRTC 连通测试 | 向网关发送 5 秒中性画面和静音，检查 50 帧确认 | 需要内网网关及兼容的 Realtime 服务，不开麦、不采集桌面 |
| [Keynote 实验](docs/keynote.md) | 实时共享新文稿窗口，模型提交多页内容，本机通过 Keynote 原生接口逐页编辑、保存、导出并核验 | 已在中文 Keynote 16 上验证。使用任务录音，可选同文文字稿。关闭 M4 |
| [实时交互](docs/live.md) | 原生悬浮语音条、增量听写、暂停改口、停止、接管与当前页单文本框修改 | [Pi Core 工具分发](docs/pi.md)。已用录音测试，麦克风需另行实测 |
| 桌面实验 | 回放中文指令，在预览中读表或用计算器运算，写入指定的文本编辑副本 | 需要下文列出的外部组件。M4 关闭，开启本机语音识别和 Vision 核对 |
| 语音面板 | SwiftUI 面板、双向语音、停止播放、确认后委派 | 旧版双工音频服务。面板尚未接入上面的 WebRTC 视频轨 |

### 视频怎样进入模型

```mermaid
flowchart LR
  A[受控的 Mac 窗口] --> B[ScreenCaptureKit · SCStream]
  B --> C[VideoToolbox · H.264]
  C -->|WebRTC 视频轨| D[内网网关]
  E[原速语音与工具回执] <-->|WebRTC 数据通道| D
  D <-->|Realtime WebSocket| F[MiniCPM-o 5.5]
  F -.工具调用经网关返回.-> G[Pi 校验工具调用 · Mac 原生执行与核验]
  G --> A
```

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

当前优先解决漏调用、改口撤销和麦克风与视频合流。[发布条件](docs/roadmap.md)列出仍需验证的行为。欢迎提交带有复现步骤和脱敏计时数据的 Issue 或 Pull Request。

FlagDive 源码使用 [MIT 许可](LICENSE)。模型、系统语音、第三方程序及其依赖沿用各自的许可。
