# Aurora 项目指令

> **分级**：L0 指令（仓级权威 · agent 每轮必读）｜**更新**：2026-12-15
> **全局规则**：`dev: agent/pi/AGENTS.md`｜**文档纪律主本**：`dev: docs/doc-discipline.md`
> 路径前缀：`ws:` = 本仓根｜`dev:` / `repos:` 见全局 AGENTS.md「环境基线」

## 1. 是什么

Aurora 是「网页端 → OpenAI 兼容 API」网关（Go）：对外暴露 `/v1/chat/completions` 与 `/v1/responses` 两个表面。ChatGPT 网页逆向是默认兜底路径；其余各家实现 Provider 接口，在 `internal/handler/router.go` 按 token 池非空条件注册。全量架构见 `docs/ARCHITECTURE.md`。

## 2. 命令 / 门禁

- 构建 `go build -o aurora .`；测试 `go test ./...`（文件名含 `_live` 的用例由 `DS_TEST_TOKEN` 等环境变量守卫，缺省自动跳过）。
- NAS 一键部署：`bash scripts/deploy_nas.sh`。
- 文档门禁：`bash scripts/run-doc-checks.sh`；三区门禁：`bash /mnt/d/_work/repos/dual-pc-infra/check/doc-consistency-check.wsl.sh`。
- 文档索引：`docs/README.md`（三分表：现行 / archive / 上游）；**上游文档不改**，fork 分歧见 `docs/adr/0001-upstream-doc-fork-divergence.md`（`API.md` · `README.md`）；新增 / 改名 / 迁移文档同批更新索引。

## 3. 分支与同步

- **主干 = `local-toolfix`**（origin 默认分支）：开发、构建、部署都以它为准；镜像 tag 仍是 `aurora:local-toolfix`。
- **`main` = 上游镜像**：跟踪 `aurora-develop/aurora` 的 main，只做上游同步、不承载自有开发；同步走 `main` 上 `git fetch upstream && git merge --ff-only upstream/main`，再 `git merge main` 回 `local-toolfix`。
- feature 分支短命：做完 fast-forward 并入主干后即删除。

## 4. 任务入口

- 改 handler / 加 provider / 动工具调用 → `docs/ARCHITECTURE.md`（Provider 接口、chat/coding 变体约定、接线点、历史教训）。
- 动某家上游协议 → `docs/<X>.md`（`docs/CLAUDE.md` 是 claude.ai 协议文档，非 agent 指令）。
- 逆向新站或更新失效协议 → `docs/CDP_BROWSER_DEBUG.md`。
- 凭证失效 / 保活 / 重抓 → `docs/CREDENTIALS.md`。
- 部署 / 发版 → `docs/NAS_DEPLOYMENT.md`。
- coding 封存 → `docs/CHATGPT_TOOL_BRIDGE.md`。

## 5. 测试纪律（防风控）

- **live 测试 = 消耗真实账号的真人化操作**：模拟真人节奏（单发、间隔 ≥2s），优先复用已有会话/登录态；**批量脚本压测、循环连发、并发轰炸一律禁止**。
- **非必要不打上游**：本地可验证的逻辑不碰真实凭证；确需 live 验证时单条验证即止，不复跑、不重放。
- **可自动化≠该自动化**：涉及真实账号的操作能手工单次完成就手工单次。

## 6. 凭证红线

- 真实凭证只在 `.runtime/` 下 tokens 目录、`tokens/*.json`（gitignored）：不进 git、不进聊天记录。
- 网页逆向有结构性封号风险：账号池只用可丢弃小号，主号不入池，并发控制在 ≈账号数/2。
- `.gitignore` 排除 `*.json`/`*.txt`/`*.py`/`*.js`/`*.html` 与 `.runtime/`/`_scratch/`：token 与产物改动只存本地；docs 顶层 md 与 `docs/archive/` 入库（L4 只增不改）。

## 7. 浏览器抓取 / CDP（`scripts/cdp/`，零依赖）

- 方法论入口：`docs/CDP_BROWSER_DEBUG.md`；本目录脚本分类索引见 `scripts/cdp/README.md`；抓取产物一律落 `_scratch/`。
- Chrome for Testing 启停：`bash scripts/cdp/start-chrome-cdp.sh {start|stop|status}`；通用抓取：`node scripts/cdp/cdp-drive.mjs <url> [--out f.txt]`。
- 抓取统一在 **Windows 侧**跑（`node.exe` 路径随机器而异，换机先 `where node` / 查 `dev: docs/dual-pc/win11-ltsc2024安装与设置.md`）：WSL NAT 下 `127.0.0.1` 不可达 Windows 回环端口。
- 关闭浏览器走优雅路径（graceful-close），强杀会损坏 profile 登录态。

## 8. Agent skills

- Issue tracker：`.scratch/<feature>/`，规则见 `docs/agents/issue-tracker.md`。
- Domain docs：`GLOSSARY.md` + `docs/adr/`，规则见 `docs/agents/domain.md`。
