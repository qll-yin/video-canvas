package scripts_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// 在独立目录运行源码部署脚本，模拟镜像缓存、数据卷和备份失败，不接触宿主机 Docker。
const prodDocker = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_DIR/calls.log"
case "$1" in
  info) exit 0 ;;
  image) test -f "$FAKE_DIR/images"; exit $? ;;
  volume) if test -f "$FAKE_DIR/existing"; then echo volume; fi; exit 0 ;;
  compose) ;;
  *) exit 2 ;;
esac
case "$*" in
  *version*) exit 0 ;;
esac
cat > "$FAKE_DIR/override"
case "$*" in
  *pg_dump*) test ! -f "$FAKE_DIR/backup_error" || exit 1; printf PGDMP-data ;;
  *backup-cli*) printf 'SQLite format 3\000test' ;;
  *" build "*) touch "$FAKE_DIR/images" ;;
  *" up "*) touch "$FAKE_DIR/existing" ;;
esac
`

func prodEnv(t *testing.T) *env {
	t.Helper()
	e := newEnv(t)
	script, err := os.ReadFile("../../../../scripts/start-prod.sh")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(e.root, "scripts"), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(e.root, "scripts/start-prod.sh"), script, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(e.bin, "docker"), []byte(prodDocker), 0755); err != nil {
		t.Fatal(err)
	}
	return e
}

func (e *env) prod(args ...string) (string, error) {
	cmd := exec.Command("bash", append([]string{"scripts/start-prod.sh"}, args...)...)
	cmd.Dir = e.root
	cmd.Env = []string{"PATH=" + e.bin + ":" + os.Getenv("PATH"), "FAKE_DIR=" + e.fake, "HOME=" + e.root}
	out, err := cmd.CombinedOutput()
	return string(out), err
}

func TestStartProd(t *testing.T) {
	e := prodEnv(t)
	out, err := e.prod()
	if err != nil {
		t.Fatalf("%v %s", err, out)
	}
	calls := e.calls()
	for _, want := range []string{"video-canvas-prod", "-f docker-compose.yml", " build ", " up ", "--wait"} {
		if !strings.Contains(calls, want) {
			t.Fatalf("缺少 %q：%s", want, calls)
		}
	}
	for _, bad := range []string{"docker-compose.dev", "prune", "down -v", "pg_restore", "pg_dump"} {
		if strings.Contains(calls, bad) {
			t.Fatalf("全新部署不应执行 %q", bad)
		}
	}
	path := filepath.Join(e.root, ".prod", ".env")
	cfg, err := os.ReadFile(path)
	if err != nil || !strings.Contains(string(cfg), "https://video.7code.cc") ||
		!strings.Contains(string(cfg), "127.0.0.1:38080") {
		t.Fatal("应生成域名配置并仅监听本机")
	}
	seen := map[string]bool{}
	for _, key := range []string{"POSTGRES_PASSWORD", "APP_JWT_SECRET", "APP_AI_SECRET_KEY", "AGENT_SERVICE_TOKEN"} {
		_, value, ok := strings.Cut(string(cfg), key+"=")
		v, _, _ := strings.Cut(value, "\n")
		if !ok || len(v) < 32 || seen[v] || strings.Contains(out+calls, v) {
			t.Fatalf("%s 缺失、重复或出现在输出中", key)
		}
		seen[v] = true
	}
	e.set("calls.log", "")
	if out, err = e.prod(); err != nil || strings.Contains(e.calls(), " build ") {
		t.Fatalf("常规启动应复用本地镜像：%v %s", err, out)
	}
	if next, err := os.ReadFile(path); err != nil || string(next) != string(cfg) {
		t.Fatal("重启不能修改密钥")
	}
}

func TestStartProdRebuild(t *testing.T) {
	e := prodEnv(t)
	if out, err := e.prod(); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	e.set("calls.log", "")
	if out, err := e.prod("--build"); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	calls := e.calls()
	restart := strings.LastIndex(calls, " up ")
	for _, step := range []string{"pg_dump", " build "} {
		if pos := strings.Index(calls, step); pos < 0 || pos > restart {
			t.Fatalf("应在更新前执行 %s：%s", step, calls)
		}
	}
	e.set("calls.log", "")
	e.set("backup_error", "1")
	if _, err := e.prod("--build"); err == nil || strings.Contains(e.calls(), " up -d --no-build") {
		t.Fatal("数据库备份失败时不能部署新版本")
	}
	e.set("calls.log", "")
	if _, err := e.prod(); err == nil || strings.Contains(e.calls(), " up -d --no-build") {
		t.Fatal("备份失败后不能通过普通启动跳过备份")
	}
}

func TestStartProdGuard(t *testing.T) {
	e := prodEnv(t)
	if _, err := e.prod("--migrate-dev"); err == nil {
		t.Fatal("不支持开发版迁移")
	}
	e.set("existing", "1")
	if _, err := e.prod(); err == nil || strings.Contains(e.calls(), " up ") {
		t.Fatal("已有生产卷时不能重新生成主密钥")
	}
}

func TestStartProdRemote(t *testing.T) {
	e := prodEnv(t)
	if out, err := e.prod("--init"); err != nil || strings.Contains(e.calls(), " up ") {
		t.Fatalf("只生成配置：%v %s", err, out)
	}
	file := filepath.Join(e.root, ".prod", ".env")
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, append(data, "APP_DATABASE_DSN=postgresql://remote.invalid/test\n"...), 0600); err != nil {
		t.Fatal(err)
	}
	if out, err := e.prod(); err != nil || strings.Contains(out+e.calls(), "remote.invalid") {
		t.Fatal("远程部署失败或连接串被记录")
	}
	overlay, err := os.ReadFile(filepath.Join(e.fake, "override"))
	if err != nil || !strings.Contains(string(overlay), "depends_on: !override") {
		t.Fatal("远程模式不能依赖本地 PostgreSQL")
	}
	for _, flag := range []string{"--logs", "--stop"} {
		e.set("calls.log", "")
		if _, err := e.prod(flag); err != nil || strings.Contains(e.calls(), " up ") ||
			!strings.Contains(e.calls(), " "+strings.TrimPrefix(flag, "--")) {
			t.Fatalf("%s 只能操作已有的生产项目：%v", flag, err)
		}
	}
}
