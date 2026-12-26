# 给 pinew 的任务：bash 工具带一句话说明

pixie 用工具参数里的 `description` 当工具调用的标题。pi 自带的 `bash` 只有 `command` 和 `timeout`，需要在 [pinew](https://github.com/gnk48lb/pinew) 里加一个扩展：同名覆盖内置 `bash`，多一个**可选**的 `description`。`read` / `edit` / `write` 本身带文件路径，不用动。

代价很小：每条命令模型多写一句话。

## 实测过的写法

```ts
import { createBashToolDefinition, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		const settings = pi.getSettings();
		const base = createBashToolDefinition(ctx.cwd, {
			shellPath: settings.shellPath,
			commandPrefix: settings.shellCommandPrefix,
		});
		pi.registerTool({
			...base,
			parameters: Type.Object({
				...base.parameters.properties,
				description: Type.Optional(
					Type.String({ description: "One short line in the user's language saying what this command does" }),
				),
			}),
			execute: (id, { description: _summary, ...params }, signal, onUpdate, execCtx) =>
				base.execute(id, params, signal, onUpdate, execCtx),
		});
	});
}
```

在 pi 1.12.0（Linux，模拟模型）上的结果：

- 模型收到的参数是 `command`（必填）、`timeout`、`description`，工具事件里带 `description`。
- `shellCommandPrefix` 仍然生效。
- pinew 的 safety-gate 照常拦下 `git push --force`。
- 默认、`--preset explore`、`/preset explore`、`--tools read,grep`、`defaultTools` 去掉 bash 这五种情况下，模型看到的工具和不装扩展时一致。
- `settings.json` 未变。

## 注意

- 要在 `session_start` 里注册。改在扩展加载时注册，`defaultTools` 里去掉了 bash 的配置会重新带上 bash（实测）。
- `createBashToolDefinition` 要传 `shellPath` 和 `shellCommandPrefix`，否则覆盖后这两个设置失效。
- 如果启用了 `powershell` 工具，用 `createPowerShellToolDefinition` 同样包一层，并且只在 Windows 上注册。
- 还没验证：原生 Windows、真实模型会不会老实填、pi 终端界面里的显示。
- 按 pinew 自己的惯例补检查，并过 Windows CI。
