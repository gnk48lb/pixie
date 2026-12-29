# Pincers

给 [pi](https://pi.dev) 编程 agent 做的 Windows 桌面界面。开发中，还没有发布版本；想试用可以从 CI 的运行记录里下载 `pincers-setup`（未签名）。

Pincers 只读取 pi 的配置，自己不修改它。规格见 [docs/SPEC.md](docs/SPEC.md)，现状见 [docs/STATE.md](docs/STATE.md)。

非官方项目，与 pi、Earendil、Anthropic 均无关联。MIT 许可证。

*An unofficial Windows desktop UI for the pi coding agent. In development; no release yet.*

## 开发

需要 Node 24（pi 要求 22.19 以上）。Windows 上还需要 Git for Windows。

```bash
npm ci
npx install-electron   # 下载 Electron 运行时，首次需要
npm run dev            # 开发模式
npm test               # 单元测试和集成测试（模拟模型，不需要密钥）
npm run e2e            # 构建后用 Playwright 驱动界面
npm run dist           # 在 Windows 上打安装包（要用 Node 24，它会随包分发）
```

开发模式和打包后的程序都读你自己的 `~/.pi/agent`；测试用临时目录。
