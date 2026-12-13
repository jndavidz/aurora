# 进展核对报告（源码实证）

> 日期：2026-09-01
> 核对对象：`WORKLOG_2026-08-31.md` / `INTEGRATED_ROADMAP_2026-08-31.md` /
> `ARCHITECTURE_AUDIT_2026-08-31.md` / `RELIABILITY_PLAN_2026-08-31.md`
> 核对方式：逐项在源码中定位证据（文件:行号），不采信文档自述。
> 代码基线：`local-toolfix` @ `241ebcf`，`go build` 通过、`go test ./...` 全绿。

> **📌 更新记录（2026-09-01 深夜收口，主线会话核对修订）**
> - 遗留待办 **#5 已修并部署 NUC**：`8df6a08`（applyCapture URL 过滤 + 降级 debugLog），端到端验证通过
> - 遗留待办 **#6 已固化**：`8c38066`（CDP_BROWSER_DEBUG.md 三通道全景版入库）
> - 顺带修正 **provider.go:67 Register 注释与实现相反** 的 bug：`50cbfb2`
> - **代码基线推进至 `50cbfb2`**（已推送）；§五"待办：同步到 NUC"与 §六 #3/#5 已全部完成
> - §六 #1 的认知按本会话后续修正为准：internal/toolcall 实有 **42 个测试函数**覆盖良好，
>   缺的只是 testdata/ golden 样本——"补 golden 测试"从最高 ROI **降为锦上添花**，
>   G3 合并 VM 的硬前置基本已具备

---

## 〇、结论

- **四份文档与源码一致，无虚报。** 已声称完成的 A1–A4 / B / D1–D5 全部能在源码中定位到证据。
- **`go build` + `go test ./...` 全绿**（无 FAIL，退出码 0）。
- **唯一与文档不符项**：遗留待办 #5（`applyCapture` 警告修复）**未修**，`scripts/cdp/bridge.mjs:172` 仍是 `console.error`。
- **C1 灰度按设计未启动**（4 家仍 `ModeGoNative` + `Upgradable:true`），符合路线图"需用户安排白天时段"。
- **新增两条战略约束**（用户 2026-09-01 拍板）：见 §四。

---

## 一、逐项核对表

### 1.1 阶段 A（止血与可见）—— 全部 ✅

| 编号 | 文档声称 | 源码证据 | 判定 |
|---|---|---|---|
| A1 | 续期短路修复 `bcb69eb` | `glm_chat.go:50` `if client.HasAccessToken() && !client.AccessTokenNearExpiry(glmRefreshSkew)`<br>`kimi_chat.go:57` 同构<br>`completeWithAuth` 包装 8 个调用点（glm 107/152/211/253，kimi 132/181/266/311）<br>`glmweb/client.go:78` `AccessTokenNearExpiry` | ✅ |
| A2 | 凭证卷拆分 | `internal/poolfile/`（poolfile.go + 测试）已存在<br>`docker-compose.nas.yml:37` `GLM_WEB_TOKENS=/work/.runtime/tokens-state/glm_tokens.txt`<br>`docker-compose.nas.yml:43` `KIMI_WEB_TOKENS=/work/.runtime/tokens-state/kimi_tokens.txt`<br>其余（deepseek:29 / qianwen:49）保持 `tokens/` 只读 | ✅ |
| A3 | 健康端点 `44c8e23` | `router.go:114` `authGroup.GET("/v1/health/credentials", chatHandler.CredentialHealth)`<br>`health_handler.go:18` 实现 | ✅ |
| A4 | 死代码 -1254 行 | `internal/` 下 `conversationflow` / `imageflow` / `audioflow` 三包已不存在 | ✅ |

### 1.2 阶段 B（HTTP 客户端工厂）—— ✅

| 项 | 证据 | 判定 |
|---|---|---|
| 9 家接入 | `import "aurora/httpclient/factory"` 命中：deepseekweb / doubaoweb / geminweb / glmweb / kimiweb / mimoweb / minimaxweb / qianwenweb / yuanbaoweb | ✅ 9/9 |
| TLS 档位 | 5 家 `ModeTLSFaked`（geminweb:78 / mimoweb:58 / minimaxweb:69 / qianwenweb:63 / yuanbaoweb:75）<br>4 家 `ModeGoNative`+`Upgradable:true`（deepseekweb:45 / doubaoweb:85 / glmweb:55 / kimiweb:69） | ✅ 与文档一致 |
| 灰度开关 B3 | `factory.go:47-48` `LegacyIdentity()` 读 `AURORA_LEGACY_IDENTITY`<br>`factory.go:62` `if p.Mode == ModeTLSFaked && p.Upgradable && LegacyIdentity()`<br>`factory_test.go:13-17` 回归用例 | ✅ 只影响 Upgradable 通道 |
| grok 未覆盖 | 全库 `internal/grokweb/` 未 import factory | ✅ 符合文档（WS 传输，C 阶段单独方案） |

