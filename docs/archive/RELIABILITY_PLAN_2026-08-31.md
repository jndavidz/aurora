# Aurora 生产可靠性改造建议

> 日期：2026-08-31 ｜ 定位升级：从「能跑通」到「作为其他项目的基础设施 7×24 可靠运行」
> 依据：全量源码审计（188 文件 / 39,383 行）+ 凭证可靠性 / 反封风险两项专项实证调研
> 说明：本文是**建议与设计方案**，不含已实施的代码改动。

---

## 〇、结论先行（TL;DR）

**核心判断：aurora 目前是一个「逆向能力一流、工程可靠性近乎裸奔」的系统。它现在能跑，靠的是凭证有效期普遍较长（多数 30–90 天）掩盖了自愈能力的缺失。一旦凭证集中到期、或某家风控升级，上层所有依赖它的项目会同时静默 502，且无人知晓。**

三个最该立刻处理的问题（按 ROI 排序）：

| # | 问题 | 后果 | 修复量 |
|---|---|---|---|
| **1** | GLM/Kimi 续期短路：`HasAccessToken()` 一旦为真永不复查 | access_token 到期后（GLM ~2h / Kimi ~15min）该 provider **永久 502 直到重启** | 小（约 20 行） |
| **2** | 5 家主力用 Go 原生 TLS 却发 Chrome UA | TLS 握手暴露 `Go-http-client`，HTTP 头却声称 Chrome——最刺眼的非真人特征 | 小（每家 1–3 行） |
| **3** | 零可观测性：`ExpiresAt` 从未赋值，无健康端点 | 「MiniMax 还有 3 天过期」无从得知，只能等它某天开始 502 | 中（约 200 行） |

**架构建议一句话**：

> **主服务保持单副本跑在 NAS，把复杂度放在 NUC 上的「常驻保活节点」，而不是「多副本协调」。**
> 理由：多副本会触发 GLM/Kimi 轮换冲突（已证实）与 session 互踢，收益远小于代价。
> NUC 的核心价值是**把 CDP 桥从 PC 上解放出来**——目前 Gemini/Claude 依赖两台 PC 开机，这是当前最大的可用性缺口。

---

## 一、现状评分（三个维度，全部经代码实证）

### 1.1 凭证可靠性：**2.5 / 10**

| 能力 | 评分 | 实证 |
|---|---|---|
| 凭证检测 | **2/10** | 全库 `fsnotify\|watcher\|SIGHUP\|Reload` 零命中；凭证启动时读一次即冻结在内存；无任何主动探测 |
| 自动续期 | **3/10** | GLM/Kimi 有 refresh 链路，但存在**致命短路** |
| 失效降级 | **3/10** | 命中 provider 后失败直接 502，**不回落 ChatGPT** |
| 可观测性 | **1/10** | `ExpiresAt`/`LastChecked` 已声明但从未赋值；无健康端点；日志仅在成功时打印 |

**四个已证实的具体缺陷**：

**① 续期短路（最致命，本人亲自核实）**

```go
// internal/provider/glm_chat.go:45
if client.HasAccessToken() { return nil }   // ← 一旦有 token 永不复查
// internal/provider/kimi_chat.go:52 —— 完全相同的写法
```

且 `Complete` 失败时**不清空** accessToken。GLM access ~2h、Kimi ~15min ⇒ 到期后该 provider **永久 502，直到进程重启**。这是当前唯一「已实现却必然失效」的续期链路。

**② 轮换回写在只读挂载下必然失败且被吞**

`docker-compose.nas.yml:97` 把 token 目录整体挂载为 `:ro`，而 `glmweb:180-182` / `kimiweb:228-230` 的 `os.WriteFile` 出错直接 `return`（无日志），`os.Rename` 错误被 `_ =` 忽略 ⇒ **内存轮换成功、文件仍是旧值，重启即死**。
Kimi 尤甚：轮换即作废旧 token，重启后用文件里的废 token 换发直接 401（`kimiweb:202` 注释已自陈此坑）。

