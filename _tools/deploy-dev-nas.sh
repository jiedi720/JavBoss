#!/bin/bash
# 把当前 JavBoss 源码构建并部署到 NAS 的 Dev 容器（8656）。
# 每次代码更新后刷新 Dev 版，上游合并后也走这一条。
#
# 用法: bash _tools/deploy-dev-nas.sh [--skip-web]
set -euo pipefail

REPO="/e/Agent/WorkBuddyData/WorkBuddy WorkSpace/2026-11-13-17-36-59/JavBoss"
NASSKILL="/c/Users/jiedi/.workbuddy/skills/nas-ssh-ops"
WSL_DISTRO="DEXCS2025"
WINBUILD="C:\\Users\\jiedi\\AppData\\Local\\Temp"
SHBUILD="/c/Users/jiedi/AppData/Local/Temp/build-javboss-dev.sh"

SKIP_WEB=0
if [ "${1:-}" = "--skip-web" ]; then SKIP_WEB=1; fi

echo "==> 1/6 构建前端"
if [ "$SKIP_WEB" = "0" ]; then
  ( cd "$REPO/web" && npm run build 2>&1 | tail -5 )
else
  echo "    跳过（沿用现有 dist）"
fi

echo "==> 2/6 打包前端"
tar -czf /c/Users/jiedi/AppData/Local/Temp/javboss-dist.tar.gz -C "$REPO/web/dist" .

echo "==> 3/6 编译 Linux 后端（WSL $WSL_DISTRO）"
cat > "$SHBUILD" <<'EOS'
#!/bin/bash
set -e
cd "/mnt/e/Agent/WorkBuddyData/WorkBuddy WorkSpace/2026-11-13-17-36-59/JavBoss"
export PATH=/tmp/go/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export GOPROXY=https://goproxy.cn,direct
export GOCACHE=/tmp/gocache-dev
export GOFLAGS=-mod=mod
CGO_ENABLED=1 GOOS=linux GOARCH=amd64 go build -trimpath \
  -ldflags="-s -w -X main.buildMode=release" -o /tmp/javboss-dev ./cmd/server
cp /tmp/javboss-dev /mnt/c/Users/jiedi/AppData/Local/Temp/javboss-dev-linux
file /tmp/javboss-dev
EOS
MSYS_NO_PATHCONV=1 wsl -d "$WSL_DISTRO" -- bash /mnt/c/Users/jiedi/AppData/Local/Temp/build-javboss-dev.sh 2>&1 \
  | tr -d '\000' | grep -v "^wsl:" | tail -3 || true

echo "==> 4/6 上传到 NAS"
cd "$NASSKILL/scripts"
MSYS_NO_PATHCONV=1 python nas.py -r --put "$WINBUILD\\javboss-dev-linux" /volume1/docker/javboss/dev/javboss 2>&1 | tail -1
MSYS_NO_PATHCONV=1 python nas.py -r --put "$WINBUILD\\javboss-dist.tar.gz" /volume1/docker/javboss/dev/dist.tar.gz 2>&1 | tail -1

echo "==> 5/6 解包并修正权限（上传会丢执行位）"
MSYS_NO_PATHCONV=1 python nas.py -r 'cd /volume1/docker/javboss/dev && chmod 755 javboss && rm -rf dist && mkdir -p dist && tar -xzf dist.tar.gz -C dist && test -f dist/index.html && echo "    dist OK"' 2>&1 | tail -2

echo "==> 6/6 重启 Dev 容器并验证"
MSYS_NO_PATHCONV=1 python nas.py -r 'docker restart javboss-dev >/dev/null 2>&1; sleep 12; docker ps --format "{{.Names}}|{{.Status}}|{{.Ports}}" | grep javboss-dev; curl -s -o /dev/null -w "    8656(Dev)=%{http_code}  " -m 10 http://127.0.0.1:8656/; curl -s -o /dev/null -w "8655(原版)=%{http_code}\n" -m 10 http://127.0.0.1:8655/' 2>&1 | tail -3

echo "完成。Dev: http://192.168.66.88:8656   原版: http://192.168.66.88:8655"
