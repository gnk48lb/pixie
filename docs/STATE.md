# 现状（2026-12-27）

- 阶段：M1 代码写完，在 PR 里待审。单会话界面、pi RPC 后端、Windows 安装包、CI 都有了。
- 验证：Linux 和 Windows 的 CI 都通过（单元、集成、端到端）。Windows 上还打出安装包，装到带中文的目录后再跑一遍端到端。安装包在 CI 运行页面的 `pixie-setup` 附件里（保留 14 天），界面截图在 `ci-shots` 分支。
- Windows 上写端到端测试注意：传给 Electron 的路径末尾不能带反斜杠（Playwright 的引号处理有问题）。
- 还没验证：在真实的 Windows 机器上配真实模型用过。
- 会话列表、模型和思考等级切换、改动面板、终端、设置页都还没做（M2、M3）。界面稿在 `design/`，里面有这些部分。
- pinew 侧：给 `bash` 加 `description` 参数的事由 pinew 那边做；任务清单工具先不加。pixie 不依赖它们。
- 发布前要补（M4）：代码签名（现在的安装包会被 SmartScreen 拦）、第三方许可证清单、项目名再查一遍。
- 下一步：M2。读历史要改用 `get_entries`：M1 的崩溃恢复用的是 `get_messages`，压缩过的会话恢复后看不到压缩前的消息。
