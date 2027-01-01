// token-harvester.mjs — NUC 统一凭证提取器(G1 act/publish,2026-09-05)
//
// 架构事实(2026-09-05 确认):各模型登录态权威在 NUC Chrome
// (/opt/chrome-cdp/profile)。本脚本经 CDP(127.0.0.1:9222)从页面
// localStorage / cookie 提取最新凭证,推 NAS 部署区,配合 aurora E3
// 热加载免重启生效。
//
// 站点范围(有意排除,勿随手加回):
//   - 豆包:通道冻结(2026-09-05 拍板),doubao-hook 捕获通路保留但不运行
//   - GLM/Kimi:容器读 tokens-state(rw)进程 refresh 自愈,文件推送无效
//   - Gemini/Claude:桥体系,不经 token 文件
//   - ChatGPT:2026-09-05 并入(页面 fetch /api/auth/session 提取 access+session,
//     覆盖单账号池文件;当前池即单账号,多账号化时需改多行合并逻辑)
//
// 幂等:提取值与 NAS 部署区现值 md5 对比,变化才推。
// 凭证红线:日志只记 OK/FAIL + 长度/天数,绝不打印凭证内容。
import http from "node:http";
import net from "node:net";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const { cdp } = await import(new URL("./cdp-helper.mjs", import.meta.url).href);

