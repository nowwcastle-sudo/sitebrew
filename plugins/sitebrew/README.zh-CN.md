# Sitebrew

通过 简短的 对话，生成 三个 网站 方案。Claude Code 和 Codex 插件 会启动 版本固定的 Sitebrew MCP 运行时。准备 Node.js 22.12 或 更高版本，选择 本地 项目 文件夹，即可 在 浏览器的 本地 Studio 中 比较 方案。无需 克隆 仓库。

使用 **new** 创建 方案，用 **revise** 处理 Studio 标注 或 恢复 旧版本，再用 **deliver** 生成 可自行 管理的 Next.js 源代码。部署前请 确认 目标平台、可见范围 和 产物 哈希。服务器 输出 需要 Node.js 24.13 或 更高版本。

插件用 npm 为每个版本准备一次运行环境，之后直接用 Node 启动。每个应用管理自己的进程，禁用插件后不再启动。手动启动 MCP 服务时可使用以下命令。

```sh
npx -y sitebrew@2.0.1 mcp
```
