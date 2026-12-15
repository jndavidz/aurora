# Issue tracker：Local Markdown

本仓 issues / specs 存放在 `.scratch/`（不用 GitHub Issues）。

- 每个 feature 一个目录 `.scratch/<feature>/`：`spec.md`（wayfinding 用 `map.md`）+ `issues/NN-<slug>.md`；票号从 `01` 起、子票 `NNx-`，**不合并成 tickets 文件**。
- `Status:` / `Type:` / `Blocked by:` 字段、枚举、命名唯一性、收口段、`.scratch` 只放 md 且全部入库 —— 由 `repos: dual-pc-infra/check/doc-checks/check_scratch_schema.py` 强制，**以脚本为准**。
- 字段写在文件顶部 20 行内；对话追加到 `## Comments`，结论追加到 `## Answer`（或 `## 收口` / `## 结论`）。
- skill 说「publish to the issue tracker」= 在 `.scratch/<feature>/` 建文件；说「fetch the relevant ticket」= 读用户给的路径或 issue number。
- Wayfinding：`map.md` 记 Notes / Decisions-so-far / Fog；`Blocked by` 全部 resolved 即 unblocked；frontier = open + unblocked + unclaimed 中编号最小；开工前设 `Status: claimed`，收口设 `Status: resolved` 并把 gist + link 回写 map。
