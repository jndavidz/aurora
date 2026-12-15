#!/usr/bin/env bash
# 薄壳：文档 / 任务层 / 仓级检查的真源在 repos: dual-pc-infra/check/doc-checks/。
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
INFRA="${DUAL_PC_INFRA:-/mnt/d/_work/repos/dual-pc-infra}"
HERE="$INFRA/check/doc-checks"
[ -f "$HERE/run-doc-checks.sh" ] || { echo "找不到 $HERE/run-doc-checks.sh（用 DUAL_PC_INFRA 指定 dual-pc-infra 路径）" >&2; exit 2; }
exec bash "$HERE/run-doc-checks.sh" "$REPO"