const CDP_PORT = 9222;
const NAS = "zxsadmin@10.10.10.2";
const DST = "/volume2/docker/aurora/tokens";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// cdp.cmd 超时包装(零依赖 cdp-helper 无超时,getAllCookies 挂起会卡死整轮)
const cmdT = (c, method, params, ms = 20000) =>
  Promise.race([
    c.cmd(method, params),
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${method} timeout ${ms}ms`)), ms)),
  ]);

// 每站提取规则:
//   kind=local   读 localStorage(键按序试)
//   kind=cookies Network.getAllCookies 过滤域,按 assemble() 组装行
//   (grok 格式特殊:每行 uid|cookie串,uid = x-userid cookie 值)
// deepseek(2026-09-05 三次修正):网页版改版——localStorage userToken 现存
// JSON 包裹 {"value":"<64字符token>","__version":"1"},裸发整个字符串即上游
// invalid token(前两轮"游客票"误判实为未解包)。jsonField: "value" 解包。
const SITES = [
  { name: "deepseek", url: "https://chat.deepseek.com/", kind: "local", keys: ["userToken"], file: "deepseek_tokens.txt", jsonField: "value" },
  { name: "minimax", url: "https://agent.minimax.cn/", kind: "local", keys: ["_token"], file: "minimax_tokens.txt", jwt: true },
  // 2026-12-28 MiMo 迁到 mimo.mi.com/studio/，Cookie 名改为 mimo-mi-st_ph/serviceToken/slh（兼容旧名）
  // 2027-01-01 会话 cookie 会被站点登出清除；缺 cookie 时点击页面 Sign in 复用小米账号 SSO 自动重登。
  { name: "mimo", url: "https://mimo.mi.com/studio/", kind: "cookies", domain: /mimo\.mi\.com$|(^|\.)mi\.com$|xiaomimimo|xiaomi/i, requireAny: ["mimo-mi-st_ph", "xiaomichatbot_ph"], file: "mimo_tokens.txt",
    autoLogin: { labels: ["Sign in", "立即登录"], findButtonMs: 8000, cookieWaitMs: 20000, confirmAny: ["mimo-mi-st_serviceToken", "userId"] },
    assemble: (rel) => rel.filter((x) => /mimo\.mi\.com$/i.test(x.domain) || (x.name === "userId" && /(^|\.)mi\.com$/i.test(x.domain))).map((x) => `${x.name}=${x.value}`).join("; ") },
  { name: "qianwen", url: "https://www.qianwen.com/", kind: "cookies", domain: /qianwen/i, require: "tongyi_sso_ticket", file: "qianwen_tokens.txt",
    assemble: (rel) => rel.map((x) => `${x.name}=${x.value}`).join("; ") },
  { name: "grok", url: "https://grok.com/", kind: "cookies", domain: /grok\.com/i, require: "sso", file: "grok_cookies.txt",
    assemble: (rel) => {
      const uid = rel.find((x) => x.name === "x-userid");
      const cookie = rel.map((x) => `${x.name}=${x.value}`).join("; ");
      return (uid ? uid.value : "") + "|" + cookie;
    } },
  { name: "chatgpt", url: "https://chatgpt.com/", kind: "chatgpt",
    files: { access: "access_tokens.txt", session: "session_tokens.txt" } },
];

function httpReq(port, method, p) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, path: p, method }, (res) => {
      let d = "";
      res.on("data", (c) => (d += c));
      res.on("end", () => resolve({ status: res.statusCode, body: d }));
    });
    r.on("error", reject);
    r.end();
  });
}

// 找/开站点标签(CDP 恢复标签页时轮询;PUT /json/new 对齐新 Chrome)
async function ensurePage(url) {
  for (let i = 0; i < 25; i++) {
    try {
      const targets = JSON.parse((await httpReq(CDP_PORT, "GET", "/json")).body);
      const t = targets.find((x) => x.type === "page" && x.url.startsWith(url));
      if (t) return t;
    } catch { }
    await sleep(2000);
  }
  const r = await httpReq(CDP_PORT, "PUT", "/json/new?" + encodeURIComponent(url));
  const t = JSON.parse(r.body);
  await sleep(8000); // 等页面加载 + localStorage 写入
  return t;
}

async function readLocal(c, keys) {
  for (const k of keys) {
    try {
      const r = await cmdT(c, "Runtime.evaluate", {
        expression: `localStorage.getItem(${JSON.stringify(k)})`,
        returnByValue: true,
      });
      const v = r.result && r.result.result && r.result.result.value;
      if (v) return String(v);
    } catch { }
  }
  return null;
}

function validJWT(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return !payload.exp || payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

const AUTO_LOGIN_ENABLED = process.env.HARVEST_AUTOLOGIN !== "0";

function hasRequiredCookie(cookies, site) {
  const names = site.requireAny || [site.require];
  return cookies.some((x) => site.domain.test(x.domain) && names.includes(x.name) && x.value);
}

function hasConfirmCookie(cookies, site) {
  const names = (site.autoLogin && site.autoLogin.confirmAny) || [];
  if (!names.length) return true;
  return cookies.some((x) => site.domain.test(x.domain) && names.includes(x.name) && x.value);
}

// 仅复用浏览器里仍有效的 SSO 会话：在已打开的登出页点击登录按钮，等站点 cookie 回来再继续读取。
// 不自动填表、不处理验证码/同意弹窗；SSO 也失效时等待超时，由调用方按原因报 FAIL。
async function tryAutoLogin(c, site) {
  const cfg = site.autoLogin;
  const labels = cfg.labels || ["Sign in", "立即登录"];
  try {
    const findDeadline = Date.now() + (cfg.findButtonMs || 8000);
    let clicked = false;
    let evalResponded = false;
    while (Date.now() < findDeadline) {
      const expr = `(() => {
        const labels = ${JSON.stringify(labels)};
        const el = [...document.querySelectorAll("button,a")].find((e) => {
          const text = (e.innerText || "").trim();
          const r = e.getBoundingClientRect();
          return labels.includes(text) && r.width > 0 && r.height > 0 && !e.disabled;
        });
        if (!el) return "not_found";
        el.click();
        return "clicked";
      })()`;
      try {
        const r = await cmdT(c, "Runtime.evaluate", { expression: expr, returnByValue: true }, 5000);
        evalResponded = true;
        if (r.result && r.result.result && r.result.result.value === "clicked") {
          clicked = true;
          break;
        }
      } catch { /* 页面跳转/未就绪，下一轮再试 */ }
      await sleep(1000);
    }
    if (!clicked) {
      const reason = evalResponded ? "not_found" : "cdp_error";
      console.log(`[harvest] ${site.name}: auto-login ${reason === "not_found" ? "button not found" : "cdp_error"}`);
      return { ok: false, reason };
    }
    console.log(`[harvest] ${site.name}: clicked sign-in, waiting for SSO session`);
    const cookieDeadline = Date.now() + (cfg.cookieWaitMs || 20000);
    let pollResponded = false;
    while (Date.now() < cookieDeadline) {
      await sleep(1000);
      try {
        const gr = await cmdT(c, "Network.getAllCookies", {}, 5000);
        pollResponded = true;
        let cookies = gr.result && gr.result.cookies || [];
        if (hasRequiredCookie(cookies, site)) {
          // 等 cookie 写全并二次确认，避免只看到部分字段就推送残缺串。
          await sleep(2000);
          const gc = await cmdT(c, "Network.getAllCookies", {}, 5000);
          cookies = gc.result && gc.result.cookies || [];
          if (hasRequiredCookie(cookies, site) && hasConfirmCookie(cookies, site)) {
            console.log(`[harvest] ${site.name}: auto-login ok`);
            return { ok: true };
          }
        }
      } catch { /* 登录页跳转期间继续轮询 */ }
    }
    const reason = pollResponded ? "timed_out" : "cdp_error";
    console.log(`[harvest] ${site.name}: auto-login ${reason === "timed_out" ? "timed out" : "cdp_error"}`);
    return { ok: false, reason };
  } finally {
    // 登录可能把当前标签带去 account.mi.com；无论成败都带回站点页，供次日匹配和后续读取。
    try { await cmdT(c, "Page.navigate", { url: site.url }, 5000); } catch { }
  }
}

// harvestSite 返回 {文件名: 内容} 映射(多数站单文件;chatgpt 双文件)。
async function harvestSite(site) {
  const t = await ensurePage(site.url);
  const c = await cdp(t.webSocketDebuggerUrl);
  try {
    if (site.kind === "chatgpt") {
      // 页面上下文 fetch /api/auth/session(同源带 cookie)拿 accessToken
      // (session→access exchange 已失效,页面直取最可靠);session-token 走 cookie。
      const r = await cmdT(c, "Runtime.evaluate", {
        expression: `(async () => { try { const r = await fetch('/api/auth/session', { credentials: 'include' }); const j = await r.json(); return JSON.stringify({ at: j.accessToken || '' }); } catch (e) { return JSON.stringify({ at: '' }); } })()`,
        returnByValue: true,
        awaitPromise: true,
      }, 25000);
      const at = (JSON.parse(r.result.result.value) || {}).at || "";
      if (!at) throw new Error("no accessToken (logged out?)");
      const gr = await cmdT(c, "Network.getAllCookies");
      // NextAuth 大 cookie 分片:__Secure-next-auth.session-token.0/.1/... 按序拼接
      const parts = (gr.result.cookies || [])
        .filter((x) => /^__Secure-next-auth\.session-token(\.\d+)?$/.test(x.name))
        .sort((a, b) => {
          const na = parseInt((a.name.match(/\.(\d+)$/) || [])[1] || "0", 10);
          const nb = parseInt((b.name.match(/\.(\d+)$/) || [])[1] || "0", 10);
          return na - nb;
        });
      if (!parts.length || !parts[0].value) throw new Error("no session-token cookie (logged out?)");
      const sessValue = parts.map((x) => x.value).join("");
      return { [site.files.access]: at, [site.files.session]: sessValue };
    }
    let value = null;
    if (site.kind === "local") {
      value = await readLocal(c, site.keys);
      if (!value || value.length < 20) throw new Error("no token in localStorage");
      // 2026-09-05 deepseek 改版兼容:userToken 存 JSON 包裹({"value":...}),
      // 解包取真 token;裸字符串(旧版)原样使用
      if (site.jsonField) {
        try {
          const parsed = JSON.parse(value);
          if (parsed && typeof parsed[site.jsonField] === "string" && parsed[site.jsonField]) {
            value = parsed[site.jsonField];
          }
        } catch { /* 非 JSON(旧版裸 token):原样 */ }
      }
      if (site.jwt && !validJWT(value)) throw new Error("token expired/invalid JWT");
    } else {
      let gr = await cmdT(c, "Network.getAllCookies");
      let rel = (gr.result.cookies || []).filter((ck) => site.domain.test(ck.domain));
      const reqNames = site.requireAny || [site.require];
      let req = rel.find((x) => reqNames.includes(x.name) && x.value);
      let autoLoginReason = null;
      if (!req && site.autoLogin && AUTO_LOGIN_ENABLED) {
        console.log(`[harvest] ${site.name}: login cookie missing, trying SSO re-login`);
        const r = await tryAutoLogin(c, site);
        if (r.ok) {
          gr = await cmdT(c, "Network.getAllCookies");
          rel = (gr.result.cookies || []).filter((ck) => site.domain.test(ck.domain));
          req = rel.find((x) => reqNames.includes(x.name) && x.value);
        } else {
          autoLoginReason = r.reason;
        }
      }
      if (!req) {
        const suffix = autoLoginReason ? ` (logged out; SSO re-login failed: ${autoLoginReason})` : " (logged out?)";
        throw new Error(`no ${reqNames.join("/")} cookie${suffix}`);
      }
      value = site.assemble(rel);
    }
    return { [site.file]: value };
  } finally {
    c.close();
  }
}

// NUC 从 suspend 恢复时 network-online.target 可能仍显示 active，但路由尚未就绪；
// 显式等待 NAS SSH 可达，避免 deepseek 推送出现 Network is unreachable。
async function tcpReachable(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const done = (ok) => { s.destroy(); resolve(ok); };
    s.setTimeout(timeoutMs, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}
async function waitForNas(timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await tcpReachable("10.10.10.2", 22)) return true;
    await sleep(2000);
  }
  return false;
}
function shRetry(cmd, opts = {}, attempts = 4, delayMs = 3000) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return execSync(cmd, { shell: "/bin/bash", ...opts });
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) {
        console.log(`[harvest] ssh retry ${i + 1}/${attempts - 1}`);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delayMs);
      }
    }
  }
  throw lastErr;
}

function remoteMd5(file) {
  const out = shRetry(`ssh -o BatchMode=yes ${NAS} "md5sum '${DST}/${file}' 2>/dev/null | cut -d' ' -f1"`, { encoding: "utf8", timeout: 20000 });
  return out.trim();
}

function pushToken(file, content) {
  const remote = `${DST}/${file}`;
  // cat | ssh 直写(对齐 doubao-hook 通路);管道规避群晖 SFTP 兼容问题
  shRetry(`cat | ssh -o BatchMode=yes ${NAS} "cat > '${remote}'"`, {
    input: content + "\n",
    timeout: 20000,
  });
  shRetry(`ssh -o BatchMode=yes ${NAS} "chmod 644 '${remote}'"`, { timeout: 15000 }, 3, 2000);
}

// 本地 state 落盘:供同机后续任务使用(如 minimax-checkin 签到读当日 token),
// 免得签到再去 NAS 拉。state 属 600,与凭证红线一致。
const STATE_DIR = new URL("./state/", import.meta.url).pathname;
function saveState(file, content) {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(path.join(STATE_DIR, file), content + "\n", { mode: 0o600 });
  } catch (e) {
    console.log(`[harvest] state write failed for ${file}: ${e.message}`);
  }
}

console.log("[harvest]", new Date().toISOString(), "start");
if (!(await waitForNas())) console.log("[harvest] WARN 10.10.10.2:22 120s 内不可达，仍尝试提取(推送将重试)");
const failures = [];
for (const site of SITES) {
  try {
    const outputs = await harvestSite(site);
    for (const [file, value] of Object.entries(outputs)) {
      const md5 = createHash("md5").update(value + "\n").digest("hex");
      if (md5 === remoteMd5(file)) {
        saveState(file, value); // 幂等也要保证 state 最新(签到读它)
        console.log(`[harvest] ${site.name}/${file}: unchanged(幂等跳过)`);
        continue;
      }
      pushToken(file, value);
      saveState(file, value);
      console.log(`[harvest] ${site.name}/${file}: OK len=${value.length}(已推 NAS,E3 热加载生效)`);
    }
  } catch (e) {
    failures.push(`${site.name}: ${e.message}`);
    console.log(`[harvest] ${site.name}: FAIL ${e.message}`);
  }
}

// ── 失败告警(复用 keeper webhook;状态去重:失败集合未变不重复发)─────
const alertURL = process.env.CREDENTIAL_KEEPER_ALERT_URL || "";
if (failures.length > 0 || fs.existsSync(path.join(STATE_DIR, "last-harvest-failures.txt"))) {
  const key = failures.sort().join("; ");
  const prev = (() => { try { return fs.readFileSync(path.join(STATE_DIR, "last-harvest-failures.txt"), "utf8").trim(); } catch { return ""; } })();
  if (key !== prev && alertURL) {
    const text = failures.length > 0
      ? `[token-harvester] 提取失败: ${failures.join("; ")}`
      : "[token-harvestere] 恢复:全部站点提取成功";
    try {
      await fetch(alertURL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(10000),
      });
      console.log(`[harvest] alert sent: ${text.slice(0, 120)}`);
    } catch (e) {
      console.log(`[harvest] alert send failed: ${e.message}`);
    }
  }
  fs.writeFileSync(path.join(STATE_DIR, "last-harvest-failures.txt"), key);
}

console.log("[harvest]", new Date().toISOString(), "done");
process.exit(failures.length ? 1 : 0);
