#!/usr/bin/env node
// NUC 固定任务 HTTP 接口（零依赖）。
//
// 定位：NUC 仅暴露一个固定动作 —— 启动 wb-nuc-daily.service。不接受任意命令参数，
// 只允许 NAS 10.10.10.2 访问，所有请求须带 Bearer token（令牌在 /etc/wb-nuc-jobd.env，
// 权威副本登记在 api-secrets/nas/wb-daily/，不进日志）。
//
// 端点:
//   GET  /health    服务与任务运行状态
//   GET  /v1/status 最近一次运行结果
//   POST /v1/run    触发一次 wb-nuc-daily.service 并等待完成，返回结果 JSON
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

const TOKEN = process.env.WB_NUC_JOB_TOKEN || "";
const HOST = process.env.WB_NUC_JOB_HOST || "10.10.10.3";
const PORT = parseInt(process.env.WB_NUC_JOB_PORT || "8798", 10);
const ALLOWED_IPS = new Set(
  (process.env.WB_NUC_ALLOWED_IPS || "10.10.10.2")
    .split(",").map((s) => s.trim()).filter(Boolean)
);
const JOB_SERVICE = process.env.WB_NUC_JOB_SERVICE || "wb-nuc-daily.service";
const RESULT_FILE = process.env.WB_NUC_RESULT_FILE || "/var/lib/wb-nuc-daily/last_run.json";
const JOB_TIMEOUT_MS = parseInt(process.env.WB_NUC_JOB_TIMEOUT_MS || "320000", 10);
const SUDO = "/usr/bin/sudo";
const SYSTEMCTL = "/usr/bin/systemctl";

if (!TOKEN) {
  console.error("[jobd] FATAL WB_NUC_JOB_TOKEN 未配置");
  process.exit(1);
}

let running = false;
let startedAt = null;
let startedMs = 0;

function log(msg) {
  console.log(`[jobd ${new Date().toISOString()}] ${msg}`);
}

function normalizeIp(addr) {
  if (!addr) return "";
  return addr.startsWith("::ffff:") ? addr.slice(7) : addr;
}

function tokenOk(header) {
  const h = String(header || "");
  if (!h.startsWith("Bearer ")) return false;
  const got = Buffer.from(h.slice(7), "utf8");
  const want = Buffer.from(TOKEN, "utf8");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

function readLastResult() {
  try {
    if (!fs.existsSync(RESULT_FILE)) return null;
    const st = fs.statSync(RESULT_FILE);
    const data = JSON.parse(fs.readFileSync(RESULT_FILE, "utf8"));
    return { mtime_ms: st.mtimeMs, mtime: st.mtime.toISOString(), result: data };
  } catch (e) {
    return { error: String(e.message || e).slice(0, 200) };
  }
}

function sendJson(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj), "utf8");
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function runJob() {
  return new Promise((resolve) => {
    const beginMs = Date.now();
    running = true;
    startedAt = new Date().toISOString();
    startedMs = beginMs;
    log(`run start service=${JOB_SERVICE}`);
    execFile(SUDO, ["-n", SYSTEMCTL, "start", JOB_SERVICE], {
      timeout: JOB_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      env: { PATH: "/usr/sbin:/usr/bin:/sbin:/bin", LANG: "C.UTF-8" },
    }, (err, stdout, stderr) => {
      const finishedMs = Date.now();
      const finishedAt = new Date().toISOString();
      let resultInfo = readLastResult();
      const fresh = resultInfo && resultInfo.result &&
        (!resultInfo.mtime_ms || resultInfo.mtime_ms >= beginMs - 2000);
      const result = fresh ? resultInfo.result : null;
      const rc = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      const ok = !err && !!result && result.ok === true;
      const errText = err ? String(stderr || err.message || "").trim().slice(0, 500) : "";
      log(`run end ok=${ok} rc=${rc} seconds=${((finishedMs - beginMs) / 1000).toFixed(1)}`);
      running = false;
      resolve({
        ok,
        exit_code: rc,
        started_at: startedAt,
        finished_at: finishedAt,
        seconds: Number(((finishedMs - beginMs) / 1000).toFixed(1)),
        result,
        error: ok ? null : (errText || (result ? null : "result file missing or stale")),
      });
    });
  });
}

const server = http.createServer((req, res) => {
  const ip = normalizeIp(req.socket.remoteAddress);
  if (!ALLOWED_IPS.has(ip)) {
    log(`reject ip=${ip} path=${req.url}`);
    req.resume();
    return sendJson(res, 403, { ok: false, code: "FORBIDDEN_IP" });
  }
  if (!tokenOk(req.headers.authorization)) {
    log(`reject auth ip=${ip} path=${req.url}`);
    req.resume();
    return sendJson(res, 401, { ok: false, code: "UNAUTHORIZED" });
  }
  const u = new URL(req.url, "http://localhost");
  req.resume();

  if (u.pathname === "/health" && req.method === "GET") {
    return sendJson(res, 200, {
      ok: true,
      host: os.hostname(),
      service: JOB_SERVICE,
      running,
      started_at: startedAt,
      now: new Date().toISOString(),
    });
  }
  if (u.pathname === "/v1/status" && req.method === "GET") {
    return sendJson(res, 200, {
      ok: true,
      running,
      started_at: startedAt,
      last: readLastResult(),
    });
  }
  if (u.pathname === "/v1/run" && req.method === "POST") {
    if (running) {
      return sendJson(res, 409, { ok: false, code: "BUSY", started_at: startedAt });
    }
    runJob().then((out) => sendJson(res, 200, out)).catch((e) => {
      running = false;
      sendJson(res, 500, { ok: false, code: "INTERNAL", error: String(e.message || e).slice(0, 300) });
    });
    return;
  }
  return sendJson(res, 404, { ok: false, code: "NOT_FOUND" });
});

server.listen(PORT, HOST, () => {
  log(`listening on http://${HOST}:${PORT} allowed=${[...ALLOWED_IPS].join(",")}`);
});

function shutdown() {
  log("shutdown");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);