**③ 多副本轮换冲突**

两份 `persistRefreshToken`（`glmweb:155-185` / `kimiweb:203-233`）逻辑逐字符相同，无锁、无 flock、固定名 `.tmp` ⇒ 并发轮换互踩，后写覆盖先写。

**④ 错误分类缺失**

GLM/Kimi 等一律 `fmt.Errorf("completion http %d: …")` ⇒ 401 / 403 / 429 / 超时不可区分，不触发任何状态标记。
`StatusRateLimited` / `StatusBanned`（`account.go:41,43`）已定义但**全库从未赋值**——「配额耗尽」「风控拦截」在代码里不存在。

**其他实测**：`wss_actor.go` 391 行心跳保活是**死代码**（`NewWSSActor` 仅出现在自身测试）；`Pool.Release` 是**空函数**（`pool.go:112-113`）⇒ AGENTS.md:32 要求的「并发 ≈ 账号数/2」无对应实现。

### 1.2 反封能力：**1.7 / 10**

| 能力 | 评分 | 实证 |
|---|---|---|
| 身份一致性 | **2/10** | 5 家主力 Go 原生 TLS + Chrome UA；device id 每请求轮换 |
| 请求节流 | **2/10** | chat 路径**全线零限频**，仅 coding 变体与豆包有间隔 |
| 真人模拟 | **1/10** | 无预热、无抖动、无冷却；突发 100 请求直接并发直打上游 |

**TLS 伪装现状（本人亲自核实）**：

| 上游 | HTTP 客户端构造 | 结论 |
|---|---|---|
| DeepSeek | `http.DefaultTransport.Clone()` `client.go:40` | ⛔ Go JA3 + Chrome UA |
| GLM | `&http.Client{}` `client.go:48` | ⛔ Go JA3 + Chrome UA |
| Kimi | `&http.Client{}` `client.go:64` | ⛔ Go JA3 + Chrome UA |
| Gemini | `bogdanfinn.NewStdClient()` `client.go:78` | ✅ 自洽 |
| 千问 / MiniMax / Mimo | `bogdanfinn.NewStdClient()` | ✅ 自洽 |

> 注：先验判断「TLS Chrome_144 vs UA Chrome/148 版本对不上」经核实**并非主要矛盾**；真正的漏洞是这 5 家根本没走 TLS 伪装。

**其他身份矛盾**：

- **device id 每请求新生成**：`client_state.go:24-25` 每次 `uuid.NewString()`；`prooftoken.go:80` 每次 `NewConfig()` 也重生成 ⇒ **同一账号每请求换设备**。
- **Safari 画像也发 Chromium 头**：`builder.go:41` 硬编码 `sec-ch-ua: Chromium v=148`。
- **指纹是进程级而非账号级**：`browserfp.Init()` 只在 `bootstrap.go:44` 调一次，全局单例，所有账号共享。
- **turnstile 内部 UA 是第三个来源**：`turnstile.go:562` 硬编码 Chrome/148。

**风控敏感度分级**：

| 级别 | 上游 | 依据 |
|---|---|---|
| 极高 | 元宝 | 已风控冻结（`CREDENTIALS.md:19`）；代码仍注册在 `router.go:70` |
| 极高 | DeepSeek / GLM / Kimi / Grok | Go 原生 TLS + Chrome UA + chat 零限频 |
| 高 | 千问 | x5sec 仅 20 分钟，需人工过滑块 |
| 高 | 豆包 | 模板强绑定会话，漂移即失效 |
| 中 | MiniMax / Mimo | TLS/UA 差 2 个版本 |
| 低 | Gemini / Claude | 真浏览器 CDP 桥，零指纹模拟 |

**硬编码指纹清单**（失效即求解失败，非静默降级）：

