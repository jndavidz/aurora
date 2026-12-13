# aurora docs/ 文档索引

> **分级**：L2 索引（本仓 `docs/` 唯一入口）｜**更新**：2026-12-13
> 分级口径见 `dev: docs/doc-discipline.md`（全局主本）。**新增 / 改名 / 迁移文档 → 同批更新本索引与仓根 `AGENTS.md`**；无 pointer 触达 = 不存在。
> 条目 = 一句话定位（≤60 字）+ 状态；细节回正文读。
> **上游文档不改**：`docs/superpowers/` 下 1 篇为上游原文（常拉取）；本地对上游根级文档的改动登记在 `docs/adr/0001-upstream-doc-fork-divergence.md`。

**取数与计数**（VERIFIED 2026-12-13）：

```bash
find docs -name '*.md' | wc -l                                   # 35 = 本索引 1 + 自研 33 + 上游 1
git -c core.quotepath=false ls-tree -r --name-only upstream/main -- docs/   # 上游仅 1 篇
```

## 1. 现行（自研）

### 1.1 架构 / 状态 / 部署

| 文档 | 定位 | 状态 |
|---|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | 多 Provider 架构：Provider 接口、chat/coding 变体、接线点、历史教训 | L1 权威 · 改 handler 前必读 |
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | 项目状态总览（ROADMAP · 可靠性 · 进展三合一，整合取代 5 份归档） | L1 权威 · 现行 |
| [NAS_DEPLOYMENT.md](NAS_DEPLOYMENT.md) | NAS 部署方案（群晖 DS416play；WSL 构建 → save/load → NAS compose up） | L1 权威 · 现行 |
| [CREDENTIALS.md](CREDENTIALS.md) | 全模型凭证有效期与保活策略总表 | L1 权威 · 失效/保活先读 |
| [MEDIA.md](MEDIA.md) | 语音 / 图像 / 识图能力与用法 | L1 权威 · 现行 |
| [CDP_BROWSER_DEBUG.md](CDP_BROWSER_DEBUG.md) | CDP 浏览器自动化全景（三通道 + 资产地图 + 抓包方法论） | L1 权威 · 逆向新站入口 |
| [CHATGPT_TOOL_BRIDGE.md](CHATGPT_TOOL_BRIDGE.md) | ChatGPT 桥通道工具透传实测与接线方案（含 coding 封存结论） | L1 权威 · coding 恢复方法在此 |

### 1.2 各家上游协议（网页逆向）

| 文档 | 定位 | 状态 |
|---|---|---|
| [DEEPSEEK.md](DEEPSEEK.md) | DeepSeek（chat.deepseek.com）网页逆向接入 | L1 权威 · 现行 |
| [GLM.md](GLM.md) | 智谱清言（chatglm.cn）网页逆向接入 | L1 权威 · 现行 |
| [KIMI.md](KIMI.md) | Kimi（www.kimi.com）网页逆向接入 | L1 权威 · 现行 |
| [GROK.md](GROK.md) | Grok（grok.com）网页逆向接入 | L1 权威 · 现行 |
| [GEMINI.md](GEMINI.md) | Gemini（gemini.google.com）网页逆向接入 | L1 权威 · 现行 |
| [CLAUDE.md](CLAUDE.md) | claude.ai 网页逆向接入（CDP 真浏览器执行通道） | L1 权威 · **非 agent 指令** |
| [DOUBAO.md](DOUBAO.md) | 豆包（www.doubao.com）网页逆向接入 | L1 权威 · 现行 |
| [QIANWEN.md](QIANWEN.md) | 千问（www.qianwen.com）网页逆向接入实测 | L1 权威 · 现行 |
| [MINIMAX.md](MINIMAX.md) | MiniMax（agent.minimaxi.com）直连通道 | L1 权威 · 现行 |
| [MIMO.md](MIMO.md) | Mimo（aistudio.xiaomimimo.com）直连通道 | L1 权威 · 现行 |
| [YUANBAO.md](YUANBAO.md) | 腾讯元宝（yuanbao.tencent.com）网页逆向接入实测 | L1 权威 · 现行 |
| [deepseek网页协议整理.md](deepseek网页协议整理.md) | chat.deepseek.com 网页接口协议整理（协议层取证） | L5 证据 · 存量中文名不追溯 |

