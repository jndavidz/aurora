#!/usr/bin/env bash
# wb-nuc-daily.sh —— NUC 每日批量任务唯一执行入口（无 timer，由 wb-nuc-jobd 触发）。
#
# 顺序：
#   1. 等 NAS SSH 与 Chrome CDP 就绪
#   2. 从 NAS /state 部署副本临时拉取豆包账号 Cookie（700 临时目录，退出清理）
#   3. 串行启动现有 aurora 四个 oneshot 服务
#   4. 运行豆包多账号隔离上下文 CDP 签到脚本
#   5. 原子写入 /var/lib/wb-nuc-daily/last_run.json，全部成功 exit 0，否则 exit 1
#
# 凭据红线：日志/结果/错误均不含 Cookie/token 原文。
set -uo pipefail
export TZ=Asia/Shanghai
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

NAS="zxsadmin@10.10.10.2"
ACCOUNTS_REMOTE="/volume2/docker/wb-daily2/state/doubao/accounts"
RESULT_DIR="/var/lib/wb-nuc-daily"
RESULT_FILE="$RESULT_DIR/last_run.json"
DOUBAO_SCRIPT="/opt/wb-nuc-daily/doubao_checkin.mjs"
DAY="$(date +%F)"
STARTED_AT="$(date '+%F %T')"
START_EPOCH="$(date +%s)"
TMP="$(mktemp -d /run/wb-nuc-daily.XXXXXX)"
chmod 700 "$TMP"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

mkdir -p "$RESULT_DIR" "$RESULT_DIR/state" "$RESULT_DIR/shots"
chmod 755 "$RESULT_DIR"
chmod 700 "$RESULT_DIR/state" "$RESULT_DIR/shots"

log() { echo "[wb-nuc-daily $DAY] $*"; }

ERRORS=()
add_err() { ERRORS+=("$1"); log "ERROR: $1"; }

wait_port() {
  local host="$1" port="$2" timeout_s="$3" end
  end=$(( $(date +%s) + timeout_s ))
  while [ "$(date +%s)" -lt "$end" ]; do
    if timeout 1 bash -c "cat < /dev/null > /dev/tcp/$host/$port" 2>/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}

log "start"
DEPS_OK=1
if ! wait_port 10.10.10.2 22 60; then
  add_err "NAS 10.10.10.2:22 60s 不可达"
  DEPS_OK=0
fi
if ! wait_port 127.0.0.1 9222 60; then
  add_err "Chrome CDP 127.0.0.1:9222 60s 不可达"
  DEPS_OK=0
fi

STEPS_PAIRS=""
DOUBAO_RC=99
DOUBAO_FILE="$TMP/doubao.json"
echo '{}' > "$DOUBAO_FILE"
chmod 600 "$DOUBAO_FILE"

pull_accounts() {
  local accounts_tmp="$1" list="" d name rc
  mkdir -p "$accounts_tmp"
  chmod 700 "$accounts_tmp"
  if ! list=$(ssh -o BatchMode=yes -o ConnectTimeout=5 "$NAS" \
      "find '$ACCOUNTS_REMOTE' -mindepth 2 -maxdepth 2 -type f -name cookies.json -printf '%h\n' 2>/dev/null | sort"); then
    add_err "拉取豆包账号列表失败"
    return 1
  fi
  local got=0
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    if [[ ! "$d" =~ ^/volume2/docker/wb-daily2/state/doubao/accounts/[A-Za-z0-9._-]+$ ]]; then
      add_err "跳过非法账号路径"
      continue
    fi
    name="${d##*/}"
    mkdir -p "$accounts_tmp/$name"
    chmod 700 "$accounts_tmp/$name"
    if ( umask 077; ssh -n -o BatchMode=yes -o ConnectTimeout=5 "$NAS" "cat '$d/cookies.json'" ) \
        > "$accounts_tmp/$name/cookies.json"; then
      chmod 600 "$accounts_tmp/$name/cookies.json"
      if [ -s "$accounts_tmp/$name/cookies.json" ]; then
        got=$((got + 1))
      else
        rm -f "$accounts_tmp/$name/cookies.json"
        add_err "账号 $name Cookie 为空"
      fi
    else
      rm -f "$accounts_tmp/$name/cookies.json"
      add_err "拉取账号 $name Cookie 失败"
    fi
  done <<< "$list"
  if [ "$got" -eq 0 ]; then
    add_err "未发现可用豆包账号 cookies"
    return 1
  fi
  return 0
}