| 位置 | 值（摘要） | 失效表现 |
|---|---|---|
| `turnstile.go:575` | deviceID `9e5f94bc…` | 被 profile 覆盖则用真值；否则固定画像，多实例关联降权 |
| `turnstile.go:627` | `expiryTime: 1775799927542`（≈2026-04，**已过期**） | 静默降级（VM 求解不读该时间戳） |
| `turnstile.go:622` / `prooftoken.go:88` | sentinel SDK 版本 `20260423af3c` | 服务端轮换 SDK 后**求解失败** |
| `builder.go:41` | `Oai-Client-Build-Number: 7823760` | 版本漂移被判旧客户端 |

### 1.3 部署拓扑：可用，但有单点

**当前拓扑**（据 `NAS_DEPLOYMENT.md` + `docker-compose.nas.yml`）：

- **NAS DS416play**（Celeron N3060 双核 / 8G）：单容器 aurora，`65432:8080`，token 只读挂载
- **PC**（10.10.10.6 / 10.20.0.2）：跑 CDP 桥（Gemini / Claude）+ 每周保活任务
- **元宝 / 混元**：已关停（风控冻结）

**三个结构性风险**：

1. **CDP 桥依赖 PC 开机** —— `GEMINI_CDP_URL` / `CLAUDE_CDP_URL` 指向的两台 PC 一旦关机，Gemini/Claude 通道即断。对「基础设施」定位而言不可接受。
2. **NAS 是单点** —— NAS 挂了，上层项目全挂，无自动切换。
3. **双端互斥** —— session token 不能 NAS/PC 同时跑（`NAS_DEPLOYMENT.md:219`），限制了热备方案。

---

## 二、目标架构：NAS + NUC 分工

### 2.1 四条设计原则

1. **单副本主服务 + 健壮自愈　＞　多副本 + 复杂协调**
   多副本会触发 GLM/Kimi 轮换冲突（已证实）与 session 互踢，收益远小于代价。
2. **把复杂度放在保活侧，不是服务侧**
   主服务越简单越可靠；凭证生命周期管理外置到 NUC。
3. **NUC 的核心价值是「常驻浏览器」，不是「跑第二个 aurora」**
   CDP 桥、凭证重抓都需要真浏览器——NAS（DSM）不适合跑，PC 不能保证开机 ⇒ NUC 是唯一解。
4. **可观测性先行**
   没有度量就没有可靠性。先让系统「能说话」，再让它「能自愈」。

### 2.2 目标拓扑

```
                    ┌──────────────────────────────────────┐
                    │  上层项目（ZCode / pi / codebuddy）    │
                    └──────────────────┬───────────────────┘
                                       │ http://10.10.10.2:65432
                    ┌──────────────────▼───────────────────┐
   NAS (DS416play)  │   aurora 主服务（Docker，单副本）      │
   DSM + Docker     │                                      │
                    │   · 无状态转发                         │
                    │   · 凭证热加载             【新】      │
                    │   · 到期前主动续期          【新】      │
                    │   · /v1/health/credentials 【新】      │
                    │   · 错误分类状态机          【新】      │
                    └──────────────────┬───────────────────┘
                                       │
              ┌────────────────────────┼────────────────────────┐
              │ 凭证回写（scp）         │ 健康探测                │
              │                        │                        │
┌─────────────▼────────────────────────▼────────────────────────┐
│  NUC（Debian 16G，7×24 常驻）                                  │
│                                                               │
│  ① CDP 桥常驻（Chrome + bridge.mjs，systemd 托管）              │
│     → 解除 Gemini / Claude 对 PC 开机的依赖                     │
│                                                               │
│  ② credential-keeper 保活服务                                  │
│     → 周期检查各家凭证剩余有效期                                │
│     → 到期前分级触发：refresh → CDP 重抓 → 告警                 │
│                                                               │
│  ③ 健康探测 + 告警                                             │
│     → 探测 /v1/health/credentials，异常升级告警                 │
│                                                               │
│  ④ 冷备（可选）：aurora 镜像 + token 副本，NAS 故障时可拉起      │
└───────────────────────────────────────────────────────────────┘

  PC（Windows）：降级为「人工兜底终端」
  仅在需要过滑块 / 重新登录 / 首次抓取新凭证时介入
```