### 1.3 方案 / 取证 / 排障

| 文档 | 定位 | 状态 |
|---|---|---|
| [MCP_INTEGRATION_2026-09-01.md](MCP_INTEGRATION_2026-09-01.md) | ChatGPT 自定义 MCP 说法核实与接入方案 | L3 计划 · **暂不执行**（用户拍板） |
| [UPSTREAM_ABSORB_AUDIT_2026-10-26.md](UPSTREAM_ABSORB_AUDIT_2026-10-26.md) | 上游吸收复核（哪些上游改动已吸收 / 未吸收） | L5 证据 · 2026-10-26 |
| [NUC_RESOURCE_ANALYSIS_2026-08-31.md](NUC_RESOURCE_ANALYSIS_2026-08-31.md) | NUC 资源占有与 LMS 影响分析（SSH 实测版） | L5 证据 · 取代此前推算版 |
| [PI_AGENT_DEBUG.md](PI_AGENT_DEBUG.md) | pi agent 连 NAS aurora 排障记录 | L5 证据 · 调查完成 |

### 1.4 定案与元文档

| 文档 | 定位 | 状态 |
|---|---|---|
| [adr/0001-upstream-doc-fork-divergence.md](adr/0001-upstream-doc-fork-divergence.md) | 上游文档 fork 分歧登记（`API.md` · `README.md`） | L1 权威 · 每次同步后重跑差异表 |
| [agents/issue-tracker.md](agents/issue-tracker.md) | `.scratch/<feature>/` 任务卡规则 | L0 元文档 · 现行 |
| [agents/domain.md](agents/domain.md) | 领域文档规则（`GLOSSARY.md` + `docs/adr/`） | L0 元文档 · 现行 |

## 2. archive（历史 · 只增不改 · 不得据其判断现状）

| 文档 | 原定位 | 状态 |
|---|---|---|
| [archive/ARCHITECTURE_AUDIT_2026-08-31.md](archive/ARCHITECTURE_AUDIT_2026-08-31.md) | 全量源码审计与架构优化报告 | L4 历史 · 结论已并入 ARCHITECTURE / PROJECT_STATUS |
| [archive/INTEGRATED_ROADMAP_2026-08-31.md](archive/INTEGRATED_ROADMAP_2026-08-31.md) | 整合实施路线图（阶段 A–G） | L4 历史 · 已被 PROJECT_STATUS 取代 |
| [archive/RELIABILITY_PLAN_2026-08-31.md](archive/RELIABILITY_PLAN_2026-08-31.md) | 生产可靠性改造建议 | L4 历史 · 已并入 PROJECT_STATUS |
| [archive/PROGRESS_AUDIT_2026-09-01.md](archive/PROGRESS_AUDIT_2026-09-01.md) | 进展核对报告（源码实证） | L4 历史 · 状态已过时 |
| [archive/REMAINING_OPT_2026-09-04.md](archive/REMAINING_OPT_2026-09-04.md) | 未完成优化清单（文档 × 源码对照） | L4 历史 · 状态已过时 |
| [archive/CHATPAGE_FIX.md](archive/CHATPAGE_FIX.md) | aurora-chat.html 回答被截断修复 | L4 历史 · 单点修复记录 |
| [archive/WORKLOG_2026-08-31.md](archive/WORKLOG_2026-08-31.md) | 2026-08-31 全天工作总结（会话衔接用） | L4 历史 · **会话交接件，勿据其判断现状** |

> `docs/archive/` 自 2026-12-13 起入库（此前被 `.gitignore` 排除）；7 篇均为 L4 历史。

## 3. 上游（勿动 · 常拉取）

| 文档 | 定位 | 状态 |
|---|---|---|
| [superpowers/plans/2026-07-15-sse-parser-new-format-audit.md](superpowers/plans/2026-07-15-sse-parser-new-format-audit.md) | 上游 SSE 新格式解析差距审计 | 上游原文 · 状态「已确认，暂不修复」 |