if [ "$DEPS_OK" = "1" ]; then
  PULL_OK=0
  pull_accounts "$TMP/accounts" || PULL_OK=1

  for svc in credential-keeper.service token-harvester.service minimax-checkin.service harvest-report.service; do
    log "step start: $svc"
    timeout 180 systemctl start "$svc"
    rc=$?
    log "step end: $svc rc=$rc"
    STEPS_PAIRS="$STEPS_PAIRS $svc:$rc"
    if [ "$rc" -ne 0 ]; then
      add_err "$svc 失败 rc=$rc"
    fi
  done

  if [ "$PULL_OK" = "0" ]; then
    log "step start: doubao"
    timeout 180 /usr/bin/node "$DOUBAO_SCRIPT" \
      --accounts-dir "$TMP/accounts" \
      --state-dir "$RESULT_DIR/state" \
      --shots-dir "$RESULT_DIR/shots" \
      --json > "$DOUBAO_FILE"
    DOUBAO_RC=$?
    log "step end: doubao rc=$DOUBAO_RC"
    if [ "$DOUBAO_RC" -ne 0 ]; then
      add_err "豆包签到脚本失败 rc=$DOUBAO_RC"
    fi
  else
    DOUBAO_RC=1
  fi
else
  add_err "依赖未就绪，跳过所有任务"
fi

# 用 Python 组装最终结果（通过环境变量传非敏感摘要）
WB_NUC_ERRORS="$(printf '%s\n' "${ERRORS[@]}")" \
WB_DAY="$DAY" WB_STARTED="$STARTED_AT" WB_START_EPOCH="$START_EPOCH" \
WB_STEPS="$STEPS_PAIRS" WB_DOUBAO_RC="$DOUBAO_RC" \
WB_DOUBAO_FILE="$DOUBAO_FILE" WB_RESULT_FILE="$RESULT_FILE" \
WB_DEPS_OK="$DEPS_OK" python3 - <<'PY'
import datetime, json, os, time

def as_int(x, default=99):
    try: return int(x)
    except Exception: return default

started = os.environ.get("WB_STARTED", "")
start_epoch = as_int(os.environ.get("WB_START_EPOCH"), int(time.time()))
deps_ok = os.environ.get("WB_DEPS_OK") == "1"
steps = {}
for item in os.environ.get("WB_STEPS", "").split():
    if ":" in item:
        k, _, v = item.partition(":")
        steps[k] = as_int(v)
doubao_rc = as_int(os.environ.get("WB_DOUBAO_RC"), 99)
doubao = {}
try:
    with open(os.environ.get("WB_DOUBAO_FILE", ""), encoding="utf-8") as f:
        doubao = json.load(f)
except Exception as e:
    doubao = {"outcome": "failed", "error": "无法读取豆包结果: " + str(e)[:160]}
errors = [x for x in os.environ.get("WB_NUC_ERRORS", "").splitlines() if x]
if not isinstance(doubao, dict) or not doubao:
    doubao = {"outcome": "failed", "error": "豆包结果为空"}
    errors.append("豆包结果为空")
counts = doubao.get("counts") if isinstance(doubao, dict) else None
failed_accounts = (counts or {}).get("failed", 1) if isinstance(counts, dict) else 1
doubao_ok = doubao_rc == 0 and isinstance(counts, dict) and failed_accounts == 0 and bool(counts.get("success", 0) + counts.get("already", 0) + counts.get("skipped", 0))
if not doubao_ok and not any("豆包" in x for x in errors):
    errors.append(f"豆包签到失败 rc={doubao_rc} failed={failed_accounts}")
ok = bool(deps_ok and steps and all(v == 0 for v in steps.values()) and doubao_ok and not errors)
now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8)))
out = {
    "day": os.environ.get("WB_DAY", now.strftime("%Y-%m-%d")),
    "started_at": started,
    "finished_at": now.strftime("%Y-%m-%d %H:%M:%S"),
    "duration_s": round(time.time() - start_epoch, 1),
    "ok": ok,
    "deps_ok": deps_ok,
    "steps": steps,
    "doubao_rc": doubao_rc,
    "doubao": doubao,
    "errors": errors,
}
path = os.environ["WB_RESULT_FILE"]
tmp = path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)
    f.write("\n")
os.chmod(tmp, 0o644)
os.replace(tmp, path)
print("[wb-nuc-daily] result ok=%s steps=%s doubao_failed=%s errors=%s" % (ok, steps, failed_accounts, errors))
raise SystemExit(0 if ok else 1)
PY
RC=$?
log "done rc=$RC"
exit "$RC"