### 2.3 为什么不让 NUC 跑第二个 aurora 做双活

| 方案 | 收益 | 代价 | 结论 |
|---|---|---|---|
| **双活** | NAS 挂了自动切换 | GLM/Kimi 轮换冲突（已证实）；session 互踢；需引入分布式锁 | ❌ 不推荐 |
| **主备冷备** | NAS 挂了可脚本拉起 | 切换有中断；token 需同步 | ⚠️ 可选，优先级低 |
| **单副本 + 健壮自愈 + NUC 保活** | 消除绝大多数静默故障 | 无法应对 NAS 硬件故障 | ✅ **推荐** |

**理由**：aurora 当前的故障模式**不是硬件宕机，而是凭证静默失效**（占绝大多数）。把精力放在凭证自愈上，ROI 远高于做高可用。NAS 本身可靠性由群晖保障（RAID + 稳定电源），不必在此过度设计。

---

## 三、凭证自愈体系（核心，最该做）

### 3.1 七个能力缺口与补齐方案

| # | 缺口 | 现状 | 补齐方案 | 改动量 |
|---|---|---|---|---|
| 1 | 有效期感知 | `ExpiresAt` 从未赋值 | 复用已有 `jwt.go:12 ParseJWTClaims` 解析 `exp` claim | 小 |
| 2 | 到期前续期 | `HasAccessToken()` 短路 | **拆掉短路**，改判 `exp - now < 余量` 才续期；`Complete` 失败清票 | 小 |
| 3 | 热加载 | 全库无文件监听 | mtime 周期比对（比 fsnotify 更适合只读/网络挂载场景） | 中 |
| 4 | 可写凭证 | 整体 `:ro`，回写被吞 | **拆分卷**：需轮换的（GLM/Kimi）`rw`，其余保持 `ro` | 小 |
| 5 | 错误分类 | 一律 502 | 映射 401/403/429/超时 → `Expired / QuotaBlocked / RiskBlocked / Transient`，启用闲置的 `StatusRateLimited`/`StatusBanned` | 中 |
| 6 | 健康端点 | 无 | `GET /v1/health/credentials`（内网 + Authorization 鉴权） | 中 |
| 7 | 多副本安全 | 无锁、固定 `.tmp` | flock + 唯一 tmp 名；或**显式禁止多副本**（推荐后者） | 小 |

### 3.2 关键修复：拆掉续期短路

**当前**（`glm_chat.go:41-60`，已亲自核实）：

```go
func (d *Glm) ensureToken(client *glmweb.Client) error {
    if client == nil || !client.HasToken() { ... }
    if client.HasAccessToken() { return nil }   // ← 致命：永不复查
    ...
}
```

**目标**：

```go
func (d *Glm) ensureToken(client *glmweb.Client) error {
    if client == nil || !client.HasToken() { ... }
    // 有票且未接近过期 → 直接用
    if client.HasAccessToken() && !client.AccessTokenNearExpiry(refreshSkew) {
        return nil
    }
    // 否则（重新）换发
    ...
}
```

**配套**：`Complete` 返回 401 时调用 `client.ClearAccessToken()`——否则失败后仍持废票，重试永远无效。

**`refreshSkew` 建议值**：GLM access ~2h → 余量 10min；Kimi ~15min → 余量 3min。

### 3.3 健康端点设计

```
GET /v1/health/credentials     （需 Authorization，仅内网）
```

