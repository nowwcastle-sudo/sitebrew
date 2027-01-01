[English](README.md) · [한국어](README.ko.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [日本語](README.ja.md)

# Sitebrew

**回答几个问题，得到三个完成的网站，留下你喜欢的那一个。**

Sitebrew 是适用于 Claude Code、Codex 和 Antigravity 的 AI 原生网站工作室插件。你用平常的话描述想要的网站，它会做出三个不同的候选，在 `<100ms` 内自动修复布局与标题缺陷，在浏览器中通过 Sitebrew Studio 并排比较与标注修改，并把 Next.js + shadcn/ui 代码（含低于 100ms 的 `out/` 静态导出快速路径）编译进你自己的文件夹。不需要写代码，开始时也不需要 API 密钥。可从包括 Cloudflare Workers Static Assets（`wrangler.jsonc`）在内的八个部署目标中选择其一，并将网站交给 `optbrew` 检查搜索与 AI 回答引擎的可发现性。

当前版本 `v2.2.1` · MIT-NC 许可证 · Windows、macOS 和 Linux

## 配方展示

| 政务服务 | 证据笔记 | 插画品牌 |
| --- | --- | --- |
| ![政务服务](docs/assets/showcase-1.png) | ![证据笔记](docs/assets/showcase-2.png) | ![插画品牌](docs/assets/showcase-3.png) |

上面三个示例使用虚构的韩语内容。Sitebrew 可以制作韩语或英语网站。

## 为什么用 Sitebrew

- **三个真实的选项，而不是一次猜测。** 不必一遍遍改写同一个提示，而是把三个完成的候选并排比较。
- **属于你的代码。** 结果是放在你文件夹里的 Next.js 和 shadcn/ui 项目。没有托管的搭建器，也不会被绑定。
- **不编造内容。** 你没有提供的事实（例如电话号码）会留作有标记的空白。法律页面在检查之前一直带有标记。
- **没有密钥也能用。** 没有密钥时，网站以预览模式生成。可选的密钥会加入真实照片、经过检查的法律页面和预览链接。
- **10 种网站。** 品牌、本地商家、网店、商品详情、活动或候补页面、作品集、公共机构、SaaS、移动应用（PWA）和管理后台，可用韩语或英语。
- **动效和 3D。** 首屏可以带动效，3D 物体首屏从一张图片开始（图片 → 3D 模型）。没有相应工具时，先退回 2.5D 图片，再退回海报。
- **需要时还有后端。** 需要注册、支付、邮件或分析功能时，可在 Node.js `>=24.13.0` 上通过 `compile` 接入 Launch Add-on。

## 工作原理

1. **提问。** `/sitebrew:new` 询问名称、受众、联系方式和氛围。不知道的可以跳过。
2. **生成。** 工厂把经过测试的部件（区块、样式轴、配方和原型）组合成三个候选。每个候选都要通过布局、无障碍和文案的质量关卡。
3. **挑选。** 看板把三个候选并排展示，由你选一个。
4. **修改。** `/sitebrew:revise` 修改一个区块、颜色、字体、动效或一段文案。
5. **交付。** `/sitebrew:deliver` 把选中的网站复制到你的文件夹，并附上发布前要填写的清单。

## 安装

### 需要什么

最短的路径是插件（下面的第 1 种）。它需要 Claude Code 或 Codex，以及 Node >=22.12.0，不需要 API 密钥。安装程序同样可在 Node >=22.12.0 上运行。下表列出完整套件和 Windows 安装程序所需的内容。

| 项目 | 版本 | 必需 | 在 Windows 上安装 |
|---|---|---|---|
| Claude Code 或 Codex | 最新 | 二选一 | `winget install Anthropic.ClaudeCode` / `winget install OpenAI.Codex` |
| Node | >=24.13.0 推荐，>=22.12.0 最低 | 是 | `winget install OpenJS.NodeJS.LTS` |
| npm | >=11.6.2 | 是 | 随 Node 一起安装 |
| Git | 最新 | 是 | `winget install Git.Git` |
| Chrome | 最新 | 否 | `winget install Google.Chrome` |

插件无需克隆仓库即可启动 `sitebrew@2.2.1` MCP 运行时。完整套件推荐使用 Node >=24.13.0，服务器输出和 Launch Add-on 则必须使用。请以普通用户身份运行 PowerShell 安装程序。

### 五种方式任选其一

| 方式 | 适用情况 |
|---|---|
| 1. 插件 | 推荐。想先在 Claude Code 或 Codex 中试用 Sitebrew |
| 2. AI 代理 | 想让 Claude Code 或 Codex 替你安装 |
| 3. npm | 已经有 Node |
| 4. npx | 已经有 Node，并且习惯用 npx |
| 5. PowerShell | 想用一行命令，同时检查 Node 和 Git |

插件方式通过 npm 启动运行时。npm、npx 和 PowerShell 安装程序还会把完整套件下载到 `sitebrew` 文件夹。AI 代理可以引导你使用任一方式。

#### 1. 插件

在 Claude Code 中：

```text
/plugin marketplace add nowwcastle-sudo/sitebrew#v2.2.1
/plugin install sitebrew@sitebrew
```

在 Codex 中：

```powershell
codex plugin marketplace add nowwcastle-sudo/sitebrew --ref v2.2.1
codex plugin add sitebrew@sitebrew
```

#### 2. AI 代理

把下面的文字粘贴到 Claude Code 或 Codex。代理会按照为代理编写的分步指南 [AGENT_INSTALL.md](AGENT_INSTALL.md) 进行安装。

```text
Install Sitebrew for me. Read https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/main/AGENT_INSTALL.md and follow it step by step. Ask me before you install any program, and ask me which agent to use. At the end, show me the last lines of the installer output.
```

如果安装中途停止，退出码和处理方法在 [AGENT_INSTALL.md](AGENT_INSTALL.md) 中。

#### 3. npm

```powershell
npm create sitebrew@2.2.1 sitebrew
```

#### 4. npx

```powershell
npx create-sitebrew@2.2.1 sitebrew
```

两者的选项相同：`--dry-run` 只显示计划，不做任何改动；`--yes` 对所有问题回答“是”；`--tool` 从 `claude`、`codex`、`both` 中选择。

#### 5. PowerShell

```powershell
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
```

不安装任何东西、只看会做什么：

```powershell
$env:SITEBREW_WHATIF = '1'
$env:SITEBREW_COMMIT = '86a9320a5bc9eb7043ce079629f945b8cc0d6b8c'; irm https://raw.githubusercontent.com/nowwcastle-sudo/sitebrew/86a9320a5bc9eb7043ce079629f945b8cc0d6b8c/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT
Remove-Item Env:SITEBREW_WHATIF
```

## 做第一个网站

在一个空文件夹中打开 Claude Code，然后运行：

```text
/sitebrew:new
```

`/sitebrew:new` 会检查运行环境，并在方案就绪后打开 Studio。用 `/sitebrew:revise` 修改，用 `/sitebrew:deliver` 编译和部署。在 Codex 中，请求使用 sitebrew new 技能。参见[插件说明](plugins/sitebrew/README.md)。

## 面向开发者

仓库包含三个核心目录：`packages/sitebrew/` 中的 MCP 运行时与编译器、`packages/create-sitebrew/` 中的安装器，以及 `plugins/sitebrew/` 中的 Claude Code 与 Codex 插件。设计与配方源文件位于 `registry/factory/` 和 `references/`，通过 `npm run sync:assets` 同步到 `packages/sitebrew/assets/`。

```bash
git clone https://github.com/nowwcastle-sudo/sitebrew.git
cd sitebrew
npm test
```

提交拉取请求前请运行以下检查：

```bash
npm run check:assets
npm run plugin:test
npm run version:check
node --test ci/*.test.mjs
```

仓库结构见 [CLAUDE.md](CLAUDE.md)，贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 参与贡献

欢迎贡献：错误报告、想法、新的配方或区块，以及翻译。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)，它很短。

