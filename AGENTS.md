# Aurora 项目指令

> **分级**：L0 指令（仓级权威 · agent 每轮必读）｜**真源**：本文件（仓根）
> **全局规则**：`dev: agent/pi/AGENTS.md`（7 个 agent 共用）｜**文档纪律**：`dev: docs/doc-discipline.md`（全局主本）
> **状态**：现行｜**更新**：2026-12-13
> 路径约定：`ws:` = 本仓根；`dev:` = 全局 AGENTS.md「环境基线」定义的工作区根。本文件只留判据与指针，事实细节回 `docs/`。
> **文档体系**：本仓 `docs/` 35 篇 md = **自研 33 + 上游 1 + 总索引 1**；总索引 = `docs/README.md`（三分表：现行 / archive / 上游）。
> 新增 / 改名 / 迁移文档 → 同批更新本文件与 `docs/README.md`；无 pointer 触达 = 不存在。
> **上游文档不改**；已登记的 fork 分歧见 `docs/adr/0001-upstream-doc-fork-divergence.md`（`API.md` · `README.md`）。

Aurora 是「网页端 → OpenAI 兼容 API」网关(Go):对外暴露 `/v1/chat/completions` 与 `/v1/responses` 两个表面。ChatGPT 网页逆向是默认兜底路径(不注册为 provider,实现在 `internal/handler/`);其余各家(DeepSeek/GLM/Kimi/Grok/Gemini/Claude/Hunyuan/MiniMax/Mimo/豆包/千问)实现 Provider 接口(`internal/provider/provider.go`),在 `internal/handler/router.go` 按 token 池非空条件注册。

## 命令

- 构建 `go build -o aurora .`;测试 `go test ./...`(文件名含 `_live` 的用例由 `DS_TEST_TOKEN` 等环境变量守卫,缺省自动跳过)
- NAS 一键部署:`bash scripts/deploy_nas.sh`

## 分支与同步

- **主干 = `local-toolfix`**（origin 默认分支）：开发、构建、部署都以它为准；镜像 tag 仍是 `aurora:local-toolfix`（分支不改名）。
- **`main` = 上游镜像**：跟踪 `aurora-develop/aurora` 的 main，只做上游同步、不承载自有开发。同步走 `main` 上 `git fetch upstream && git merge --ff-only upstream/main`，再 `git merge main` 回 `local-toolfix`。
- feature 分支短命：做完 fast-forward 并入主干后即删除，不长期叠加（2026-10-26 已并入 `arch-hardening`、`arch-deepening-phase2` 并删除）。

## 目录地图

| 路径 | 职责 |
|---|---|
| `internal/handler/` | 两表面入口 + provider 分发 + ChatGPT 兜底 + toolCallingRetry |
| `internal/provider/` | Provider 接口/Registry + 各家 chat/coding 变体路由 |
| `internal/<x>web/` | 各家网页逆向协议客户端(deepseekweb/glmweb/kimiweb/grokweb…) |
| `conversion/` | OpenAI ↔ 上游格式转换;工具调用 system prompt 注入 |
| `internal/toolcall/` | `<tool_call>` 文本协议流式解析(parser/recover/fence/tags) |
| `internal/accounts/` | 账号池、TLS 指纹、能力控制 |
| `typings/official/` | Responses API 请求/响应/事件类型 |

## 任务入口

- **改 handler / 加 provider / 动工具调用** — 先读 `docs/ARCHITECTURE.md`(Provider 接口、chat/coding 变体约定、接线点一览、历史教训)。
- **动某家上游协议** — 读对应 `docs/<X>.md`(DEEPSEEK/GLM/GROK/GEMINI/KIMI/DOUBAO/QIANWEN/MINIMAX/MIMO/MEDIA…;`docs/CLAUDE.md` 是 claude.ai 协议文档,非 agent 指令)。
- **逆向新站或更新失效协议** — 走下方 CDP 抓取。
- **凭证失效 / 保活 / 重抓** — `docs/CREDENTIALS.md`(各家有效期与保活分级总表)。
- **部署 / 发版** — `docs/NAS_DEPLOYMENT.md`(WSL 侧 `docker build` → `save/load` 推 NAS,NAS 只 `compose up`;NAS 映射 65432→8080)
- **coding 封存**(2026-09-02) — 全部 `-coding` 变体冻结不删除,总开关 `CODING_ENABLED`(默认 false);aurora 仅作对话用途,结论与恢复方法见 `docs/CHATGPT_TOOL_BRIDGE.md`。

## 测试纪律（防风控）

- **live 测试 = 消耗真实账号的真人化操作**：模拟真人节奏（单发、间隔 ≥2s），优先复用已有会话/登录态；**批量脚本压测、循环连发、并发轰炸一律禁止**，这类机器化请求是封号主因。
- **非必要不打上游**：本地可验证的逻辑（parser/conversion/单元测试）不碰真实凭证；确需 live 验证时单条验证即止，不复跑、不重放。
- **可自动化≠该自动化**：涉及真实账号的操作（live test、抓包、保活脚本）能手工单次完成就手工单次，减少自动化痕迹（固定间隔、均匀节奏、无停顿连发都是风控特征）。

## 凭证红线

- 真实凭证只在 `.runtime/tokens/`、`tokens/*.json`:这些值不进 git、不进聊天记录。
- 网页逆向有结构性封号风险:账号池只用可丢弃小号,主号不入池,并发控制在 ≈账号数/2。
- `.gitignore` 排除 `*.json`/`*.txt`/`*.py`/`*.js`/`*.html` 与 `.runtime/`/`_scratch/`：token 与产物改动只存本地；**docs 顶层 md 自 2026-09-08 起入库**（双机同步，新增文档直接写、commit 自带）；**`docs/archive/` 自 2026-12-13 起同样入库**（L4 历史，只增不改）。

## 浏览器抓取 / CDP(scripts/cdp/,零依赖)

- 方法论入口:`docs/CDP_BROWSER_DEBUG.md`(三通道全景+资产地图);登录态复用是过强风控站的关键,裸 curl 会被 zse-ck WAF / 登录墙 / 接口风控拦截。
- 本目录 37 个脚本的分类索引(核心桥/抓取引导/一次性实验)见 `scripts/cdp/README.md`;抓取产物一律落 `_scratch/`,勿放脚本目录。
- Chrome for Testing 启停:`bash scripts/cdp/start-chrome-cdp.sh {start|stop|status}`;通用抓取:`node scripts/cdp/cdp-drive.mjs <url> [--out f.txt]`;各站协议抓包:`node scripts/cdp/capture-<site>.mjs`(抓 /api/ 请求)。
- 抓取统一在 **Windows 侧**跑(`D:\PortableApps\_tools\node-v26.14.0-win-x64\node.exe`,2026-12-13 家庭机实机核验;该路径**随机器而异**,换机先 `where node` / 查 `dev: docs/dual-pc/win11-ltsc2024安装与设置.md`):WSL NAT 下 `127.0.0.1` 不可达 Windows 回环端口(Chrome 强制绑回环)。
- 关闭浏览器走优雅路径(graceful-close),强杀会损坏 profile 登录态。

## Agent skills

### Issue tracker

Issues are local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `GLOSSARY.md` at repo root + `docs/adr/`. See `docs/agents/domain.md`.