```json
{
  "checked_at": "2026-08-31T07:00:00Z",
  "providers": [
    {"name":"glm",     "status":"healthy",  "accounts":3, "expires_in_days":62, "last_probe":"...", "last_error":null},
    {"name":"kimi",    "status":"degraded", "accounts":2, "expires_in_days":5,  "warning":"refresh_token 5 天后过期"},
    {"name":"minimax", "status":"healthy",  "accounts":1, "expires_in_days":3,  "warning":"JWT 3 天后过期，需人工重登"},
    {"name":"doubao",  "status":"down",     "accounts":0, "last_error":"模板漂移，需重抓"}
  ]
}
```

这是**让系统能说话**的最小实现，同时是 NUC 保活服务的输入源。

---

## 四、反封与真人模拟策略

### 4.1 按 ROI 排序的五项改动

| # | 动作 | 延迟代价 | 改动量 | 风险 |
|---|---|---|---|---|
| **1** | 5 家换 `bogdanfinn.NewStdClient()` + UA 统一到 Chrome/144 | **零** | 小（每家 1–3 行；grok 需给 `websocket.Dialer` 注入 `tls.Config`） | 低 |
| **2** | `builder.go:41` 按 UA 动态生成 sec-ch-ua（Safari 画像直接不发这三个头） | **零** | 小（一个 helper） | 低 |
| **3** | device id 账号级固化并落盘（当前每请求轮换） | **零** | 中（需打通 account → state → prooftoken） | 中 |
| **4** | chat 路径接 `CodingLimiter`（1.5–2s/账号，豆包保持 2s） | **有**（批量任务变慢） | 小（每个 chatCompletions 加一行 `Wait()`） | 低 |
| **5** | `Pool.Release` 实现为真信号量（上限 = 活跃账号数/2） | **有**（排队等待） | 中（重写 `pool.go:83-113`，需审计所有 Acquire/Release 配对） | 中 |

**执行原则**：
- **1–3 属于「零延迟代价的身份修正」，应优先全量做**——改了不会更慢，只会更像真人。
- **4–5 有吞吐代价**，建议**按 provider 灰度**，并保留开关。

**注意 #5 的实现风险**：漏配对会死锁，**务必加超时**。

### 4.2 灰度与回滚（硬性要求）

改客户端身份是**唯一可能主动把「可用通道」改成「不可用」**的操作，必须：

1. **每次只改一家**，用小号先跑 24h，对比通过率
2. 保留 `AURORA_LEGACY_IDENTITY=1` 环境变量作为回滚开关
3. **元宝已冻结是前车之鉴**（`CREDENTIALS.md:19`）——风控是真实威胁，不是理论风险

### 4.3 明确不做的事

**不做「使用时段窗口」和「会话预热」**：

- 收益最低、改动最大、延迟代价最高
- 与「作为基础设施要低延迟响应」的目标**直接冲突**
- 建议等 1–5 落地后再评估

---

## 五、自动保活：策略与实施

### 5.1 保活的本质与三类凭证

**保活 = 在凭证到期前，用最小代价延续其有效性。**

| 类型 | 上游 | 保活手段 | 资源消耗 | **时间约束** |
|---|---|---|---|---|
| **refresh 轮换型** | GLM / Kimi | 纯 HTTP 换发 access_token + 轮换 refresh_token | 极低 | **无约束**，随时执行 |
| **登录态滚动型** | Gemini / Claude / MiniMax / Mimo | 需真浏览器访问来滚动 cookie | 高（唤醒浏览器） | **强制 22:00–24:00** |
| **人工型** | 千问（x5sec 滑块）/ 豆包（模板） | 只能人工过滑块 / 重抓 | — | 降级为低频备用 |
| **不可续型** | ChatGPT access（~90 天） | session→access 链路已失效，需重抓 | 高 | **强制 22:00–24:00** |

