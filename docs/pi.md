# FlagDive 的 Pi Agent Core 对照实验

[Keynote 实验](keynote.md) · [网关配置](setup.md) · [测量方法](benchmarks.md)

这次只比较两种分发模型工具调用的方式。**当前主分支统一使用 Pi Agent Core，原生分发仅保留在历史提交。** 架构选择是为了让所有插件共用一条验证和执行路径。 在六页 Keynote 任务中，语音加逐字稿组原生通过 1/3，Pi 通过 3/3。两次失败分别发生在窗口画面检查和服务端解析阶段。纯语音组各试一次，都未写入。样本量小，尚无法证明 Pi 让模型更可靠或更快。

## Pi 负责什么

两组只用 MiniCPM-o 5.5 决策。模型接收任务语音和实时工作窗口，用一次 `write_and_export_pptx` 调用提交整份文稿的版式、标题与正文。程序只接受原生工具事件，普通回复和转录不会触发编辑。

| 环节 | 实现与边界 |
| --- | --- |
| A · 原生分发 | 历史版本的入口直接调用 Keynote 插件，不加载 Pi。 |
| B · Pi 分发 | [适配器](../FlagDive/pi/runtime.mjs)按会话启用插件。用 [Pi Agent Core](https://github.com/earendil-works/pi/tree/main/packages/agent) 的 `runToolCall` 校验参数、运行钩子、执行工具并传递取消信号。未启用的工具不向模型声明。 |
| 共用实时会话 | [会话控制器](../FlagDive/solo/presentation.cjs)负责原速 PCM、窗口视频、调用时机和回复。音视频不进入 Pi 的消息循环。没有启动 Coding Agent、第二个模型请求或 M4 委派。 |
| 共用原生执行 | [Keynote 插件](../FlagDive/plugins/keynote/)声明并解析工具，通过原生接口逐页操作 Keynote、读回文字、保存和导出。[动作回执](../FlagDive/solo/receipts.cjs)限制并发写入、核对窗口与画面。缺少可靠回执时先比对文稿，避免重写。 |

B 组在 `beforeToolCall` 比对原始参数与校验后的参数，拒绝隐式类型转换。适配器按调用 ID 记录 `pi.dispatch`、`pi.before`、`pi.update`、`pi.after` 和 `pi.outcome`。参数校验失败时可能直接进入 `pi.outcome`。每次成功的六页调用有七次进度更新，分别对应六页及一次保存。导出、模型服务确认和原稿重开另行检查。取消可阻止后续动作，已经交给应用的操作可能生效。

## 安装与复现

对照版归档为 `7c1e094`。按此提交复现可让 A、B 共用同一份插件。历史首轮 A1 来自抽出插件前的基线 `a29111f`，没有 `--pi` 和运行时加载统计。严格重跑 A1 时在该版本的独立工作目录运行原生入口，再用对照版评分。**下面的记录只涵盖原始八轮，后续修复和复测应另建批次。**

按[快速开始](../README.zh-CN.md#快速开始)准备 Apple 芯片 Mac、Xcode、Python 虚拟环境和原生辅助程序。两组统一用 Node.js 22.19.0 或更新版本。以下是当前主分支的安装命令。

```sh
npm ci --ignore-scripts
scripts/build-media.sh
export FLAGDIVE_RTC_PYTHON="$PWD/.venv/bin/python"
node --test FlagDive/pi/runtime.test.mjs
```

Pi 单测只用内存工具，不接模型，也不操作应用。根依赖将 `@earendil-works/pi-agent-core` 固定为 `1.12.0`，历史实验的单独锁文件中有 86 个依赖条目，磁盘占用约 108 MiB，包括 `pi-ai` 及其传递依赖。主分支移除了 `--pi` 开关，使用根目录锁文件。不必安装或替换桌面面板。

**下文仅用于历史提交的对照复现**。旧版使用 `SKY_RTC_PYTHON`，复现时先运行 `export SKY_RTC_PYTHON="$FLAGDIVE_RTC_PYTHON"`。独立检出 `7c1e094`，在该工作目录内运行 `npm ci --ignore-scripts`、`npm --prefix SkyCPM/pi ci --ignore-scripts` 及 `scripts/build-media.sh`。真实实验前完成[网关与静音连通测试](setup.md)及 [Keynote 权限检查](keynote.md)。关掉无关文稿和弹窗。每轮都启动全新的空白文稿，保持屏幕尺寸、主题和窗口状态一致。准备同一份要求制作六页的录音（16 kHz、单声道 PCM16 WAV，1 至 45 秒）和逐字稿。录音原速输入，不开麦。以下路径仅作示例，原实验素材不随仓库提供。

```sh
wav="$PWD/experiments/input/task.wav"
brief="$PWD/experiments/input/task.txt"
mkdir -p experiments
batch=$(mktemp -d "$PWD/experiments/compare.XXXXXXXX")

run_keynote_trial() {
  local trial="$batch/$1"
  shift
  env time -l node scripts/keynote.cjs --wav "$wav" --out "$trial" \
    --fullscreen --snapshots --status --reopen --now "$@" 2>"$trial.time"
}
```

按下列顺序**逐条运行**。每轮结束后检查结果并恢复相同的窗口初态。失败会返回非零退出码，保留目录并记录该轮。要提前中止，可点击状态条的停止按钮。纯语音组去掉 `--brief`，仍提供同样的工具格式说明和实时视频。

```sh
run_keynote_trial A1 --brief "$brief"
run_keynote_trial B1 --brief "$brief" --pi
run_keynote_trial B2 --brief "$brief" --pi
run_keynote_trial A2 --brief "$brief"
run_keynote_trial A3 --brief "$brief"
run_keynote_trial B3 --brief "$brief" --pi
run_keynote_trial V-A1
run_keynote_trial V-B1 --pi
```

用[离线评分器](../scripts/score-keynote.py)重新检查磁盘文件和日志，无需重新打开应用。分别评分，避免混合输入条件。

```sh
python3 -B scripts/score-keynote.py --expected-pages 6 --require-reopen \
  "$batch"/{A1,B1,B2,A2,A3,B3} > "$batch/mixed.json"
python3 -B scripts/score-keynote.py --expected-pages 6 --require-reopen \
  "$batch"/{V-A1,V-B1} > "$batch/audio.json"
```

- 先看每组的 `same_conditions`。它比较录音、逐字稿、工具定义、模型、音视频配置和窗口参数。代码版本、网络抖动和模型输出随机性仍需单独考虑。
- 通过要求六页逐页回读并匹配新画面，工具结果获服务端确认，保存和重开后的文字与模型参数一致。`Deck.key` 另查归档完整性与页数，`Deck.pptx` 另查顺序、可编辑文本和导出摘要。B 组还须匹配 Pi 执行事件。评分不衡量文案准确性、设计质量或模型是否理解画面。
- 每轮目录保留 `events.jsonl`、`result.json`、截图及实际产物。相邻的 `.time` 记录 macOS 进程资源。评分器可读取同名 `.before` 和 `.after` 计数快照，以上命令不会生成这些快照。缺测或计数回退时，M4 增量为 `null`，不能据此报告零请求。请将原始记录留在本机。

## 原始八轮结果

两组分别满足 `same_conditions=true`，八轮使用同一份录音。窗口为全屏 Keynote，逻辑尺寸 2365 × 990。SCStream 采集，经 VideoToolbox 硬编 H.264 和 WebRTC 传输，每秒处理一组 10 个视频时隙。**各轮实测 M4 请求增量均为 0。**

表中时间均为秒，从语音结束起算。首调指通过本机检查并形成计划的工具调用，首写指首次发出编辑请求，首读指 Keynote 首次确认页面内容。结果包含重开核验或失败收尾。`—` 表示未到达该步骤。页数按成功读回计，空白原稿不计页。帧数为服务端确认数与发送时隙数。

### 语音加逐字稿

| 轮次 | 首调 | 首写 | 首读 | 导出核验 | 结果 | 页数 | 帧数 | 判定 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| A1 | 6.237 | 6.470 | 8.783 | — | 12.403 | 1 | 340/340 | 缺少新鲜 Keynote 画面，中止 |
| B1 | 6.332 | 6.481 | 8.048 | 25.641 | 30.756 | 6 | 490/490 | 通过 |
| B2 | 6.281 | 6.445 | 7.983 | 23.651 | 28.469 | 6 | 470/470 | 通过 |
| A2 | — | — | — | — | 6.372 | 0 | 283/284 | 服务端 `invalid_function_call` |
| A3 | 6.277 | 6.417 | 8.036 | 25.625 | 31.224 | 6 | 490/490 | 通过 |
| B3 | 6.404 | 6.565 | 8.072 | 23.653 | 28.914 | 6 | 470/470 | 通过 |

四次成功均为首次调用完成，每份有六张截图和 12 个可编辑文本项。成功轮从语音开始到结果，A3 用时 52.203 秒，B 组中位数 49.894 秒。从语音结束到首读，A3 为 8.036 秒，B 组中位数 8.048 秒。首屏反馈几乎相同。B 组结果时间中位数比唯一通过的 A3 短 2.310 秒，仍无法把差值归因于分发器。

### 纯语音

| 轮次 | 工具调用 | 本机判无效 | 首写 | 结果 | 页数 | 帧数 | 判定 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| V-A1 | 1 | 1 | — | 36.416 | 0 | 580/580 | 没有可执行计划 |
| V-B1 | 1 | 1 | — | 36.573 | 0 | 580/580 | 没有可执行计划 |

两轮都在编辑前停止，未生成通过核验的导出。原始调用中均有六组完整内容，但模型用竖线同时分隔字段和页面，解析器只接受分号或换行作为页面分隔符。逐字稿还可供本机核对目标页数，不能把组间差异完全归因于语音识别。

### 怎样解读差异

- **调用与恢复。** 八轮共收到 7 次客户端工具调用，2 次在写入前判无效。A2 的 1 次服务端错误发生在到达本机前，单独计数。A1 的调用已被接受，失败发生在执行中。全部试次都没有重复提交、模型重试或回读恢复成功的记录。
- **音视频。** 解码速率为 9.991 至 10.000 FPS。除提前终止的 A2 外，其余七轮音视频时钟完整。A1 虽确认了全部 340 个时隙，其中 27 个为遮罩。时隙连续不能保证每次操作前都有可用的新画面。
- **资源。** 在有加载统计的轮次中，A 加载为 0 至 1 毫秒，B 为 19 至 30 毫秒。八轮 `.time` 记录的峰值常驻内存分别为 A 64.0 至 64.4 MiB、B 65.0 至 66.6 MiB，仅覆盖计时命令的统计范围。三次通过的 B 组中，Pi 分发耗时与工具执行计时各相差 4 毫秒，包含计时边界和钩子开销。

## 修复后重新发起的纯语音试次

在 `66c6df1` 的基础上用同一录音重新建稿。对照归档和此提交中的源码目录名是 `SkyCPM`，检出旧提交时请用该目录代替命令中的 `FlagDive`。插件只在能完整分组、每组都是合法数字版式与两个非空字段时解析连续三元组。两次都收到新的模型调用，且都实际经过了此兼容分支。同期还增加了空画面重新捕获，不能把全部变化归因于单项修复。

| 轮次 | 首调 | 首写 | 首读 | 导出核验 | 结果 | 页数 | 帧数 | 遮罩 / 复用 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| V-B2 · Pi | 6.333 | 6.484 | 8.162 | 25.648 | 30.479 | 6 | 490/490 | 12 / 3 |
| V-A2 · 原生 | 5.464 | 5.589 | 7.050 | 24.585 | 29.807 | 6 | 480/480 | 11 / 6 |

两轮各一次调用、零无效、零重试，均重开原稿核验成功。音视频时钟完整，M4 请求增量均为零。每种实现各一次，无法比较可靠性。后续的[连续交互实验](live.md)使用独立工具协议。
