#!/bin/bash
# aurora NAS 部署前置：以代码库为唯一权威，校验 compose 漂移与必填 token。
#
# 规则（2026-12-17 全仓统一）：仓库 docker-compose.nas.yml 是形态唯一来源；
# NAS 出现仓库没有的配置行 = 漂移，先回写仓库再部署；token 值只以文件存在于 NAS
# （tokens/ 与 tokens-state/，不入库）。
# 用法：bash scripts/preflight.sh   （WSL 侧）
# 退出码：0 = 可部署；1 = 漂移或 token 缺失。
set -u
NAS=${NAS:-zxsadmin@10.10.10.2}
DIR=${DIR:-/volume2/docker/aurora}
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/.." && pwd)
rc=0

echo "=== preflight: repo docker-compose.nas.yml vs NAS $DIR/docker-compose.yml ==="
tmp=$(mktemp)
if ssh -o BatchMode=yes "$NAS" "cat $DIR/docker-compose.yml" > "$tmp" 2>/dev/null; then
  d=$(mktemp)
  diff -u "$REPO/docker-compose.nas.yml" "$tmp" > "$d" 2>/dev/null || true
  lost=$(grep -E '^\+[^+]' "$d" | sed 's/^+//' | grep -vE '^[[:space:]]*(#|$)' || true)
  if [ -n "$lost" ]; then
    echo "🔴 docker-compose.yml: NAS 有仓库没有的内容（漂移，先回写仓库）："
    echo "$lost" | sed 's/^/    /'
    rc=1
  else
    echo "OK  docker-compose.yml: 无 NAS 独有内容"
  fi
  rm -f "$d"
else
  echo "WARN: 读不到 NAS compose（首次部署或 SSH 不通，跳过漂移检查）"
fi
rm -f "$tmp"

echo "=== 必填 token 文件（值不入库；缺文件 = 功能静默失败）==="
for f in tokens/session_tokens.txt; do
  if ssh -o BatchMode=yes "$NAS" "[ -s $DIR/$f ]" 2>/dev/null; then
    echo "OK   $f"
  else
    echo "🔴 缺 $f（首次部署由 TOKEN_SRC 播种；检查 deploy_nas.sh 的 TOKEN_SRC）"
    rc=1
  fi
done

if [ "$rc" -ne 0 ]; then echo "❌ 禁止部署：先回写仓库 / 补 token"; fi
exit "$rc"
