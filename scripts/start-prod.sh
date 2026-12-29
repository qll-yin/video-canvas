#!/usr/bin/env bash
# 从当前源码部署。用法：bash scripts/start-prod.sh [--build|--init|--logs|--stop]
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."

usage() {
  cat <<'EOF'
用法：bash scripts/start-prod.sh [选项]
  不带参数   首次构建并启动，以后复用本机镜像
  --build    用当前源码重新构建并启动（已有生产数据时先备份数据库）
  --init     只初始化 .prod/.env，便于先修改域名、端口或远程数据库
  --logs     查看生产日志
  --stop     停止生产服务，保留数据
EOF
}
fail() { echo "[错误] $*" >&2; exit 1; }
[ "$#" -le 1 ] || { usage; exit 2; }
case "${1:-}" in
  ""|--build|--init|--logs|--stop) ;;
  -h|--help) usage; exit 0 ;;
  *) usage; exit 2 ;;
esac

project=video-canvas-prod
config=.prod/.env
docker compose version >/dev/null || fail "需要 Docker Compose v2.24.4 或更新版本"
docker info >/dev/null || fail "Docker 未启动或当前用户无权访问"
volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$project")
if [ ! -f "$config" ]; then
  [ -z "$volumes" ] || fail "检测到已有生产卷，请先从备份恢复 $config，避免丢失凭证"
  case "${1:-}" in --logs|--stop) fail "尚未部署" ;; esac
  mkdir -p .prod
  # 只上传这一个脚本时，也要让 Git 忽略配置和备份。
  [ -f .prod/.gitignore ] || printf '*\n' > .prod/.gitignore
  # 在同一目录生成完整配置后才发布，避免中断或并发启动覆盖已有密钥。
  tmp=$(mktemp .prod/init.XXXXXX)
  trap 'rm -f "$tmp"' EXIT
  for key in POSTGRES_PASSWORD APP_JWT_SECRET APP_AI_SECRET_KEY AGENT_SERVICE_TOKEN; do
    secret=$(openssl rand -hex 32) || fail "需要 openssl 生成随机密钥"
    printf '%s=%s\n' "$key" "$secret" >> "$tmp"
  done
  cat >> "$tmp" <<'EOF'
APP_SERVER_ALLOWED_ORIGINS=https://video.7code.cc
WEB_PORT=127.0.0.1:38080
# 使用远程 PostgreSQL 时取消下一行注释，填写 URL 格式的连接串。
# APP_DATABASE_DSN=postgresql://user:password@host:5432/video_canvas?sslmode=require
EOF
  ln "$tmp" "$config"
  echo "已生成 $config，请安全备份。"
fi
[ "${1:-}" != --init ] || { echo "配置文件：$config"; exit 0; }

# 独立于开发版与上游镜像部署。密钥和端口以生产配置文件为准。
unset COMPOSE_PROFILES APP_DATABASE_DSN APP_JWT_SECRET APP_AI_SECRET_KEY AGENT_SERVICE_TOKEN
unset POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB WEB_PORT APP_SERVER_ALLOWED_ORIGINS
remote=
if grep -q '^APP_DATABASE_DSN=' "$config"; then
  grep -Eq '^APP_DATABASE_DSN=postgres(ql)?://.+' "$config" || fail "请填写 PostgreSQL URL 或注释掉 APP_DATABASE_DSN"
  remote='    environment:
      APP_DATABASE_DSN: ${APP_DATABASE_DSN:?缺少远程数据库地址}
    depends_on: !override
      redis: {condition: service_healthy}
      plugin-runner: {condition: service_healthy}'
fi

# 复用生产版的 Nginx、服务隔离、健康检查和数据卷。两个后端进程共用同一镜像。
compose() {
  docker compose -p "$project" --env-file "$config" -f docker-compose.yml -f - "$@" <<EOF
services:
  backend:
    image: $project-backend:local
    pull_policy: never
    build: {context: ., dockerfile: backend/Dockerfile}
$remote
  plugin-runner:
    image: $project-backend:local
    pull_policy: never
  web:
    image: $project-web:local
    pull_policy: never
    build: ./web
    healthcheck:
      test: ["CMD", "wget", "-q", "--spider", "http://127.0.0.1/"]
      interval: 5s
      retries: 12
  agent:
    image: $project-agent:local
    pull_policy: never
    build: ./agent
  postgres:
    environment:
      BACKUP_DSN: \${APP_DATABASE_DSN:-}
EOF
}

case "${1:-}" in
  --logs) compose logs --tail=100 -f; exit ;;
  --stop) compose stop; exit ;;
esac

backup() {
  mkdir -p .prod/backups
  local dir
  dir=$(mktemp -d ".prod/backups/$(date +%Y%m%d-%H%M%S).XXXXXX")
  echo "==> 备份到 $dir"
  if [ -n "$remote" ]; then
    compose run --rm --no-deps -T --entrypoint sh postgres -ec 'pg_dump -Fc "$BACKUP_DSN"' > "$dir/postgres.dump"
  else
    compose up -d --wait --wait-timeout 90 postgres
    compose exec -T postgres pg_dump -U postgres -Fc video_canvas > "$dir/postgres.dump"
  fi
  [ "$(head -c 5 "$dir/postgres.dump")" = PGDMP ] || fail "数据库备份无效，已中止更新"
  compose run --rm --no-deps -T --entrypoint sh agent -ec '
    if [ -f /data/agent.sqlite ]; then
      node dist/backup-cli.js /tmp/agent.sqlite >&2
      cat /tmp/agent.sqlite
    fi' > "$dir/agent.sqlite"
}

compose config -q
# 构建会改写本地镜像标签。上次构建或备份中断时，普通启动也要重新完成这两步。
if [ "${1:-}" = --build ] || [ -f .prod/build-pending ] ||
  ! docker image inspect "$project-backend:local" "$project-web:local" "$project-agent:local" >/dev/null 2>&1; then
  touch .prod/build-pending
  echo "==> 从当前源码构建生产镜像"
  compose build backend web agent
  if [ -n "$volumes" ]; then backup; fi
  rm -f .prod/build-pending
fi

# 显式指定服务，使用远程数据库时不启动本地 PostgreSQL。
compose up -d --no-build --wait --wait-timeout 240 backend plugin-runner redis agent web
echo "==> 生产服务已就绪"
compose port web 80