> **时间约束的来源 —— NUC 音频硬约束**：NUC 首要职责是 open-xiaoai 的 LMS 音频节点，**22:00–24:00 是用户指定的音频静默期**（此间无 LMS 活动）。因此：
> - **需浏览器的动作一律排入该窗口**（唤醒 Chrome 会产生 CPU 突发，是音频 underrun 的主要风险源）
> - **纯 HTTP 的 refresh 换发不受限制**——毫秒级、无 CPU 突发，白天执行不影响音频
> - 时间隔离比 CPU 隔离更彻底：避开即无争用，不依赖限流是否生效

### 5.2 保活触发策略（关键设计）

**原则：到期前触发，不是过期后补救。**

```
剩余有效期判定（阈值按凭证类型设定）：

  剩余 > 30%         → 不动作
  30% ≥ 剩余 > 10%   → 触发保活（refresh 优先，失败才走 CDP 重抓）
  剩余 ≤ 10%         → 触发保活 + 告警
  已失效             → 告警 + 自动降级（该 provider 摘除，流量转兜底）
```

**触发时间：按任务类型分两级**

| 任务类型 | 时间窗口 | 理由 |
|---|---|---|
| **纯 HTTP 类**（refresh 换发、健康探测 probe） | **不限时** | 毫秒级、无 CPU 突发，白天执行不影响音频 |
| **需浏览器类**（CDP 重抓、CDP 保活发消息） | **22:00–24:00** | NUC 音频静默期；窗口内可临时放开 `CPUQuota` 加快完成 |

**窗口内仍需随机化**：不要固定 22:00 整点触发，建议在窗口内随机延迟（22:00 + rand(0, 2h)），避免形成机器节律。
> 现有 PC 周保活任务已部分做到（`CREDENTIALS.md:44-48` 的 0~15.5h 随机延迟），这套思路应延续到 NUC 版本。

**白天到期的处理**：凭证不会只在夜间到期。需浏览器的重抓任务若在白天触发，默认**排队至夜间窗口**而非即时执行——音频保护优先于即时性；紧急情况提供**手动强制触发**开关（需人工确认，并接受短暂音频风险）。纯 HTTP 的 refresh 不受此限，白天正常换发。

**失败退避**：连续失败时指数退避（1min → 5min → 30min），并升级告警级别——避免疯狂重试反而触发风控。注意**重试同样需遵守时间窗口约束**（需浏览器的重试排队至次日窗口，不要当夜反复重试）。

### 5.3 NUC 上的 credential-keeper 设计

**形态建议**：不要写成一个大而全的服务，用**小而稳的组合**：

```
credential-keeper（建议单文件 Go 或 Node + systemd timer）
  ├─ probe     每 6h 【随时】调 NAS 的 /v1/health/credentials，落状态快照
  │            （纯 HTTP，消耗极低，不受时间窗口限制）
  ├─ act       到期前：按类型分级触发
  │    ├─ refresh 型  → 交给 aurora 自愈（aurora 修完短路后能自己做）  【随时】
  │    ├─ CDP 型      → 唤醒 Chrome，跑 capture-*.mjs          【22:00–24:00】
  │    └─ 人工型      → 只告警，不动作
  ├─ publish   scp 推送新 token 到 NAS /volume2/docker/aurora/tokens/（沿用已验证通路）
  └─ alert     异常时告警（先做日志 + HA webhook，够用即可）
```

**systemd timer 配置要点**（需浏览器的任务）：

```ini
# aurora-credential-refresh.timer
[Timer]
OnCalendar=*-*-* 22:00:00
RandomizedDelaySec=7200      # 2h 随机延迟 → 实际触发落在 22:00–24:00
Persistent=true              # 关机错过则下次开机补跑
```

**窗口内临时放开资源限制**：任务开始时 `systemctl set-property <unit> CPUQuota=200%`（音频静默期可用更多算力加快完成），任务结束后恢复 `80%`。这样既不拖慢保活任务，又不影响白天的音频播放。