### 1.3 阶段 C（反封灰度）—— ⏸ 未启动（符合设计）

**C1 的实际改动量 = 每家一行**：把 `Mode: factory.ModeGoNative` 改为 `factory.ModeTLSFaked`。
这正是阶段 B 的收益——没有 B，这里要改 10 个分散实现。

阻塞原因：路线图要求"每家单独灰度 24h + 需用户安排白天时段"。**非技术阻塞，等排期。**

### 1.4 阶段 D（NUC 常驻化）—— 已完成，两项待补

| 编号 | 文档声称 | 证据 | 判定 |
|---|---|---|---|
| D2 | NUC 配置 9 文件入库 `59cbf9e` | `scripts/nuc/` 实测 9 个文件（README + 4 service + timer + 3 sh/conf） | ✅ |
| D4 | credential-keeper `6ac1343` | `scripts/keeper/keeper.mjs` + `credential-keeper.service/.timer` 入库 | ✅ |
| D5 | 桥池置首 `c855b38` | `docker-compose.nas.yml:64` `GEMINI_CDP_URL=http://10.10.10.3:8799,...:8799,...`<br>`docker-compose.nas.yml:70` `CLAUDE_CDP_URL` 同序 | ✅ NUC 首位，PC 降备份 |
| D3 | 三测 | 机器侧两项通过；**主观听音待功放开机后补** | 🕐 |

### 1.5 遗留待办核对

| # | 事项 | 状态 | 证据 |
|---|---|---|---|
| 1 | D3 主观听音 | 🕐 待补 | — |
| 2 | D4 补 act | ⏸ | keeper 仅 probe+alert，无自动重抓 |
| 3 | C1 灰度 | ⏸ 待排期 | §1.3 |
| 4 | ContainerManager 自启确认 | ⏸ 需用户 DSM 界面 | 跨机器 |
| 5 | **applyCapture 警告修复** | ✅ **本次已修**（待推 NUC） | 见 §五 |
| 6 | `docs/CDP_BROWSER_DEBUG.md` 固化 | ❌ 未提交 | `git status` 显示 ` M docs/CDP_BROWSER_DEBUG.md` |
| 7 | dsh-session-manager 收口 | — 跨仓，未核 | — |
| 8–10 | 阶段 E / F / G | ⏸ 未启动 | — |

---

## 二、对外接口规格核对（用户问项）

**结论：两种规格都已实现，无需改动。**

| 路径 | Handler | 规格 | 注册位置 |
|---|---|---|---|
| `POST /v1/chat/completions` | `ChatHandler.Nightmare`（chat_handler.go:48） | OpenAI **Chat Completions** | router.go:107 |
| `POST /v1/responses` | `ChatHandler.Responses`（chat_handler.go:295） | OpenAI **Responses API** | router.go:108 |
| `POST /v1/models/responses` | `ChatHandler.Responses` | Responses（**pi 适配器专用别名**） | router.go:110 |

两条路径结构对称，均为：
1. `providers.Resolve(model)` 命中 → 交给对应 Provider（chat_handler.go:72-77 / 310-315）
2. 未命中 → 走 ChatGPT 账号池兜底
3. `-coding` 变体改写（normalizeCodingModel）+ 强制 tools 校验
4. 工具调用判定 `toolCallingEnabled` → 文本协议模拟

`GET /v1/models` 广告 `auto` / `gpt-5-6` / `gpt-coding` + 各家 Provider 模型（models_handler.go:52-82）。

> **注**：`auto` / `gpt-5-6` 的 slug 与 GPT-5.6 家族命名对齐（Sol/Terra/Luna 三档，见 `docs/MCP_INTEGRATION_2026-09-01.md` §2.2）。

---

## 三、MCP 现状

**全库零命中**：`grep -rni "mcp" --include=*.go .` → 0 行；`docs/*.md` → 0 行。
aurora 目前无任何 MCP 相关实现。方案讨论见 `docs/MCP_INTEGRATION_2026-09-01.md`。

