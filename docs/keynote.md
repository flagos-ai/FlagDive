# 用真实 Keynote 检查语音任务

这个实验让 MiniCPM-o 5.5 通过一个受限的原生工具制作演示文稿。它适合检查模型能否把一个要求变成可执行的多页指令，以及本机能否把这些指令可靠地落实到应用中。它不衡量任意应用的鼠标定位能力。

## 运行条件

- Apple 芯片 Mac、Node.js 22.19.0 或更新版本、Xcode 工具链、Python 3 和 [WebRTC 网关](setup.md)。当前在 macOS 27、中文 Keynote 16.0 上验证。工具按 `com.apple.Keynote` 识别应用。旧版应用标识和主题名可能不同。
- 在 App Store 安装 Keynote，首次打开后完成系统提示。使用内置的基本白色主题，无需订阅。需要给运行程序授权辅助功能、录屏和自动化控制 Keynote。
- 先关闭含有私人信息的文稿、标签和弹窗。模型可见整个目标应用窗口，包括侧栏、标签标题和工具栏。不要在会话中打开其他文稿。操作和导出限定在指定的新目录。
- 任务音频为 1 至 45 秒、16 kHz、单声道、16 位 PCM WAV。可选的文字稿会随工具说明发送给同一个模型。含文字稿的实验不能当成纯语音识别结果。

先按搭建文档设置网关并验证静音测试，然后运行以下命令。替换音频和输出路径。请将包含个人信息的实验材料放在仓库外或已忽略的 `experiments/` 中。

```sh
npm ci --ignore-scripts
scripts/build-media.sh
export FLAGDIVE_RTC_PYTHON="$PWD/.venv/bin/python"
node scripts/keynote.cjs --wav "$HOME/task.wav" --brief "$HOME/task.txt" \
  --out "$PWD/experiments/keynote-$(date +%s)" \
  --fullscreen --snapshots --status --reopen --now
```

| 参数 | 含义 |
|---|---|
| `--now` | 创建并核对空白文稿后立即开始。省略时先生成 `ready.json`，等输出目录出现 `start` 文件才启动视频和语音。 |
| `--brief` | 原始指令的文字稿。省略后只提供任务录音和实时窗口。 |
| `--fullscreen` | 仅将新文稿切到全屏。 |
| `--status` | 显示不抢焦点的本机状态窗，电平来自实际输入音频。可点停止或在输出目录创建 `stop` 文件。 |
| `--snapshots` | 每页回读后保存单窗口截图，可能包含同一窗口的其他标签标题。 |
| `--reopen` | 会话结束后关闭已保存且未再改动的本轮文稿，重新打开原稿，逐页对照文字。录屏若依赖固定窗口编号，应省略。 |

## 操作与证据

1. 本机建立一份新的空白 `Deck.key`，用辅助功能确认文件 URL、前台应用和窗口。ScreenCaptureKit 只捕获该窗口。VideoToolbox 以 H.264 编码，内网 WebRTC 网关按音频时钟送入每秒 10 个视频时隙。模型按一秒一组处理。窗口校验失败会遮罩或中断。
2. 只有服务端原生函数事件能触发制作。录音原速送入，不开麦。模型用一次 `write_and_export_pptx` 指令提交全部页面，逐页选择版式、标题和正文。普通口述、转录文字、过早的调用、缺字段或无法解析的内容不能触发写入。此入口不连接 M4。
3. 本机将请求串行分解为逐页写入、保存和导出。每次操作记录任务编号、动作编号、会话代次、窗口号、帧号和期限。程序逐页确认新画面进入模型处理单元，并检查 Keynote 返回的文本。回执异常时只读比对已写入部分，无法确认就停下，不重放未知结果的写入。
4. Keynote 自己创建文本框和形状、保存原稿、导出 `Deck.pptx`。核验程序独立检查 ZIP 完整性、页面顺序和可编辑文本。形状是通用版式提供的装饰元素。图形计数不评价内容质量，也不能证明模型看懂了屏幕。
5. `events.jsonl` 保留原始指令、模型返回参数、具体动作和回执。`speech.start` 的 `unix_ms` 对应开始发送录音第一包。结果中的 `file_verified` 表示 PPTX 文本已核验，`applied` 表示模型服务已接收工具回执，`reopened` 表示已重新打开原稿并核对。文件可能已写入但会话未确认，重试前先检查现有文件。

停止只阻止后续操作，已提交给应用的动作可能已经生效。不会回滚已保存的内容。当前不支持在一个会话内用第二段语音改口。不会因为模型声称完成而报告成功。

## 设计参考

下列链接供查阅实现思路。FlagDive 使用自己的代码，未引入这些项目的运行服务，也未做跨项目性能排名。

- [SkydiveLight 的调度器](https://github.com/skydivelight/SkydiveLight/blob/main/client/input/scheduler.py)和[执行反馈](https://github.com/skydivelight/SkydiveLight/blob/main/server/actions/feedback.py)帮助区分动作派发、部分写入和已验证状态。
- [Anil-matcha 的执行循环](https://github.com/Anil-matcha/open-skydive/blob/main/src/openskydive/brain/loop.py)和 [NanoSkydive](https://github.com/TianyuCodings/NanoSkydive/blob/main/nano.py)提供无进展检测和精简动作协议的参考。
- [OpenSkydive 的执行器](https://github.com/approximatelabs/OpenSkydive/blob/main/macos/Sources/SkydiveCore/Executor.swift)和 [0X-42 的确认处理](https://github.com/0X-42/open-skydive/blob/main/app/Sources/OpenSkydiveClient/ClientSession%2BConfirm.swift)提供取消、请求身份与操作前后检查的参考。
- [Freefall 的 WebRTC 客户端](https://github.com/colonelpanic8/freefall/blob/main/src/bin/freefall-rtc/main.rs)提供媒体轨与状态事件分流的参考。