**回写通路选型**：

| 方案 | 优点 | 缺点 | 建议 |
|---|---|---|---|
| **scp 推送 + aurora 热加载** | 已验证（`CREDENTIALS.md:53`）；简单；不增加攻击面 | 依赖 aurora 侧热加载能力（需新做） | ✅ **推荐** |
| aurora 暴露 `POST /admin/credentials` | 立即生效，解耦文件系统 | 增加攻击面，需谨慎鉴权 | ⚠️ 备选 |
| NFS / SMB 共享卷 | 实时 | 群晖 ACL 有前科（`NAS_DEPLOYMENT.md:174`） | ⚠️ 谨慎 |

### 5.4 CDP 桥常驻化（NUC 最大价值）

**现状问题**：`GEMINI_CDP_URL=http://10.10.10.6:8799,http://10.20.0.2:8799` 都是 PC ⇒ PC 关机 = Gemini/Claude 断供。

**改造步骤**：

1. NUC 上装 Chrome（Debian 原生）
   > 注：`AGENTS.md` 提到的「WSL NAT 下 127.0.0.1 不可达 Windows 回环端口」是 WSL 特有问题，**NUC 作为独立机器不存在此限制**。
2. 常驻 `bridge.mjs`（systemd 托管，开机自启，崩溃自动重启）
3. 把 `http://<NUC_IP>:8799` 加入桥池并**置于首位**，PC 桥降为备份
4. 桥池本身语义已是「轮询 + 故障转移」，**加一个节点零代码改动**

**收益**：Gemini/Claude 从「依赖两台 PC 开机」变成「7×24 可用」。这是当前**投入产出比最高**的可用性改进，且几乎零代码改动。

---

## 六、部署拓扑改造清单

| 项 | 当前 | 改为 | 理由 |
|---|---|---|---|
| token 挂载 | 整体 `:ro`（`docker-compose.nas.yml:97`） | **拆分**：`tokens/`（只读）保持不变，新增 `tokens-state/` 为 `rw` | 让 GLM/Kimi 轮换可落盘，同时不牺牲其他凭证的只读保护 |
| CDP 桥 | 两个 PC 地址 | 加入 NUC 地址并置首位 | 解除 PC 开机依赖 |
| 元宝 | 代码仍注册（`router.go:70`） | 保持注释状态，确认不注册 | 避免误启用已冻结通道 |
| 容器健康检查 | 无 | 增加 `healthcheck` + 保持 `restart: unless-stopped` | 让 Docker 能感知服务假死而不仅是进程退出 |
| 日志 | `DEBUG_TOOL_LOG` 单文件 | 增加 stdout 结构化日志（凭证相关事件） | 可观测性基础 |

**⚠️ 群晖 ACL 前科**：`NAS_DEPLOYMENT.md:174` 记录过 Drive 同步把 ACL 改成 000 导致容器内 nonroot 读不到。新增的 `rw` 卷必须**避开同步区**，并在部署脚本里显式 `chmod`。

---

## 七、分阶段路线图

