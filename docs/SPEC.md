# Pincers 规格

Pincers 是 [pi](https://pi.dev) 编程 agent 的 Windows 桌面界面，一个只读配置的纯外壳。

## 目标

按优先级：

1. 自己用着舒服，界面完全自己掌控，不跟着主流客户端天天改版。
2. 开箱即用：装一个安装包就能用。
3. 做好以后开源给别人用。这是加分项，不为它牺牲前两条。

不做：WSL、macOS、Linux；远程和手机端；紧跟 pi 最新版（攒几个版本手动升一次）；管理 pi 的扩展、skill 和设置。

## 只认 pi，不绑任何配置包

Pincers 只读取 pi 的配置，只用 pi 的通用接口（RPC 协议和扩展界面请求）。不读任何扩展包自己的文件，不为某个扩展做专门的控件或设置。扩展想在 Pincers 里露面，走 pi 的标准接口：`/` 命令、弹窗、状态行、widget、工具参数。

## 硬规则：只读配置

Pincers 自己不写 `%USERPROFILE%\.pi\agent`，也不写项目里的 `.pi\`。

- 不装扩展、skill、预设，不修改 `settings.json`。
- 唯一例外：用户在侧栏里删除会话并确认后，删掉那一个会话文件。只删会话目录下、列表里有的 `.jsonl`。
- 不调用 RPC 的 `set_steering_mode`、`set_follow_up_mode`、`set_auto_compaction`、`set_auto_retry`：实测这四个会写 `settings.json`。
- Pincers 自己的数据（窗口状态、最近的文件夹、信任决定、导出目录、外观和起名模型的设置）放 `%APPDATA%\pincers\`。
- 要读 pi 的文件时直接读 JSON，不调用会加锁或建目录的 pi 函数。

pi 进程本身会写一些东西，和在终端里用 pi 一样，Pincers 不拦：

- 会话记录、`auth.json`、`models-store.json`。
- 启动时的一次性迁移（实测 1.12.0）：旧格式 `settings.json` 里的 `apiKeys` 挪进 `auth.json`；旧键名的 `keybindings.json` 被改写；`commands\` 改名为 `prompts\`，项目里的 `.pi\commands` 也一样。
- 用 ChatGPT 账号登录时往 `settings.json` 写设备 ID（看的源码，没实测）。

终端里装的 pi 不要比 Pincers 内置的旧，免得读不了迁移后的格式。

自动测试：用带旧格式配置的样本目录跑一遍常用操作，**整个** agent 目录前后比对，只放行上面列出的文件。升级内置 pi 时必须重跑。

## 安全

模型和工具的输出可能夹带提示注入，渲染它们的界面按不可信内容处理。

- 渲染进程开沙箱和上下文隔离，不给 Node。页面带 CSP。
- Markdown 不渲染原始 HTML，不自动加载远程图片。
- 链接只放行 `http` / `https`，交给系统浏览器；页面本身不许跳转、不许开新窗口。
- 主进程只暴露具体操作（发消息、停止、回应弹窗等），界面不能转发任意 RPC（里面有直接执行命令的 `bash`）。
- `--approve` 对整个进程生效，所以一个进程只服务一个项目文件夹，不用 `switch_session` 跨项目。

## 架构决定：用 RPC，不嵌 SDK

Pincers 启动 `pi --mode rpc` 子进程，经 stdin/stdout 收发 JSONL。每个打开的会话一个进程。

- 界面只依赖 Pincers 自己定义的后端接口，不直接依赖 RPC 消息格式，以后换后端不用动界面。
- RPC 的类型从 pi 导入，客户端自己写一层薄的。pi 自带的 `RpcClient` 固定调 PATH 上的 `node`，也处理不了扩展弹窗。

实测对比（pi 1.12.0 加一套扩展，模拟模型，Linux）：

| 项目 | RPC | SDK 嵌在 worker 进程 |
|---|---|---|
| 扩展按 `process.argv[1]` 再起 pi 子进程 | 正常 | 失败，扩展要为此改代码 |
| 内置 `mcp`、`llama.cpp` 扩展 | 有 | 没有，要自己装配 |
| 扩展自定义界面 `custom()` | 不支持 | 可以自己实现 |
| 防止写设置 | 不调用那四个命令 + 自动测试 | 可换只读的设置存储 |

选 RPC 的理由：扩展不用改就能用，和终端里的 pi 走同一个入口；pi 跑在独立进程里，崩了不带走界面。

代价：只用 `custom()` 画界面的扩展功能在 Pincers 里什么都不显示。扩展作者在 RPC 模式下改用 `select` 之类的弹窗就能显示。

什么时候改主意：常用的扩展大量依赖 `custom()` 时，换成 SDK。

## 和 pi 的对接

| 界面 | 接口 |
|---|---|
| 发送（带图片）、插话、排队、停止 | `prompt` `steer` `follow_up` `clear_queue` `abort` |
| 流式输出 | `message_*`、`tool_execution_*`、`queue_update`、`agent_start` / `agent_settled`、`auto_retry_*`、`compaction_*` 事件 |
| 读历史（崩溃后恢复、打开旧会话） | `get_entries`，按 `leafId` 取当前分支。`get_messages` 只给当前上下文，压缩过的会话会缺前面的消息 |
| 模型和思考等级 | `get_state` `get_available_models` `set_model` `get_available_thinking_levels` `set_thinking_level`。切换只记在当前会话里，pi 不写 `settings.json` |
| 上下文圆环 | `get_session_stats` 的 `contextUsage` |
| `/` 菜单 | `get_commands` |
| 标题菜单 | `set_session_name` `new_session` `fork` `get_fork_messages` `export_html` `compact` |
| 会话列表 | RPC 没有对应命令，用 pi 的 `SessionManager.listAll`（只读），在单独的 Node 进程里跑（`src/helpers/`），不把 pi 装进 Electron 主进程。直接导入 `core/session-manager.js` 而不是 `dist/index.js`（启动少开一千多个文件），升级内置 pi 时要核对 |

- 扩展界面请求：`select` `confirm` `input` `editor` 必须显示出来并回应（对话底部的卡片，不自动聚焦任何按钮），否则 agent 一直等；`notify` 做提示条；`setStatus` 放底部状态行（文字带 ANSI 颜色码，要处理）；`setWidget` 放输入框上方。
- 项目信任：RPC 模式不会询问。pi 能自己决定时（存过决定，或设置里是 always / never）照 pi 的；需要问的时候由 Pincers 弹窗，按结果传 `--approve` 或 `--no-approve`，决定只记在 Pincers 自己的数据里。
- 进程：一个空闲 pi 进程约 100 MB。关窗口时先关 stdin，超时再结束进程。意外退出时显示提示和 stderr 末尾，可以接着原会话重启。
- 多会话：打开的会话各有一个进程，互不打断。不在屏幕上、没在运行、没在等回答的进程，超过 10 分钟没用或超过 3 个就关掉，下次用到时带 `--session` 接着原会话启动。同一个会话文件在 Pincers 里只开一个进程。
- pi 不给会话文件加锁：终端和 Pincers 同时开同一个会话会让会话树分叉。
- 会话列表缓存在 `%APPDATA%\pincers\sessions-cache.json`（含标题，即第一条消息，只在本机）。启动先显示缓存，再只重读修改时间或大小变了的文件。每次读列表往 `sessions.log` 记一行条数和耗时。
- 删除会话：正在运行或等回答的不给删；删之前先关掉它空闲的 pi 进程。终端里的 pi 如果还开着这个会话，之后写入时可能把文件重新建出来。
- 内置终端：界面能往用户的 shell 里打字，这是终端本来的用处，但也意味着渲染进程一旦被攻破就能执行命令，上面关于渲染的几条更要守住。shell 在项目文件夹里启动，内置的 `pi` 接在 `PATH` 末尾（用户自己装的优先），关窗口时结束。
- 改动面板：用用户装的 git 读，不写仓库（连 index 也不刷新）。仓库自带配置能让 git 执行的东西全部关掉：fsmonitor、hooks、过滤器、textconv、外部 diff、进子模块、按需拉取。用户全局配置里的过滤器（如 git-lfs）照常。
- 环境：需要 Git Bash（pi 的 `bash` 工具要用）。
- 没配置过模型的新用户：在内置终端里跑 `pi auth login`（靠后的里程碑）。

## 界面

参照 Claude 桌面版的布局和交互：深色、自绘标题栏、居中对话列、工具调用分组折叠、底部输入框加状态行。图标、字体（正文用 Segoe UI / 微软雅黑；代码和内置终端用 Consolas，代码里的中文用微软雅黑；都是 Windows 自带的，不打包字体）、配色用 Pincers 自己的，不用 Anthropic 的标志、名称和字体。界面文字先用英文。

- 工具调用行的标题：参数里有 `description` 就显示它（扩展可以给工具加这个可选参数），没有就显示命令或文件路径。pi 自带工具没有这个字段。
- 分组标题（如 `Read 2 files, ran 3 commands`）由 Pincers 按调用类型统计。
- 分组默认折叠，只有点击才开合，不随运行状态自动变；点开过的保持打开，切走再回来也一样。折叠时标题旁仍显示 `Waiting for your answer`。
- 消息底栏：指针在消息所在的整行（对话列整宽，含底栏）上时显示，位置一直预留，只切透明度。自己发的：时间、复制、Rewind（只放了按钮，做什么还没定）。回复是两条自己的消息之间的全部内容，跑完才出底栏：复制、时间，复制只带正文。时间悬停显示具体日期和时间（系统语言的写法）。
- 右键：选中的文字可以复制，输入框里还有剪切、粘贴、全选。分组和分组里每一行的标题不能选中，整行都能点开；展开出来的命令、输出、读到的文件内容和思考正文能选中、复制（命令前的 `$` 除外），在里面拖选不会开合标题行。
- 尺寸：正文 15px，代码 12px，对话列和输入框最宽 768px（窗口宽 960 时占八成）。
- 不显示金额：Pincers 自己不显示花费，扩展状态行里的 `$数字` 也去掉。
- 运行中的分组：组里有没做完的调用或正在输出的思考，就算在跑；这一轮还没结束、也没按 Stop 时，对话最后一段如果是分组，也算在跑（工具跑完到下一条回复之间不会熄掉）。在跑的分组标题前是两朵蓝玫瑰（慢慢转、轻轻缩放），标题是组里当前那一行的文字（字体相同）：正在等我回答的调用，没有就取最后一条正在执行的调用或正在输出的思考，再没有就取最后一行；参数还没生成完时写 `Running a command` 这类说明。跑完换回汇总。标题和正在跑的那一行，文字从左到右扫光；有问题等我回答时标题不扫光。标题太长时截断。
- 计时：一轮只有一个，从 pi 开始处理（`agent_start`）到这一轮彻底结束（含重试和排队消息），中途不重置。只显示在在跑的分组上（多个时取最后一个）；没有在跑的分组时（比如模型正在写正文），显示在对话末尾指示的 token 数前面（`1m 12s · 336 tokens`）。按 Stop 或结束后消失；重开或进程回收后不恢复。
- 任务清单：对话流里的一张卡片。任何 widget 只要每行都以 `☐` 或 `☑` 开头就这么画（pi 官方示例 plan-mode 用的就是这个格式）。做完是实心对勾，进行中是转圈，待做是虚线圈；清单只分做完和没做完，agent 运行时把第一个没做完的项画成进行中。pi 自带工具里没有任务清单。
- 生成中指示：深灰胶囊里三个点轮流变亮，后面是 token 数，拿不到实时用量时按收到的文字估算。
- 切换会话、换文件夹、新建会话都不打断别的会话。关窗口时还有会话在运行或压缩上下文，要先确认，默认继续运行。
- 输入框：回车发送，Shift+回车换行；运行中回车是插话，Alt+回车排队；中文输入法组词时的回车不发送；可以粘贴和拖入图片。
- 系统开了“减少动画”时，以上动画都停掉。
- 侧栏按文件夹分组。点文件夹那一行收起或展开，记住上次的状态；收起时仍露出正在看的、在跑的、等回答的和已停掉的会话，搜索时不管收起。行最右的 `+` 在这个文件夹里新建会话。
- 删除会话：侧栏行上的「…」或右键，弹确认框，删了不能恢复。
- 导出会话：同一个菜单里的 Export（在 Delete 上面），一键写成 Markdown，只有标题、用户的消息和助手的正文（不含思考、工具调用和结果、扩展插入的内容；图片只留个记号）。写到设置里的导出文件夹，没有默认位置：还没选过，或那个文件夹已经不在了，点 Export 就直接弹选文件夹的窗口（标题 `Choose where exports go`），选好记下并接着导出；取消就什么都不做。取 pi 接着往下写的那条分支，压缩过的也给全。文件名是 `日期-标题.md`（日期是会话最后一次活动那天），重名不覆盖，加 ` (2)`。完了提示完整路径，带 `Open folder`。不启动 pi：用 pi 的 `loadEntriesFromFile` 只读会话文件（`src/helpers/`），旧版本的文件只在内存里升级，不改原文件。
- 设置页：侧栏底部版本行右边的齿轮，或 Ctrl+,。盖在对话上面，Esc 或点会话就离开。改了立刻生效，记在 Pincers 自己的数据里：
  - 界面缩放（80%–175%）：整个窗口一起缩放，系统画窗口按钮的那条跟着变高。Ctrl 加 `+`、`-` 按同一组档位调，Ctrl+0 回到 100%。
  - 对话字号（13–20 px，默认 15）：只管对话和输入框，里面的代码、工具行按同一比例放大。
  - 对话栏宽度（窄 640 / 默认 768 / 宽 960 / 铺满）：对话和输入框同宽，不随字号变。
  - 起名模型：默认跟会话用的模型，可以另选一个。候选是不带扩展的 pi 能列出的模型（打开设置页时另起一个 `--mode rpc --no-session --no-extensions --no-tools …` 的 pi 问一次），和起名进程能用的一致。
  - 导出文件夹：没选过时显示 `Not set`，只有 `Choose folder`；选过后多一个 `Open`（在资源管理器里打开）。不能设在 pi 的配置目录里（那里的 `.md` 会改变 pi 的行为）。
- 终端和改动面板是右侧的卡片，两个都开时改动在上、终端在下，左边缘可拖宽；打开时标题栏按钮是蓝底。快捷键 Ctrl+`（终端）、Ctrl+Shift+D（改动）。
- 终端：每个项目文件夹一个，Windows 上用 PowerShell 7，没装就用系统自带的。收起面板不结束 shell。
- 改动面板：列出和上次提交的差异（含未跟踪文件），工具调用结束、终端输出停下、窗口重新拿到焦点时自动刷新。

## 自动起标题

新会话按第一条消息自动起名。不写 pi 扩展，另起一个一次性的 pi，向当前模型问一次；设置里可以另指定起名模型。指定的模型用不了时和别的失败一样，不回头用会话的模型。

- 只管本次新建、还没名字的会话；打开或恢复的旧会话不动。
- 第一条真正交给模型的消息触发（`prompt` 返回 `handled` 的命令不算）。素材是输入原文的前 2000 字；只发图片不起。
- 不阻塞对话。写名字前确认进程里还是原来那个会话、且仍没有名字，然后发 `set_session_name`。
- 失败、超时（30 秒）、会话已删或进程已关：丢弃，界面不提示，`pincers.log` 记一行。起名中不算会话在忙；退出应用时结束没跑完的起名进程。
- 起名进程：`node`、`cli.js`、环境变量同会话进程，工作目录是 Pincers 的数据目录，参数 `-p --no-session --no-extensions --no-tools --no-context-files --no-skills --no-prompt-templates --no-approve --thinking off --provider … --model … --system-prompt <起名指令> --append-system-prompt ""`。消息包在 `<first_message>` 标签里走 stdin。
  - `--no-tools` 不能省：没有它，子进程能跑命令、改文件。
  - `--append-system-prompt ""` 不能省：没有它，用户的 `APPEND_SYSTEM.md` 会混进请求。
- 结果：去掉 `<think>…</think>`，取第一个非空行，去引号和 Markdown 符号；退出码非 0、结果为空或超过 80 字符就丢弃。
- 扩展注册的模型服务在起名进程里看不到，进程报错退出，静默放弃。
- 起名逻辑在 `src/main/naming.ts`（不依赖 Electron）。集成测试断言起名请求不带工具、不带用户的指令文件，升级内置 pi 时靠它兜底。

## 任务提醒

只在用户没看着那个会话时弹（窗口不在前台或最小化，或屏幕上是别的会话；弹出那一刻判断）。窗口不在前台时任务栏图标同时闪，窗口拿到焦点后停。

| 情况 | 正文 |
|---|---|
| 一轮（第一个 `agent_start` 到 `agent_settled`）满 60 秒后结束 | `Done after 1m 5s` |
| 同上，最后一条回复出错 | `Stopped with an error after …` |
| 同上，被中止但不是用户按的 Stop（扩展 `ctx.abort()`，比如超预算） | `Aborted after …` |
| 扩展弹窗 10 秒没人回答（回答了或弹窗消失就撤掉通知） | `Waiting for your answer` |
| 运行中 pi 意外退出（不满 60 秒也提醒） | `Stopped with an error after …` |

- 用户自己按 Stop 的不提醒。60 秒和 10 秒先写死。
- 标题是会话名（只用真正起过的名字，包括自动起的），否则文件夹名，家目录写 `~`。正文只有结果和用时，不带消息、命令、文件内容。
- 点通知：恢复窗口，切到那个会话。Pincers 关掉以后点通知中心里的旧通知，启动后按会话文件打开它。
- 不为任何扩展做特殊处理（不设环境变量）；自己会弹通知的扩展由扩展那边让位。
- Windows 上为了让点击生效，Electron 会给开始菜单里 Pincers 的快捷方式写上通知用的 ID，并写注册表 `HKCU\Software\Classes\CLSID\{A220A55E-74FD-4ADF-9515-2AF6D7199A10}`（卸载不删，无害）。从源码跑的开发版用另一个应用 ID（`….dev`），不抢安装版的通知。
- 通知发不出去时往数据目录的 `pincers.log` 记一行。
- 判断在 `src/main/reminders.ts`（不依赖 Electron），系统通知和闪烁在 `src/main/notifier.ts`。

## 技术栈

Electron + React + TypeScript + Vite + Tailwind CSS。构建用 electron-vite，打包用 electron-builder，Markdown 用 react-markdown + Shiki。终端用 xterm.js 和 node-pty。SQLite 和原生插件到用得上时再引入。

- 安装包内置固定版本的 pi（当前 1.12.0）和单独的 `node.exe`（Node 24）。不用 Electron 自带的 Node：`utilityProcess` 接不了 stdin；`ELECTRON_RUN_AS_NODE` 会传进 agent 跑的命令里，清掉它又会让扩展起的 pi 子进程出错。
- pi 放在 asar 外面，外部的 Node 读不了 asar。
- 启动子进程设 `windowsHide`。
- 终端里装的 pi 是另一份，两者共用 `~/.pi/agent`。

## 测试

- 单元测试：JSONL 分帧、事件翻译、界面状态、信任判断、提醒规则、标题清理、设置项。
- 集成测试：内置 pi 加 Pincers 自己的模拟模型（`test/mock-model.ts`），不需要任何密钥。
- 端到端：Playwright 驱动 Electron。
- Windows CI（GitHub Actions）：以上全部，加上打安装包、从带中文的路径启动打包后的程序。CI 把界面截图（只有模拟数据）推到 `ci-shots` 分支，每次覆盖。

## 里程碑

- M0 规格和界面稿
- M1 单会话：流式输出、工具卡片、确认弹窗、插话和停止、图片粘贴、`/` 菜单；能打出安装包，Windows CI 通过
- M2 会话列表（含读历史）、模型和思考等级、空闲进程回收
- M3 diff 面板和终端
- M4 发布：代码签名（开源项目可申请 SignPath Foundation 的免费签名；没签名的安装包会被 SmartScreen 拦）、自动更新

## 许可证

MIT。

## 未定

- 公开发布前复查一次重名。
