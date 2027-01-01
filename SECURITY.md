# 数据与权限

简体中文 · [English](#data-and-permissions)

FlagDive 是开发中的 macOS 实验程序。请只在受控的本机账户、内网网关和推理服务上使用。

## 启动前

- 离线单元测试和中性画面编码测试无需访问私人窗口。内网连通测试只发送中性视频与静音。真实语音实验会把核验过的窗口画面、录音和工具回执交给网关及配置的模型服务。
- 在独立账户中使用合成文稿。不要把私人材料放进测试窗口。辅助功能和屏幕录制权限影响整个应用，窗口校验不能替代系统权限边界。
- 本地测试会导入外部部署套件中的 Python 模块，并运行 CPM-o Desktop 的原生助手。只使用自己信任的文件与程序。不要以管理员权限运行实验。
- 网关使用本机 SSH 的主机校验和账号配置。不要把接口公开到互联网，也不要在源码、文档、Issue 或应用安装包中存放真实地址、密钥和身份信息。

## 会话期间和结束后

实验只允许指定的窗口和测试文件。语音面板与 WebRTC 实验的访问范围不同。启用面板麦克风或确认委派前，请检查当前共享内容和接收方。停止会话后复查目标文件，必要时在系统设置中撤销权限。

本地日志可能包含合成任务内容、工具参数、模型回复和窗口类别。默认忽略实验目录和媒体素材。手动分享前请复查全部文件及 Git 历史，避免上传原始日志、音视频或个人路径。

## 报告问题

请勿在公开 Issue 中披露私人数据或可直接滥用的细节。若仓库的 Security 页面提供私密报告入口，请优先使用。否则可在公开 Issue 中只请求维护者建立私下联系。请提供影响范围、出现条件、版本信息与脱敏复现步骤。

---

## Data and permissions

[简体中文](#数据与权限) · English

Run FlagDive in a controlled test account with a trusted private gateway and inference service.

### Before a run

- Offline unit tests and neutral image encoding checks need no private windows. The connection test sends only a neutral image and silence. Live window experiments send window content, audio and tool results to the configured gateway and service.
- Use synthetic documents and close private windows. Accessibility and Screen Recording permissions extend beyond individual test windows.
- Some desktop tests load external Python modules and run the CPM-o Desktop helper. Use trusted components and a non-administrator account.
- Keep SSH host verification enabled. Keep service endpoints private and exclude real addresses, credentials and personal identifiers from source files, documentation, issues and builds.

### During and after a run

Check the shared content and recipient before enabling the microphone or confirming delegation. The voice panel and WebRTC experiments have different access scopes. Inspect target files after stopping and revoke permissions when appropriate.

Logs can include task content, tool arguments, model responses and window information. Review files and Git history before sharing. Keep raw logs, audio, video and personal paths private.

### Reporting a problem

If the repository’s [Security page](https://github.com/flagos-ai/FlagDive/security) offers private reporting, use it. Otherwise, open a public issue asking only for a private contact channel. Share the impact, conditions, version and sanitized reproduction steps privately. Keep sensitive data and details that could enable misuse out of public issues.
