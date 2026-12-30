# 实时视频与工具执行

[返回中文主页](../README.zh-CN.md) · [运行步骤](setup.md) · [测量方法](benchmarks.md)

## 从窗口到视频轨

1. [Surface.swift](../FlagDive/solo/Surface.swift) 在本机验证控制台未锁定、应用身份、文稿路径、窗口编号、可见性和边界。只允许测试副本、对应的预览窗口和计算器。模型拿不到整棵 AX 树。
2. [WindowStream.swift](../FlagDive/solo/WindowStream.swift) 对选中的单窗口建立 [ScreenCaptureKit 持续流](https://developer.apple.com/documentation/screencapturekit/capturing-screen-content-in-macos)。输出为 980 × 752 的 NV12 像素缓冲。配置的最小帧间隔为 1/30 秒，系统交付的完整帧数量受窗口活动影响。只保留最新的完整缓冲。
3. 每次发送都重新核验当前窗口。切窗或核验超时时，编码器输出中性画面，执行器仍等待目标窗口。未经核验的画面不能放行工具。连续遮罩超过约 2.7 秒或视频到达中断会终止会话。
4. [H264.swift](../FlagDive/solo/H264.swift) 把同一份 `CVPixelBuffer` 交给 VideoToolbox，要求硬件编码，禁用帧重排序。编码后将 NAL 单元整理成 Annex B。Python 只接收压缩码流和本机元数据。这条路径没有做端到端零拷贝的性能证明。
5. [peer.py](../FlagDive/rtc/peer.py) 用 [aiortc](https://aiortc.readthedocs.io/en/latest/api.html) 建立真实的单向 H.264 媒体轨和有序双向数据通道。SSH 启动同一用户下的临时接收进程并交换 SDP。双方只通告选定的局域网 UDP 候选地址，不使用公共 STUN 或 TURN。SSH 断开或会话结束时清理接收进程。

## 网关与音频时钟

[Realtime 客户端](../FlagDive/solo/realtime.cjs) 核对模型名、采样率、工具集合、媒体单元长度和图像上限。数据通道保留每个 20 毫秒的 640 字节单声道 PCM16 输入。每到一个视频采样点，客户端在对应的音频包之前发送帧序号与媒体时间。当前未使用 Opus 音轨。

网关持续解码视频，按采样点取最近一帧，在网关生成 JPEG，随后向回环地址上的 51277 转发。若此时只有上一帧，至多再等约 18 毫秒并标记复用。解码帧年龄达到 380 毫秒则中断。发送端另行检查排队、时序、图像确认和音频消费。

| 时钟 | 当前配置 | 解释 |
| --- | --- | --- |
| SCStream | 上限 30 FPS | 窗口更新频率由系统决定 |
| WebRTC | 目标 10 FPS | 静止画面可重复，切窗期间可能包含遮罩 |
| 模型采样 | 1、5 或 10 帧每秒 | 通过 `session.sglang.stack_frames` 在会话开始时协商 |
| 服务处理 | 实测 1000 毫秒一组 | 图像确认只代表接收。无法据此推断逐帧独立推理 |

接入服务的行为以本机会话协商结果为准。[SGLang Omni 全双工说明](https://sgl-project.github.io/sglang-omni/developer_reference/full_duplex_guide.html)可作协议背景参考。多帧能力和工具回执依赖兼容的服务端实现。

## 工具执行与用户控制

- 语音实验按原速发送录音，并将已经送出的语音同步交给本机中文识别器。只允许提前切到已打开的目标应用。录音结束前不能保存。
- 读表工具在 Mac 上把两次 Vision 读数、口述行号和列名交叉核对。本地语音识别稳定时可以覆盖模型填错的行号，记录选择来源。计算器工具先确认清零，再核对表达式和显示值。
- 写入前核对测试副本原文和选区。WebRTC 模式下，输入后连续三次确认目标应用、完整文本和插入点位置，检查磁盘内容，再按 Command-S 并回读文件。只有独立观察器看到预期文件内容才算完成。
- 模型没有调用工具时，辅助模式可在录音结束后插入一次本机合成的通用语音提醒。口头答复不会直接触发写入。任务超时会记录失败。

## 本机如何判断任务完成

[DocumentTask](../FlagDive/solo/task.cjs) 用一次性文稿为目标。只有实际接收的写入调用、输入事件、保存键、文件回读、成功的工具结果以及同一调用编号的服务回执齐全，状态才能变为完成。录音或模型文字中的“已完成”不参与判定。工具写入后，状态机拒绝再次提交写入。

实验沿用一次通用语音提醒。录音结束 18 秒后仍然空闲且没有写入时，运行器在下一个整秒边界标记失败并结束输入。已经开始执行的工具不因这个空闲计时器重试。成功回读后若匹配的回执迟迟未到，8 秒后会标为缺少回执。用户取消与原有的整体超时仍然有效。这只覆盖单个测试文稿，不能保证模型每次都发出调用。

## 原生能力的边界

[AudioIO.swift](../FlagDive/AudioIO.swift) 使用 AVAudioEngine，保留了 [VoiceProcessing](https://developer.apple.com/documentation/avfaudio/avaudioionode/setvoiceprocessingenabled(_:)) 开关，源码默认关闭。实时视频实验使用 WAV，无法评价外放回声或真人打断。

后续可通过 [SCStream 的更新区域](https://developer.apple.com/documentation/screencapturekit/scstreamframeinfo/dirtyrects) 结合帧差评估静态降频。要减少模型实际接收的帧数，需要同时验证后端的可变采样语义。仅降低编码频率再由网关重复画面，仍会占用原来的模型采样点。
