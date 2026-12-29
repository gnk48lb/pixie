# Pincers

pi 编程 agent 的 Windows 桌面界面。动手前先读 `docs/SPEC.md` 和 `docs/STATE.md`。

- 绝不写用户的 `~/.pi/agent`（扩展、skill、预设、`settings.json`），见 SPEC 的「硬规则」。
- Pincers 不依赖任何扩展包（pinew 只是一套配置）。只用 pi 的通用接口，不读扩展自己的文件。
- 仓库是公开的：不提交个人数据、截图、日志、会话记录。界面稿和测试里的示例内容一律虚构。唯一例外：CI 用模拟数据跑出的界面截图，由 CI 推到 `ci-shots` 分支，每次覆盖，不并入 main。
- 代码改动走 PR。
- 回复用户用中文，先说结论。
