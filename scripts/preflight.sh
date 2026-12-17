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

if [ "${PREFLIGHT_SKIP_IMAGE:-0}" = "1" ]; then
  echo "=== 镜像新鲜度：SKIP（PREFLIGHT_SKIP_IMAGE=1；构建/部署脚本重建后须复检）==="
else
echo "=== 镜像新鲜度（运行镜像 vs 仓库 HEAD）==="
# 判据：运行镜像构建时间不得早于「影响镜像产物的最后一次仓库提交」。
CODE_PATHS=('*.go' go.mod go.sum Dockerfile)
last_ct=$(git -C "$REPO" log -1 --format=%ct -- "${CODE_PATHS[@]}" 2>/dev/null || true)
last_desc=$(git -C "$REPO" log -1 --format='%h %ci %s' -- "${CODE_PATHS[@]}" 2>/dev/null || true)
img_id=$(ssh -o BatchMode=yes "$NAS" "/usr/local/bin/docker inspect aurora --format '{{.Image}}'" 2>/dev/null || true)
if [ -z "$img_id" ]; then
  echo "WARN: 读不到 NAS 容器 aurora 镜像 ID（跳过镜像新鲜度检查）"
else
  img_created=$(ssh -o BatchMode=yes "$NAS" "/usr/local/bin/docker image inspect $img_id --format '{{.Created}}'" 2>/dev/null || true)
  img_ts=$(date -u -d "$img_created" +%s 2>/dev/null || true)
  if [ -z "$last_ct" ] || [ -z "$img_ts" ]; then
    echo "WARN: 无法解析镜像时间/仓库提交时间（跳过镜像新鲜度检查）"
  elif [ "$img_ts" -ge "$last_ct" ]; then
    echo "OK  镜像（$img_created）不早于仓库代码最后提交（$last_desc）"
  else
    echo "🔴 运行镜像（$img_created）早于仓库代码最后提交：$last_desc"
    echo "     → 镜像落后于仓库 HEAD，先按 scripts/deploy_nas.sh 重新构建部署"
    rc=1
  fi
fi
fi

if [ "$rc" -ne 0 ]; then echo "❌ 禁止部署：先回写仓库 / 补 token / 重建镜像"; fi
exit "$rc"