---

## 四、新增战略约束（用户 2026-09-01 拍板）

| # | 约束 | 对路线图的影响 |
|---|---|---|
| **S1** | **编程 / agent 用途，重点投入 ChatGPT** | 着力点应是**提升 `<tool_call>` 文本协议可靠性**（多轮 / 并行 / 特殊字符），而非接 MCP。国内模型的 coding 变体维护优先级下调。 |
| **S2** | **国内大模型重点保证 chat** | deepseek / glm / kimi 的 `-coding` 变体（deepseek.go:47-48 / glm.go:43 / kimi.go:44）**保持但不加码**；豆包 coding 已注释禁用，维持现状。C1 灰度的观察重点也以 chat 通过率为准。 |

**与既有路线图的关系**：不冲突，是**优先级细化**。A–G 阶段划分不变，但：
- C1 灰度验收标准 → 以 **chat 通过率**为准（不是 coding）
- 阶段 F/G 若要加 MCP，按 S1 归入 ChatGPT 链路

---

## 五、本次顺带修复：遗留待办 #5 `applyCapture` 噪音

### 根因

`connectAdapter` 对**所有** `Network.requestWillBeSent` 无差别调 `adapter.capture(req)`
（`bridge.mjs:243`）。而页面上除 StreamGenerate 外还有**大量 Bard RPC，其中部分也带
`f.req` 参数但结构与 StreamGenerate 不同** → 每个都抛解析失败 → `console.error` 刷屏。

**反证**：`applyClaudeCapture` 早就有 URL 过滤（`:455` `!req.url.includes("/completion")`），
所以 claude 侧从未出现此噪音——**两者写法不一致才是根因**，不是"偶发 JSON 异常"。

### 修复（`scripts/cdp/bridge.mjs`，+19/-4，`node --check` 通过）

| # | 改动 |
|---|---|
| 1 | 新增 `DEBUG` 常量（`BRIDGE_DEBUG=1` 开启）+ `debugLog()` helper |
| 2 | `applyCapture` 加 URL 过滤：`!String(req.url \|\| "").includes("StreamGenerate")` → 提前 return |
| 3 | 两处 catch 的 `console.error` → `debugLog`（gemini + claude 统一） |

**为什么降级为 debug 是安全的**：自续失败**不会静默**——`ready()` 会因
`at/snlM6e/fsid`（gemini `:264`）或 `template/orgId`（claude `:476`）缺失返回 false，
请求阶段会正常报错，不会被日志降级掩盖。

**成功路径零改动**：StreamGenerate 请求的解析逻辑逐字未动。

### 待办：同步到 NUC

改动仅在工作区，**未提交、未同步**。NUC 上桥跑在 `/opt/aurora-bridge/scripts/cdp/bridge.mjs`
（`aurora-bridge.service`，以 `cdpbridge` 用户运行）。推送需 `scp` + `systemctl restart aurora-bridge`。

> 重启 **bridge** 不会重启 Chrome（Chrome 是独立的 `chrome-cdp.service`），CPU 突发极小，
> 不受 22:00–24:00 窗口约束；但仍属生产操作，需用户确认后执行。

---

## 六、建议的下一步（按 ROI 排序）

| # | 动作 | 工作量 | 阻塞 | 理由 |
|---|---|---|---|---|
| 1 | **`internal/toolcall/` 补 golden 测试**（多轮/并行/特殊字符） | 2–3 天 | 无 | 按 S1，这是 ChatGPT 编程链路最易断处；与 G3 共用硬前置，可合并排期。**现状零测试** |
| 2 | **C1 灰度启动**（一家一灰度，改一行） | 每家 24h 观察 | 需用户安排白天时段 | B 已就位，改动极小，收益是消除"Go JA3 + Chrome UA"这一最刺眼特征 |
| 3 | applyCapture 修复**推 NUC** | 1 命令 | **用户确认** | 本地已改好，待同步 |
| 4 | D3 主观听音 | 10 min | 功放开机 | 机器侧数据已证明无风险，补齐即可闭环 |
| 5 | 固化 `docs/CDP_BROWSER_DEBUG.md` | 1 命令 | 用户确认 | 文档处于未提交态 |
| 6 | 阶段 E（错误分类 + apierrors 修复） | 1–2 周 | 无 | 按 S1，错误分类应优先覆盖 ChatGPT 工具调用链路 |