| Phase | 目标 | 关键动作 | 工作量 | 风险 | 实际状态（2026-09-01，详见 PROGRESS_AUDIT_2026-09-01.md） |
|---|---|---|---|---|---|
| **P0** | **止血** | 11 处 P0/P1 缺陷修复 + gofmt + CI 门禁 | — | ✅ **已完成并推送** | ✅（281b8f9/fc6b0a9） |
| **P1** | **让系统能说话** | 解析 JWT `exp` 填 `ExpiresAt`；`/v1/health/credentials` 端点；凭证相关结构化日志 | 1 周 | 极低 | ✅ **完成**（44c8e23，端点已上线；internal/jwtutil 复用） |
| **P2** | **修最致命的自愈缺口** | 拆掉 GLM/Kimi 续期短路；`Complete` 失败清票；拆分 `rw` 凭证卷；轮换加 flock | 3–4 天 | 低 | ✅ **完成**（bcb69eb + 95aecce：poolfile 原子回写 + tokens-state rw 卷已上线） |
| **P3** | **NUC 常驻化** | Chrome + CDP 桥常驻并加入桥池；credential-keeper 原型（probe + alert） | 1 周 | 低 | ✅ **完成**（D2 桥常驻端到端验证 + 6ac1343 keeper 首跑捕获真告警） |
| **P4** | **反封改造（灰度）** | 5 家换 TLS + UA 统一；sec-ch-ua 动态化；device id 固化 | 1–2 周（含灰度） | **中**（需灰度 + 回滚开关） | ⏸ **B 已就绪未启动**（1dc63a2：9 家接入工厂，C1 改动=每家一行；grok 除外；等白天灰度时段） |
| **P5** | **保活闭环** | credential-keeper 的 act/publish；到期前自动重抓；错误分类状态机 | 1–2 周 | 中 | 🕐 probe/alert ✅（6ac1343）；act 与错误分类 ⏸ |
| **P6** | **降级与限流** | chat 路径限频；`Pool.Release` 信号量；provider 熔断 + ChatGPT 兜底 | 2 周 | 中 | ⏸ 未启动 |

**建议执行顺序**：**P1 → P2 → P3 → P4**
- P1/P2 是「低成本高收益」，消除最大的静默故障源
- P3 解除最大可用性缺口，且几乎零代码改动
- P5/P6 可按需推进

---

## 八、风险与权衡（必须知道的代价）

| 决策 | 收益 | 代价 | 缓解措施 |
|---|---|---|---|
| 单副本不做双活 | 避免轮换冲突、session 互踢，大幅降低复杂度 | NAS 硬件故障 = 全站不可用 | NUC 冷备 + 群晖自身可靠性（RAID / 稳定电源） |
| chat 路径限频 | 降低风控触发概率 | **批量任务吞吐下降**（有意牺牲） | 按 provider 灰度，保留开关 |
| 改客户端身份 | 降低被封概率 | **可能短暂影响现有连通性** | 24h 灰度 + `AURORA_LEGACY_IDENTITY=1` 回滚开关 |
| device id 固化 | 消除「每请求换设备」这一强异常特征 | 改错可能导致 sentinel 全量失败 | 先加开关，小号验证通过再全量 |
| NUC 加入桥池 | Gemini/Claude 7×24 可用 | NUC 成为新的单点 | PC 桥保留为备份节点，故障自动转移 |

---

## 九、不建议做的事

1. **不要做 aurora 双活** —— GLM/Kimi 轮换冲突 + session 互踢，复杂度远超收益。
2. **不要把 ChatGPT 塞进 Provider 接口** —— 七段式握手 / WebSocket / artifact 与 Provider 心智模型根本不同（审计报告结论）。
3. **不要给 turnstile/so 的 VM 加抽象层** —— 上游改版时抽象层会先碎；只做「合并成一份 + golden 测试 + OpcodeStats」。
4. **不要做使用时段窗口 / 会话预热** —— 延迟代价高、收益低，与基础设施定位冲突。
5. **不要启用元宝** —— 已因风控冻结，结构性封号风险，不值得继续消耗账号。

---

## 附：本次调研的方法与可信度

- 架构基线来自全量源码审计（188 文件 / 39,383 行，11 组并行逐行通读）
- 凭证可靠性、反封风险两个维度各由一次专项实证调研完成，均要求逐行通读并给出 `文件:行号`
- **本文 §1.1① 续期短路、§1.2 TLS 伪装表、§1.1 并发无上限三项，由本人亲自 grep / 读源码二次核实**，非二手结论
- 部署现状依据 `docs/NAS_DEPLOYMENT.md`、`docker-compose.nas.yml`、`docs/CREDENTIALS.md`（均为项目自维护文档）
