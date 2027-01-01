<h1 align="center"><img src="docs/assets/flagdive.svg" alt="FlagDive" width="100%"></h1>

<p align="center"><strong>边看、边听、边操作。你随时可以改口。</strong><br>
开源实时多模态框架，面向电脑操作与机器人仿真</p>

<p align="center">
  <a href="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml"><img alt="离线检查" src="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT 许可" src="https://img.shields.io/badge/license-MIT-237a57"></a>
  <img alt="Apple 芯片 Mac" src="https://img.shields.io/badge/macOS-Apple%20silicon-24292f">
  <img alt="开发预览" src="https://img.shields.io/badge/status-preview-6941c6">
</p>

<p align="center">
  <a href="README.md">English</a> · 中文 · <a href="#快速开始">快速开始</a> · <a href="#实测记录">实测</a> · <a href="#机器人仿真">RUA</a> · <a href="#flagos-软件栈">架构</a> · <a href="#参与开发">贡献</a>
</p>

**FlagDive** 将语音和窗口视频传给内网的 MiniCPM-o 5.5。模型决定下一步，Mac 端检查权限、执行操作并核验结果。

> “等一下，第一页标题改成『出发前的准备』，正文不变，继续做完。”

**6 页文稿、2 次改口、12 个可编辑文本框。** 在一次[使用中文录音的 Keynote 实验](docs/live.md)中，FlagDive 按新指令改好标题，接着完成整份文稿，最后重开原稿并核验导出的 PowerPoint 文件。

