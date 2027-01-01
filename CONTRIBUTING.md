# 参与 FlagDive

简体中文 · [English](#contributing-to-flagdive)

先看[项目结构](README.zh-CN.md#项目结构)和[下一阶段目标](docs/roadmap.md)。本项目当前接受源码改进、复现实验与失败分析。主分支没有发布承诺。

## 开发流程

1. 从 `main` 创建分支，说明希望改变的一个具体行为。
2. 运行 `npm ci --ignore-scripts` 和 `npm test`。改动网关或编码器时，在 Apple 芯片 Mac 上按 [README](README.zh-CN.md#快速开始) 运行硬编和 Python 测试。说明无法验证的环境。
3. 修改音视频时钟、权限边界或保存策略时，补充相应的失败用例。CI 不应连接真实网关、访问桌面或申请系统权限。
4. 在 Pull Request 中说明动机、测试结果、剩余限制和回退方式。保持改动范围清晰，更新相关文档。不要提交运行目录、安装包、网关配置、截图或原始录音。

## 提交实验结果

列出硬件类型、系统版本、模型与协议、视频采样率、辅助工具开关和任务顺序。分别报告首次尝试与重试。区分模型说了什么、发出了哪些工具调用、实际完成了哪些动作。使用合成示例或经检查的汇总数字。

公开问题请附最短复现步骤、预期行为与实际行为。涉及私人数据、权限或安全的问题请先阅读 [SECURITY.md](SECURITY.md)。

提交代码前请确认自己有权以本仓库的 [MIT 许可](LICENSE) 贡献相关内容。

---

## Contributing to FlagDive

[简体中文](#参与-flagdive) · English

We welcome code changes, reproductions and failure reports. Start with the [project layout](README.md#project-layout) or [open tasks](https://github.com/flagos-ai/FlagDive/issues).

### Development workflow

1. Branch from `main` and describe one observable behavior you want to change.
2. Run `npm ci --ignore-scripts` and `npm test`. For gateway or encoder changes, also run the [Mac build and Python tests](README.md#quick-start) on Apple silicon. List any checks you could not run.
3. Include a failure case for changes to media timing, permissions or saving. CI must run without a live gateway, desktop access or system permission prompts.
4. Keep the pull request focused. Explain the motivation, tests, limitations and rollback steps. Update relevant docs. Keep run directories, installers, gateway configuration, screenshots and raw recordings out of commits.

### Reporting experiments

Include hardware, OS, model, protocol, sampling rate, enabled helpers and task order. Separate first attempts from retries. Distinguish spoken claims, requested tools and verified effects. Use synthetic examples or reviewed aggregate counts.

For public issues, include minimal steps, expected behavior and actual results. Read the [private reporting guidance](SECURITY.md#reporting-a-problem) before sharing anything sensitive.

Please make sure you can contribute the material under the repository’s [MIT License](LICENSE).