## 许可证

MIT 非商业许可证（`MIT-NC`）。个人、教育、研究及非商业用途免费；商业使用、付费托管或商业再分发需事先获得书面许可。见 [LICENSE](LICENSE) 和 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 发布记录

| 标签 | 日期 | 变更 | 记录 |
|---|---|---|---|
| `v2.2.1` | 2027-01-01 | 低于 100ms 的静态导出快速路径（`out/`）、Cloudflare Workers Static Assets 部署目标（`wrangler.jsonc`）、`<100ms` 设计候选自动修复与 `.sitebrew/qa-lessons.jsonl` 闭环学习及两行 `craft_remediation`、三宿主（Antigravity、Claude Code、Codex Windows PowerShell）生命周期钩子，以及高密度 AI 原生参考指南。 | — |
| `v2.1.0` | 2026-12-28 | 智能体现在可以用普通文件设计整页,或交出一个普通网站由 Sitebrew 接收。Sitebrew 绑定您提供的事实,在真实浏览器中检查页面,并等您确认设计师新增的句子。新的发布检查:首页要有联系方式和营业时间;护理和专业服务的联系表单需要同意框和“这不是预约”的说明;已连接的表单需要隐私政策页面。`compile` 现在会询问您选了哪个候选。新增:KakaoTalk 和 Naver 按钮、地图链接和经营者信息;仅用事实生成的 LocalBusiness 数据和所有权验证标签;删除照片中的位置信息;字体由您的网站自身提供。安装器、插件和静态站点可在 Node.js 22.12 上运行(服务器输出和 Launch Add-on 需要 24.13)。在由 AI 评审的 72 对盲测中(对照:使用 frontend-design 技能的 Claude),高风险的编造说法为 7 对 120(最后几项修复之前的版本);外观没有明显胜出。 | — |
| `v2.0.1` | 2026-12-27 | 每个版本只需通过 npm 安装一次，此后由 Node 直接启动 MCP。各个应用独立管理会话。 | — |
| `v2.0.0` | 2026-12-09 | 六类首屏共 22 种纯 AST 布局。每套配方都有符合 WCAG AA 的浅色和深色配色，可即时切换。Studio 精简为五个控件，编辑浮窗紧贴所选元素。缺失图片明确留空，密钥设置对话框让密钥远离聊天。扩展了真实浏览器 DOM 和韩文排版检查，更新了精简技能，并支持 Gemini、OpenAI 和 xAI 密钥。 | — |
| `v1.0.0` | 2026-12-08 | 新增 Windows、macOS 和 Linux 上无需克隆仓库的 `sitebrew` MCP 运行时、Sitebrew Studio、七个部署目标、三项技能和 `optbrew` 交接。安装程序固定到不可变的提交并验证套件摘要，限制凭据传递范围，新增三张配方截图。 | — |
| `v0.2.9` | 2026-11-27 | 新增仅供测试的 Toss Payments 订阅组装和模拟付款流程；尚不支持生产付款，也未完成官方测试商店验证。 | — |
| `v0.2.8` | 2026-11-24 | 维护版本。依赖：仓库根目录、启动套件、模板和生成物升级到 next 16.4.6（安全修复版），另有 7 项 npm 小版本和补丁更新 · web-factory：商品列表（网格卡片、排行列表）的价格跟随页面的区域设置 · 新增 palette-lib 函数测试 · CI 修复：e2e-admin 种子 preload 可在 Windows 上运行，gitleaks 树检查保持 LF · v0.2.7 行为变更的说明改为实际条件 | — |
| `v0.2.7` | 2026-11-13 | 安全版本（daybreak 审查）。web-factory：子进程不再收到机密环境变量 · npm、npx 和 vercel 以可信绝对路径、不经 shell 运行 · 检查本地文件路径（网络路径、链接、越界） · 注册表依赖固定为锁文件中的确切版本 · 外部下载按主机、大小和重定向限制 · 修复预览隧道启动竞争，QA 服务器只绑定本机 · 标志和网站图标 SVG 按允许列表检查 · 表单幂等键传到端口 · 标志关卡拒绝隐藏或透明的标志，品牌色检查不再计入被图片覆盖的颜色。启动套件：新闻通讯确认改用 POST · 退款与发货竞争 · 挽留优惠只能使用一次 · 上传地址不能重复使用 · 请求正文只读到上限 · 每个账户的推送订阅有上限 · 注册响应不再透露邮箱是否已注册 — **行为变更：只有同时配置 `verifyEmail` 和 `existingAccount` 邮件发送器时，注册默认使用 conceal，新账户在验证邮箱前不能登录（可用 `signUpEnumeration: "reveal"` 关闭）**。安装：PowerShell 命令可以固定发布提交，被移动的标签会被拒绝。依赖：next 16.4.5, hono 4.13.16 | — |
| `v0.2.6` | 2026-11-06 | 功能版本：三个候选可作为真实网站并排对比（`npm run board:direction -- <run> --serve`） · 简报中的标志出现在三个候选的页头，没有标志时提供 6 个草案 · 可选的示例信息（`--sample-facts`）——每页显示示例横幅，在换成真实答案之前 `deliver` 会停止 · 品牌的第一个颜色成为主色 · 通过材质族、距离规则和可选的定位问题让候选之间差异更大 · 收尾评审循环 · 页头标志与品牌色曝光的新检查 · 插件技能 `new`、`deliver`、`revise` 已更新 · web-factory v0.0.16 + launch-factory v0.2.2（内部版本） | — |
| `v0.2.5` | 2026-11-02 | 补丁版本：管理表格遵循界面语言与时区（`data-table` 区块的日期、数字、排序与筛选项） · 启动套件模板副本同步更新 · 依赖包更新（@hono/node-server 2.1.3、systeminformation 5.33.16、posthog-js 1.438.21、posthog-node 5.57.2、lucide-react 1.59.0、react-resizable-panels 4.14.8、playwright 1.64.1 与 @axe-core/playwright 4.14.0、pglite 0.5.11 与 pglite-tools 0.4.11、typescript-eslint 8.72.0） · 其余套件与插件技能不变 · web-factory v0.0.16 + launch-factory v0.2.2（内部版本） | — |
| `v0.2.4` | 2026-10-26 | 补丁版本：仅更新依赖包 · react 与 react-dom 19.3.1 · @base-ui/react 1.9.0 · @tabler/icons-react 3.49.0 · react-resizable-panels 4.14.6 · drizzle-orm 0.45.4 · posthog-js 1.438.12 与 posthog-node 5.55.2 · resend 6.32.1 · react-day-picker 10.0.2 · 套件与插件技能不变 · web-factory v0.0.16 + launch-factory v0.2.2（内部版本） | — |
| `v0.2.3` | 2026-10-26 | 补丁版本：重做插件的八个技能，分流说明与退出码表更清晰 · 每条规则只放在一处 · 安装技能增加缺少 Node.js 时的处理路径 · 安装指南加入精确的发布标签检查和适用于 Windows 的 npm 用法 · 浏览器检查与套件读取的位置一致 · new 的交接更安全 · deliver 增加更多跳过原因 · web-factory v0.0.16 + launch-factory v0.2.2（内部版本）| — |
| `v0.2.2` | 2026-10-25 | 技能审查修复：doctor 技能不再自行安装，改为交给安装技能 · deliver 区分 Vercel 预览链接与临时公开地址 · revise 增加统一的退出码表，runbook 按章节读取章节文件，new 把构建时间标为单次测量 · 插件指南列出安装技能与运行手册技能 · QA 页面不再显示真人姓名 · web-factory v0.0.16 + launch-factory v0.2.2（内部版本） | — |
| `v0.2.1` | 2026-10-25 | 补丁版本：shadcn 4.22.1 集中在一处精确固定（消除嵌套 zod 公告）· 广告落地页默认 noindex · 商品列表输出 ItemList、活动落地页输出 Event 结构化数据 · 分享图显示品牌标志 · 活动落地页简报会询问日期和地点 · 添加配方的检查直接遵循指南文档 · web-factory v0.0.16 + launch-factory v0.2.2（内部版本）| — |
| `v0.2.0` | 2026-10-24 | 无需密钥即可在 mock 模式下运行的后端模块（商店与韩国支付、预约、通知与推送、评价、搜索、存储、通讯、我的请求、管理端） · 通过 Cloudflare 临时隧道生成的可分享预览链接 · 决定使用站点之后才会出现的站点主人指南与运行手册 · 技能现在能判断自己处于聊天机器人还是代理环境，并新增可补装缺失工具的安装技能 · web-factory v0.0.14 + launch-factory v0.2.0（内部版本） | — |
| `v0.1.2` | 2026-10-16 | 应对插件目录审核：doctor 从 compat.json 读取克隆地址、插件 README 列出网络调用、发布指南加入 GitHub 发布步骤、launch 工具包 lucide-react 1.53.0 | — |
| `v0.1.1` | 2026-10-15 | 为 Claude 插件目录做好准备：换行规则不再作用于 `plugins/sitebrew`、插件图标、更清楚的 doctor 提示、五种安装方式、AGENT_INSTALL.md 和 CONTRIBUTING.md | — |
| `v0.1.0` | 2026-10-15 | 首次公开发布 · web-factory v0.0.13 + launch-factory v0.1.2（内部版本） | — |