- **电脑操作（CUA）** 已可从源码运行。[跨应用读写](docs/computer.md) · [实时窗口视频](docs/pixels.md) · [阶段一验收](docs/phase-1.md)
- **机器人操作（RUA）** 正在研究仿真抓放和语音改派。[RUA-1 里程碑](https://github.com/flagos-ai/FlagDive/milestone/6) · [研究任务](https://github.com/flagos-ai/FlagDive/issues/21)

## 快速开始

**1. 在 Linux 或 macOS 上运行离线测试**，需要 Node.js 22.19.0 或更新版本。无需模型、麦克风或桌面访问权限。

```sh
git clone https://github.com/flagos-ai/FlagDive.git
cd FlagDive
npm ci --ignore-scripts
npm test
```

<details>
<summary><strong>2. 在 Mac 上试用访达 → 文本编辑，无需模型</strong></summary>

在 **Apple 芯片 Mac** 上准备 Xcode 26 或更新版本和 Python 3.12，构建辅助程序并运行媒体测试。

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r FlagDive/rtc/requirements.txt
scripts/build-media.sh
.venv/bin/python -B -m unittest discover -s tests -v
```

下一步会实际操作桌面。请使用测试账户，为运行脚本的程序开启辅助功能权限，并将访达设为列表视图。脚本会打开访达和文本编辑，切换窗口，把随机生成的文件名写进新文稿。结束后窗口会保持打开。

```sh
mkdir -p experiments
node scripts/smoke-computer.cjs --out "$PWD/experiments/finder-$(date +%s)"
```

输出应包含 `"verified":true` 和 `"model":null`。这次由脚本选择动作，通过 macOS 辅助功能（AX）回读编辑器里的文字。想加入 Safari 或让模型自主选择动作，请看[跨应用操作指南](docs/computer.md)。

</details>

<details>
<summary><strong>3. 接入模型，试做一份 Keynote</strong></summary>

当前预览版需要单独部署模型服务。建议使用录音复测，真人麦克风交互仍在实验中。

按[内网搭建指南](docs/setup.md)连接 Linux 网关和兼容的 MiniCPM-o Realtime 服务。先运行 `node scripts/smoke-rtc.cjs`，用静音和中性画面测试链路。预期 5 秒内收到 50 帧确认。

阅读[数据与权限](#数据与权限)，首次打开 Keynote 并按[实验说明](docs/keynote.md)授权。将 1 至 45 秒的中文指令存为 `$HOME/task.wav`（16 kHz、单声道、16 位 PCM），逐字稿存为 `$HOME/task.txt`。只用语音时，去掉 `--brief` 及其路径。

```sh
node scripts/keynote.cjs --wav "$HOME/task.wav" --brief "$HOME/task.txt" \
  --out "$PWD/experiments/keynote-$(date +%s)" \
  --fullscreen --status --reopen --now
```

检查输出目录中的 `Deck.key` 和 `Deck.pptx`。在 `result.json` 中确认 `ok`、`reopened` 和 `file_verified` 均为 `true`。想在编辑过程中改口，可以继续做[双录音实验](docs/live.md)。

</details>

## 实测记录

以下小样本实验均使用中文录音。[阶段一](docs/phase-1.md)只用 MiniCPM-o 5.5 做决策，关闭 MiniMax M4。

| 实验 | 观察结果 | 适用范围 |
| --- | --- | --- |
| [访达 + Safari → 文本编辑](docs/phase-1.md) | 5 次首试全部通过，磁盘上的文字与预期一致。 | 模型通过 macOS 辅助功能（AX）获取内容，有逐字稿辅助，视频轨为中性画面。 |
| [真实窗口视频](docs/continuous-comparison.md) | 20 次中有 3 次文件核验通过，均为摘录任务，其中 1 次重放过录音。 | 无逐字稿。三应用任务在纯视觉和 AX 辅助两组合计 10 次中均未通过。 |
| [导出六页 Keynote](docs/pi.md) | 附逐字稿的 3 次均通过核验。纯语音试了 1 次，未写入。 | 共享真实窗口视频，由 Pi 分发工具调用。 |
| [同一份文稿中途改口两次](docs/live.md) | 两次均在 22 毫秒内阻断旧指令派发。改口说完到读回新标题分别用时 4.006 秒和 4.194 秒。 | 修复窗口绑定后重试 1 次通过。未测扬声器停播时间。 |

[Linux 桌面实验](scripts/x11/README.md) · [Skydive-Arena](benchmarks/arena-run.md) · [OSWorld-Verified](benchmarks/verified.md) · [评测协议](benchmarks/README.md)

## 机器人仿真

“麻烦把这一件送到 C 箱。”“再改一下，放到 B 箱。”在[三种场景的 12 次仿真实验](docs/rua.md#repeated-spoken-corrections)中，MiniCPM-o 5.5 处理了一次或连续两次普通话合成语音改派。仿真器核验了最终落箱结果，红件每次都进了最后指定的箱子，蓝件仍按原计划进 A 箱。

- 定义[机器人动作接口](https://github.com/flagos-ai/FlagDive/issues/22)，实现[仿真插件](https://github.com/flagos-ai/FlagDive/issues/23)。
- **[改派这一件，还是下一件？](docs/rua.md#this-parcel-or-the-next-one)** 更新后，12 个任务中有 11 个进入语音阶段，全部正确完成改派。另一个任务在语音开始前停止。[三单队列实验](docs/rua.md#redirecting-a-numbered-order)进一步检查改派第三单时第二单能否保持原计划。
- 分别测试[视觉定位与抓放](https://github.com/flagos-ai/FlagDive/issues/24)和[语音打断与改派](https://github.com/flagos-ai/FlagDive/issues/25)，独立检查物品最终落在哪个箱子里。
- 对比[键鼠和原生机器人工具](docs/rua.md#matched-inputs)。在同一组 12 个目标上，固定控制器校正模型选点后，两组都成功入箱 12 次。直接重放原始选点时，两组都只成功了 2 次。
- 让[模型逐步选择动作](docs/rua.md#pick-and-place-skills)。同样的 12 个任务中，MiniCPM-o 用键鼠成功 0 次，用原生工具成功 7 次，用 `pick` 和 `place` 成功 5 次。加入局部图像校正后，技能组成功 8 次，每次成功只需两次模型决策。
- 试试 [TextEdit 订单实验](docs/rua.md#desktop-orders)。从文稿读取合成订单，用语音改派红色包裹，再重新打开文稿核对两个包裹的落箱结果。落箱证据不足时，文稿保持原样。

在[实时传送带实验](docs/rua.md#real-time-conveyor)中，推理期间传送带持续运动。MiniCPM-o 5.5 选点一次，控制器用两次新画面校正位置，16 次请求中有 14 次成功入箱。另两次因遮挡或选点偏差在移动前停止。[暂停仿真的对照实验与重放数据](docs/rua.md#camera-grounding) · 真人语音改派和真机操作仍待验证。

## FlagOS 软件栈

桌面实验中，Mac 把窗口画面编码为 H.264。WebRTC 网关按音频时钟采样画面并送入 MiniCPM-o。[Pi Agent Core](FlagDive/pi/runtime.mjs) 校验和分发工具调用。FlagDive 检查目标窗口，再通过应用回读或保存的文件核验结果。

[FlagOS](https://docs.flagos.io/zh-cn/latest/overview.html) 提供框架适配、算子（FlagGems）、编译（FlagTree）和集合通信（FlagCX）能力。桌面端和网关的设计见[架构说明](docs/architecture.md)。

<details>
<summary>查看桌面端六层架构图</summary>

[![FlagDive 在 FlagOS 上的桌面架构，从 macOS 应用和智能体执行框架到模型推理与加速器基础库。](docs/assets/architecture.zh-CN.svg)](docs/assets/architecture.zh-CN.svg)

</details>

## 项目结构

| 路径 | 作用 |
| --- | --- |
| [FlagDive/solo/](FlagDive/solo/) · [FlagDive/rtc/](FlagDive/rtc/) | 画面采集、媒体传输、会话时序、打断与任务状态 |
| [FlagDive/pi/](FlagDive/pi/) · [FlagDive/plugins/](FlagDive/plugins/) | 工具分发、电脑操作和应用插件 |
| [scripts/](scripts/) · [tests/](tests/) | 原生组件构建、连通检查和回归测试 |
| [bench/](bench/) · [benchmarks/](benchmarks/) | 任务素材、独立评分与评测程序 |

## 数据与权限

请使用测试账户和文稿副本。接入模型后，语音、所选窗口的内容和工具回执会发送到已配置的网关及推理服务。先关闭私人窗口。停止操作会阻断后续派发，已提交的操作仍可能完成，重试前请核对文稿。请勿公开录音、截图和原始日志。详见[安全说明](SECURITY.md)。

## 参与开发

- **第一次贡献**可以从[打断与恢复测试](tests/task-state.test.cjs)开始。运行 `node --test tests/task-state.test.cjs`，检查旧指令如何失效，或补充一个失败用例。无需 Mac 或模型。
- **复现实验**请参考[评测协议](benchmarks/README.md)。[提交问题](https://github.com/flagos-ai/FlagDive/issues/new)时附上版本、运行环境、预期行为和脱敏后的复现步骤。敏感问题请走[私下报告流程](SECURITY.md#报告问题)。

[贡献指南](CONTRIBUTING.md) · [电脑操作路线图](docs/roadmap.md) · [机器人仿真任务](https://github.com/flagos-ai/FlagDive/milestone/6) · [贡献者](https://github.com/flagos-ai/FlagDive/graphs/contributors)

## 许可

FlagDive 源码使用 [MIT 许可](LICENSE)。模型、系统语音和第三方组件沿用各自的许可。参见 [第三方代码说明](third_party/)。
