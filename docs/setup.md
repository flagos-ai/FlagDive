# 搭建与运行

[返回中文主页](../README.zh-CN.md) · [数据与权限](../SECURITY.md)

下面的命令从仓库根目录执行。先完成[离线检查和原生构建](../README.zh-CN.md#快速开始)。没有内网服务时，离线检查仍可运行。

## 1. 准备网关

使用自己管理的 Linux 机器。需要 Python 3.12、pip、可以从 Mac 连接的 SSH 账号，以及两端可直连的局域网 UDP。SSH 账号和主机密钥应提前确认。程序会启用批处理和严格主机校验，不会询问或保存 SSH 密码。

网关上的 `ws://127.0.0.1:51277/v1/realtime?model=MiniCPM-o-5_5` 必须已经连接到兼容的推理服务。需要支持 16 kHz 输入、24 kHz 输出、原生双工、图像追加与确认、`stack_frames` 协商、工具调用与结果回执。项目不安装模型或改变网关的转发规则。

在 Mac 上输入网关的局域网 IPv4 地址。命令只接受私有 IPv4。把账号及身份配置留在本机 SSH 配置中。

> **先检查当前源码。** 如果 `FlagDive/gateway.cjs` 仍直接读取 `process.env.SKY_GATEWAY`，请将下文命令中的 `FLAGDIVE_` 前缀换为 `SKY_`，并将三条安装命令中的 `flagdive-rtc` 目录统一改为 `skycpm-rtc`。切换到新配置后可按下文直接运行。

```sh
read -r FLAGDIVE_GATEWAY
export FLAGDIVE_GATEWAY
node -e 'require("./FlagDive/gateway.cjs").gateway()'
export FLAGDIVE_RTC_PYTHON="$PWD/.venv/bin/python"
```

也可以将同一个地址单独写入已被 Git 忽略的 `FlagDive/gateway.local`。环境变量优先。不要在这个文件中填写密码或密钥。

以下是**首次安装**示例，目标是网关账号的独立目录。若该目录已存在，先核对已有接收端，不要直接覆盖正在使用的部署。网关需能从其 Python 包源下载依赖。

```sh
ssh -o StrictHostKeyChecking=yes "$FLAGDIVE_GATEWAY" 'umask 077; mkdir -p ~/.local/share && mkdir ~/.local/share/flagdive-rtc'
scp -o StrictHostKeyChecking=yes FlagDive/rtc/{peer.py,requirements.txt} "$FLAGDIVE_GATEWAY":.local/share/flagdive-rtc/
ssh -o StrictHostKeyChecking=yes "$FLAGDIVE_GATEWAY" 'cd ~/.local/share/flagdive-rtc && python3 -m pip install --target lib -r requirements.txt'
```

Mac 和网关需要使用同一份 `peer.py`。每次会话通过 SSH 临时启动接收端，不需要新建公网监听服务。若局域网不允许 UDP 直连，本实现会停止。

### 从旧部署迁移

新配置统一使用 `FLAGDIVE_*`。若未设置对应的新变量，客户端仍读取旧的 `SKY_*`。Mac 优先使用 `~/Library/Caches/FlagDive/rtc-venv`，也可用 `FLAGDIVE_RTC_PYTHON` 指定解释器。网关优先使用 `~/.local/share/flagdive-rtc`。没有新目录时保留对旧接收端目录的兼容。切换前先确保新目录中的依赖已安装完整。

## 2. 先发 5 秒中性画面

```sh
node scripts/smoke-rtc.cjs
```

命令使用 Mac 上的硬件编码器、网关和实际模型服务。它不会打开麦克风、采集应用窗口或允许模型执行工具。预期输出包含 `"units":5`、`"accepted":50` 和 `"errors":0`。如果失败，依次检查网关配置、SSH 主机校验、两端 Python 依赖、UDP 可达性和 51277 会话协商。不要通过关闭防火墙或跳过主机校验解决问题。

## 3. 可选的真实桌面实验

这一步会改变前台窗口、输入文本并保存文件。请在隔离的测试账户中运行。需要以下额外条件。

- macOS 26 或更高，安装本机简体中文 SpeechTranscriber 资源和 Tingting 语音。
- 本机安装受信任且兼容的 CPM-o Desktop。代码使用 `/Applications/CPM-o Desktop.app` 内的原生助手和客户端接口。需要事先在 macOS 中授权相应程序使用屏幕录制、辅助功能和输入事件。接口随外部版本可能变化。
- 外部套件的 `deploy.py` 必须提供 `identify()`、`bridge()` 和 `api()`，用于检查当前会话和委派计数。只使用自己信任的部署目录，脚本会导入并执行该模块。关闭其它桌面任务。M4 计数变化会使测试失败。
- 在预览中打开本机生成的 `bench/fixtures/Orders.png`。计算题还需打开系统计算器并把显示值设为 7。每次只留一个对应的测试窗口。

在 Mac 终端执行下列命令，将路径替换为实际部署目录。

```sh
export CPM_KIT="/absolute/path/to/trusted-kit"
export FLAGDIVE_LOCAL_SPEECH="$PWD/.build/LocalSpeech"
export FLAGDIVE_RTC_PYTHON="$PWD/.venv/bin/python"
python3 -B bench/create_fixtures.py
mkdir -p experiments/runs
trial=$(mktemp -d "$PWD/experiments/runs/A2.XXXXXXXX")
cp bench/fixtures/Bench.txt "$trial/Bench.txt"
printf '%s\n' "$trial/Bench.txt"
```

素材生成器只补齐缺失的测试图和三条语音，不会播放、录音或覆盖已有文件。使用文本编辑打开刚打印的路径。按下回车启动以下命令后，有 5 秒时间把测试文稿置前，保持正文光标可用。先做预检。

```sh
sleep 5 && bench/voice-tools/webrtc.sh A2 "$trial" .build/SurfaceRTC bench/fixtures/Orders.png
```

预检通过且已准备好自动操作时，运行下面的命令，并再次把测试文稿置前。会话开始后请勿在测试窗口中输入。可通过在副本目录创建 `stop` 文件或向运行器发送 SIGINT 请求中止。文件停止信号由本机工具和观察器检查。

```sh
sleep 5 && bench/voice-tools/webrtc.sh A2 "$trial" .build/SurfaceRTC bench/fixtures/Orders.png --run
python3 -B bench/score_rtc.py "$trial"
```

B2 和 C3 必须各建一份新副本。脚本默认每秒向模型提交 10 帧。通过环境变量 `FLAGDIVE_SEND_HZ=5` 或 `FLAGDIVE_SEND_HZ=1` 调整模型采样，WebRTC 视频轨仍以 10 FPS 为目标。评分脚本可以一次接收多个试次目录。中断记录不要与完整试次合并计分。

## 4. 可选的 SwiftUI 语音面板

```sh
bash FlagDive/build.sh
```

在配置网关后构建，会把该地址与当前 Node 的路径写入本地构建产物。默认输出为 `.build/FlagDive.app`，不会替换已安装应用。仅在明确要安装到当前用户的 Applications 目录时使用 `--install`。安装前退出旧面板，并保留脚本输出的备份路径。

面板依赖独立的旧版 51275 双工语音服务，开启对话后使用麦克风。桌面委派需要额外配置的本机代理及用户确认。只有 51277 的环境可使用前面三节的 WebRTC 实验。
