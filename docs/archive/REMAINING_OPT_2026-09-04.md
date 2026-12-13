# 未完成优化清单（文档 × 源码对照核验）

> 日期：2026-09-04 ｜ 核对方式：逐项在源码定位证据（文件:行号），不采信文档自述
> 基线：`local-toolfix` @ `48decdc`，fork 与本地同步
> 范围：整合路线 A–G + 三份专项文档（PROGRESS_AUDIT / WORKBUDDY 系列）的遗留项

---

## 〇、总览：已完成 vs 未完成

| 阶段 | 已完成 | 未完成 |
|---|---|---|
| A 止血与可见 | A1 ✅ A2 ✅ A3 ✅ A4 ✅ | — |
| B 工厂 | B1 ✅ B2 ✅（9 家）B3 ✅ | — |
| C 反封 | — | **C1 灰度**（4 家仍 GoNative）、**C2 sec-ch-ua**、**C3 device id** |
| D NUC | D1 ✅ D2 ✅ D3 机器侧✅ D4 probe✅ D5 ✅ | **D3 主观听音**、**D4 act** |
| E 收口 | E1 ✅(09-04) E2 修复✅ | E2 handler 收口、E3 热加载 |
| F 大重构 | — | **F1 webclient 框架**、**F2 context** |
| G 收尾 | — | **G1 act**、**G2 限频/信号量/熔断**、**G3 VM 合并**、**G4 拆 handler** |

---

## 一、逐项核验（源码证据）

### C1 · 反封 TLS 灰度 —— ⏸ 未启动（代码就位，等排期）

4 家仍 `ModeGoNative` + `Upgradable: true`：
`deepseekweb/client.go:45`、`doubaoweb/client.go:85`、`glmweb/client.go:55`、`kimiweb/client.go:69`

**实际改动 = 每家一行** `ModeGoNative → ModeTLSFaked`（工厂 B3 已就位：`factory.go:62` 灰度开关只影响 Upgradable 通道）。阻塞原因：需每家 24h 灰度 + 用户安排白天时段。

### C2 · sec-ch-ua 动态化 —— ❌ 未做

`headerbuilder/builder.go:40` 仍硬编码：
```go
b.header.Set("Sec-Ch-Ua", `"Chromium";v="148", "Google Chrome";v="148", ...`)
```
Safari 画像也会发这三个 Chromium 头（审计 §1.2 指出的身份矛盾之一）。**未按路线图改为按 UA 动态生成**。

### C3 · device id 账号级固化 —— ❌ 未做

`client_state.go:24-25`：`DeviceID: uuid.NewString()` / `SessionID: uuid.NewString()` —— `NewChatClientState()` 每次调用都新生成。`prooftoken.go` 的 deviceID 来源未见账号级持久化。**同一账号每请求换设备**的特征仍在。

### E1 · 错误分类状态机 —— ✅ 已实现（2026-09-04，3003f86）

`account.go:41-43` 的 `StatusRateLimited` / `StatusBanned` 仍只有定义：全仓 grep 只有定义与 `switch` 展示，**无任何赋值点**。401/403/429/超时仍不可区分。

### E2 · apierrors 修复+启用 —— ⚠️ 修复已落地（09-04），handler 收口待做

`internal/apierrors` 全仓引用数 = **0**（仅包内定义）。`MissingParam:32-37` 双写 bug 原样在位；各家 handler 仍手拼 `gin.H{"error": ...}`。

### E3 · 凭证热加载 —— ❌ 未做（部分自愈已存在）

- `glmweb/client.go:62` / `kimiweb/client.go:73`：**仅在 client 为 nil 时**重读池文件——不是周期 mtime 比对
- `deepseekweb/client.go:51`：启动读一次即冻结，**无重读**
- 与方案要求的「mtime 周期比对热加载」有本质差距

### G1 · credential-keeper 的 act —— ❌ 未做

`scripts/keeper/keeper.mjs:12` 自述「act（需浏览器的重抓）原型阶段留空」。probe + alert 已上线。

### G2 · 限频 / Pool.Release / 熔断 —— ❌ 未做

- `Pool.Release`（`pool.go`）**仍是空函数体**（仅签名）
- chat 路径限频：`chat_handler.go:44` 的 `codingLimiter` 只用于 `-coding`（且 -coding 已封存），**chat 无限频**——按 S2「重点保 chat」与用户「拟真人仅限测试」的拍板，此项需重新决策是否要做
- provider 级熔断：`gemini_cdp.go` 有 deadUntil 思路，**未推广为 Registry 级 fallback 链**（`provider.go:73-80` Resolve 命中即返回，单通道）

### G3 · so/turnstile 双 VM 合并 —— ⏸ 未做

`so/so.go`（1107 行）+ `turnstile/turnstile.go`（1640 行）并存，合计 2747 行。硬前置（golden 测试）**部分满足**：`internal/toolcall/` 有 42 个测试函数，但无 `testdata/` golden 样本。另注意：**HEAD 上 provider 包 3 个测试失败**（见 §二新增遗留）。

### G4 · 拆 handler —— ⏸ 未做

`chat_handler.go` 1320 行 / `image_handler.go` 1090 行（较审计时的 1298/1090 又略增）。

### F1/F2 · webclient 框架与 context —— ⏸ 未做

`internal/webclient` 未创建；`httpclient/Iaurorahttpclient.go` 仍无 `context.Context`。

### D3 · 主观听音 —— 🕐 待功放开机

### D4 · keeper act —— 同 G1

---

## 二、核验中发现的**新增未完成项**（文档未收录）

