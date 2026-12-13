# ADR-0001 上游文档 fork 分歧登记（aurora）

> **状态**：已定案（2026-12-13）｜**分级**：L1 权威（就地修订 · 不勘误不追加）
> **判据**：`dev: docs/doc-discipline.md`「上游 fork 文档不改」；用户 2026-12-13 裁决：**涉及 fork 代码的上游文档改动，接受为 fork 分歧并补 ADR 说明**。

## 背景

`aurora` 是 `aurora-develop/aurora` 的 fork（`origin` = jndavidz/aurora，`upstream` = aurora-develop/aurora）。
本地主干是 **`local-toolfix`**（origin 默认分支），`main` 只做上游同步。
上游 `docs/` 只有 1 篇（`docs/superpowers/plans/2026-07-15-sse-parser-new-format-audit.md`），
本地 33 篇 md 中 **32 篇是自研**，已按全局纪律纳入本仓文档体系。

本地对 2 个**上游已存在的根级文档**做了改动，需登记。

## 裁决

**两个文件的新增内容都描述 fork 侧代码功能，接受为 fork 分歧，不回滚。**

| 上游文件 | 改动量 | 改动内容 | 判定 |
|---|---|---|---|
| `API.md` | +49 | 模型聚合目录、网页通道搜索开关（`DEEPSEEK_WEB_SEARCH`/`GLM_WEB_SEARCH`）、**上游会话复用**（`X-Session-Key` / `X-Session-Action` / `user` 字段会话键、TTL 30min、池上限 16）、`gpt-coding` 与 `CODING_ENABLED` | 涉及 fork 代码（`internal/provider/session/` 等 fork 侧实现） |
| `README.md` | +39 | 同类 fork 侧能力说明 | 涉及 fork 代码 |

## 同步策略

- 只在 `main` 上 `git fetch upstream && git merge --ff-only upstream/main`，再 `git merge main` 回 `local-toolfix`（**merge，不 rebase**）。
- **永不 push upstream**。
- 每次同步后重跑 `git diff --stat upstream/main HEAD -- API.md README.md`：新增被改上游文件必须在此登记。

## 不做的事

- 不回滚上述 2 个文件（回滚会使接口文档与 fork 代码不一致）。
- 不把**非代码事实**（环境说明、流程约定）写进上游文件——那类内容写自研路径（`docs/`）。
- 不动上游唯一的 `docs/` 文件。
