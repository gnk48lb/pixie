# pixie 规格

pixie 是 [pi](https://pi.dev) 编程 agent 的 Windows 桌面界面，一个只读配置的纯外壳。

## 目标

按优先级：

1. 自己用着舒服，界面完全自己掌控，不跟着主流客户端天天改版。
2. 开箱即用：装一个安装包就能用。
3. 做好以后开源给别人用。这是加分项，不为它牺牲前两条。

不做：WSL、macOS、Linux；远程和手机端；紧跟 pi 最新版（攒几个版本手动升一次）；管理 pi 的扩展、skill 和设置。

## 硬规则：只读配置

- 不往 `%USERPROFILE%\.pi\agent` 写扩展、skill、预设，不修改 `settings.json`。
- 不调用 RPC 的 `set_steering_mode`、`set_follow_up_mode`、`set_auto_compaction`、`set_auto_retry`：实测这四个会写 `settings.json`。
- pixie 自己的数据（窗口状态、项目列表、信任决定等）放 `%APPDATA%\pixie\`。
- pi 进程本身照常写会话记录、`auth.json`、`models-store.json`，这是 pi 的正常行为。
- 自动测试：跑一遍常用操作，前后比对 `settings.json`、`extensions/`、`skills/`、`presets.json` 的哈希。升级内置 pi 时必须重跑。

## 架构决定：用 RPC，不嵌 SDK

pixie 启动 `pi --mode rpc` 子进程，经 stdin/stdout 收发 JSONL。每个打开的会话一个进程。

- 安装包内置固定版本的 pi（当前 1.12.0）和它需要的 Node（>= 22.19）。终端里装的 pi 是另一份，两者共用 `~/.pi/agent`。
- 界面只依赖 pixie 自己定义的后端接口，不直接依赖 RPC 消息格式，以后换后端不用动界面。

实测对比（pi 1.12.0 + pinew，模拟模型，Linux）：

| 项目 | RPC | SDK 嵌在 worker 进程 |
|---|---|---|
| pinew 的 `delegate` | 正常 | 失败：它用 `process.argv[1]` 找 pi，需要改一行 |
| 内置 `mcp`、`llama.cpp` 扩展 | 有 | 没有，要自己装配 |
| 扩展自定义界面 `custom()` | 不支持 | 可以自己实现 |
| 防止写设置 | 不调用那四个命令 + 自动测试 | 可换只读的设置存储 |

选 RPC 的理由：现在常用的功能不用改就能用，和终端里的 pi 走同一个入口；pi 跑在独立进程里，崩了不带走界面。固定版本和打包分发两种方案都做得到，不算差别。

代价：pinew 裸 `/preset` 弹出的选择器用不了，pixie 自己做下拉框。

什么时候改主意：常用的扩展大量依赖 `custom()` 时，换成 SDK。

## 和 pi 的对接

| 界面 | 接口 |
|---|---|
| 发送、插话、排队、停止 | `prompt` `steer` `follow_up` `clear_queue` `abort` |
| 模型和思考等级 | `get_available_models` `set_model` `get_available_thinking_levels` `set_thinking_level` |
| 上下文圆环 | `get_session_stats` 的 `contextUsage` |
| `/` 菜单 | `get_commands` |
| 标题菜单 | `set_session_name` `new_session` `fork` `get_fork_messages` `export_html` `compact` |
| 会话列表 | RPC 没有对应命令，用 pi 导出的 `SessionManager.listAll`（只读） |

- 扩展界面请求：`select` `confirm` `input` `editor` 必须弹窗并回应，否则 agent 一直等；`notify` 做提示条；`setStatus` 放底部状态行（文字带 ANSI 颜色码，要处理）；`setWidget` 放输入框上方。
- 预设：pixie 读三层 `presets.json`（pinew 包内 `config/`、`~/.pi/agent/`、项目 `.pi/`）做下拉框，选中后发送 `/preset <名字>`。
- 项目信任：RPC 模式不会询问。pi 能自己决定时（存过决定，或设置里是 always / never）照 pi 的；需要问的时候由 pixie 弹窗，按结果传 `--approve` 或 `--no-approve`，决定只记在 pixie 自己的数据里。
- 环境：需要 Git Bash（pi 的 `bash` 工具要用）。启动 pi 时设 `PI_NOTIFY=0`，关掉 pinew 的终端通知。
- 没配置过模型的新用户：在内置终端里跑 `pi auth login`（靠后的里程碑）。

## 界面

参照 Claude 桌面版的布局和交互：深色、自绘标题栏、居中对话列、工具调用分组折叠、底部输入框加状态行。图标、字体（Segoe UI / 微软雅黑，Cascadia Mono）、配色用 pixie 自己的，不用 Anthropic 的标志、名称和字体。界面文字先用英文。

- 工具调用行的标题：参数里有 `description` 就显示它（见 [pinew-bash-description.md](pinew-bash-description.md)），没有就显示命令或文件路径。pi 自带工具没有这个字段。
- 分组标题（如 `Read 2 files, ran 3 commands`）由 pixie 按调用类型统计。
- 运行中：分组标题是点状动画加 `Running a command` 和已用时间；正在跑的那一行，文字从左到右扫光。
- 任务清单：对话流里的一张卡片。做完是实心对勾，进行中是转圈，待做是虚线圈。pi 自带工具里没有任务清单，数据目前只来自 pinew plan 模式的 `plan-todos`；它只区分做完和没做完，agent 运行时把第一个没做完的项画成进行中。
- 生成中指示：点状动画加 token 数，拿不到实时用量时按收到的文字估算。
- 系统开了“减少动画”时，以上动画都停掉。

## 技术栈

Electron + React + TypeScript + Vite + Tailwind CSS。SQLite、node-pty、原生插件到用得上的里程碑再引入。

## 里程碑

- M0 规格和界面稿
- M1 单会话：流式输出、工具卡片、确认弹窗、插话和停止
- M2 会话列表、模型和思考等级、预设
- M3 diff 面板和终端
- M4 打包发布（Windows CI 用 GitHub Actions）

## 未定

- 许可证。
- 公开发布前复查一次重名。