| # | 发现 | 证据 | 建议 |
|---|---|---|---|
| **N1** | **provider 包 3 个测试失败**：`TestGeminiCodingPromptFromResponses` / `TestGrokCodingPromptFromResponses`（签名少 `envPrompt` 参数）/ `TestResponsesInputItemsMultiTurn`（function_call item 结构断言过期）——均为 `4e0e8c8` 封存 -coding 变体时的既有破坏，CI 若跑会红 | `go test ./internal/provider/` 复现；stash 对照已证实与搜索开关无关 | **立即修**（半小时）：签名补 `""`、MultiTurn 断言按新结构更新——否则 CI 门禁带伤 |
| **N2** | **文档滞后于 4e0e8c8 功能跃迁**：新功能 gpt-coding 走桥 + `CHATGPT_CDP_URL`（compose:75）+ `gpt-5-6-mini`（models_handler 实测在列）在 `API.md`/`INTEGRATED_ROADMAP`/`WORKLOG` **均无记录**；`GEMINI.md`/`GLM.md` 仍描述 -coding 变体为可用（实际已封存） | `grep CHATGPT_CDP_URL docs/*.md` = 0；live `/v1/models` 与 API.md 不符 | 补一轮文档同步（半天） |
| **N3** | **硬编码风控指纹清单原样在位**（审计 §1.2 的 4 项）：`turnstile.go:622` sentinel SDK `20260423af3c`、`:627` expiryTime 已过期（1775799927542 ≈ 2026-04）、`builder.go:49` Build-Number `7823760` | 直接 grep 命中 | 上游轮换即**求解失败**（非静默降级）——建议列入 C2/C3 同批处理 |
| **N4** | **glm 快速档仍强制 web_search**（`glm.go:74/78` CapWebSearch + 上游开关），与 deepseek 刚关掉的搜索属同类延迟问题 | 源码 | 与 deepseek 同样的开关化处理可再省 1~2s（GLM 通道同受益） |

---

## 三、优先级排序（按 ROI）

| 优先 | 项 | 工作量 | 理由 |
|---|---|---|---|
| ~~P0~~ | ~~N1 修 3 个失败测试~~ ✅ 已修（2c91bb3，09-04） | — | — |
| ~~P0~~ | ~~C1 灰度启动~~ ✅ 已部署（5204d31/6a2e83c，09-04）——**观察期持续**，关注通过率 | — | — |
| ~~P1~~ | ~~E1+E2~~ ✅ E1 已实现+ E2 修复已落地；**仅剩 handler 收口**（60 处手拼→apierrors，机械化替换） | 0.5 天 | — |
| ~~P1~~ | ~~N4 GLM 搜索开关化~~ ✅ 已实现（bab60f0，09-04） | — | — |
| **P2** | **C2 sec-ch-ua 动态化 + C3 device id 固化** | 各 0.5–1 天 | 随 C1 灰度同批观察 |
| **P2** | **N3 硬编码指纹外置**（SDK 版本/Build-Number 配置化） | 1 天 | 上游轮换前埋好，避免失效时措手不及 |
| ~~P3~~ | ~~N2 文档同步~~ ✅ API.md/NAS_DEPLOYMENT/DEEPSEEK 已同步；CHATGPT_TOOL_BRIDGE gpt-5.6 引用已同步 | — | — |
| **P3** | E3 热加载（deepseekweb 补重读） | 1 天 | GLM/Kimi 已部分自愈，deepseek 补齐 |
| **P4** | G2 熔断/fallback 链、G3 VM 合并、G4 拆 handler、F1/F2 | 各 1–3 周 | 大项，按路线图节奏 |

**明确不做**（既有决策，重申）：
- G2 的 chat 路径限频/Pool 信号量——与 S1/S2「速度快」及「拟真人仅限测试」拍板冲突，除非用户重新确认
- **workbuddy 融合（2026-09-04 用户拍板取消）**——aurora 定位收敛为**纯对话网页版反代**，不与 workbuddy 项目融合；全部 workbuddy 相关规划（NAS/NUC 迁移、7 天验证期、换小号、故障域决策、内容分级路由）终止。E1 分类器保留通用 HTTP 状态分类（aurora 自有通道仍受益）；涉及 workbuddy 错误码的关键词段已清除

---

## 四、2026-09-05 增量（模型命名统一 + 豆包桥化 + 友好名容错）

| 项 | 状态 | 说明 |
|---|---|---|
| 模型 id 全量小写 `-` 化 | ✅ 部署 | gpt-5.6 / qwen-3.8-max / glm-flash 等 15 个（31b8df8 + 后续修复）；上游 slug 映射 `upstreamSlug()`（qwen 特例） |
| newCdpBase `-chat` 解析回归修复 | ✅ 部署 | chatgpt 桥模型被静默跳过的根因（-coding 前置判定） |
| auto 模型路由修复 | ✅ 部署 | aurora 注册 + 桥 aliases |
| 豆包 CDP 桥（路线1） | ✅ 代码+部署 | bridge doubao adapter / aurora doubao_cdp；**账号风控登出→冷冻中** |
| doubao-hook Network 通道 | ✅ 部署 | 豆包前端改 XHR，fetch hook 失效；改 CDP Network 事件（710d533） |
| friendly 名容错 | ✅ 部署 | Resolve 三层匹配（精确→规范化→friendly 反查）+ ResolveCanonical 回填（b5ffec3/8b26197/3d78749） |
| 豆包冷冻 | ⏸ 进行中 | 昨滑块→今晨账号被登出→用户重登→710022002 限频；**零请求冻结**，解冻 SOP 已记录（09-04 日志） |

## 附：核验方法

- 每项以「文档声称 → 源码 grep/vet/test 定位 → 文件:行号」取证
- 测试现状：`go build ./...` 通过；`go test ./...` 仅 `internal/provider` 3 个失败（§二 N1）
- live 验证：NAS `/v1/models`（16 模型）与 `docker inspect`（桥池三地址）
