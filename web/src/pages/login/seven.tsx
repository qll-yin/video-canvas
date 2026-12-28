import { useCallback, useEffect, useRef, useState } from "react";
import { sevenAuth, sevenConfig } from "@/api/seven";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseSevenReturn, SEVEN_PENDING, SEVEN_PROOF, startSeven } from "@/utils/seven";
import { getToken, setToken } from "@/utils/storage/token";

/** 入口和回调共用一个过渡页。首次绑定需额外验证现有画布账号密码。 */
export function SevenRedirect({ start = false }: { start?: boolean }) {
  const [request] = useState(() =>
    parseSevenReturn(location.hash, sessionStorage.getItem(SEVEN_PENDING), Date.now()),
  );
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState("");
  const started = useRef(false);
  const finish = useCallback(
    async (secret?: string) => {
      if (!request || (request.action === "login") === !!getToken()) {
        setFailed(true);
        return;
      }
      setBusy(true);
      try {
        const res = await sevenAuth(request.action, {
          code: request.code,
          verifier: request.verifier,
          password: secret,
        });
        if (res.login) setToken(res.login.token, res.login.expire_at, res.login.role);
        sessionStorage.setItem(SEVEN_PROOF, res.proof);
        location.replace(request.action === "login" ? request.next : "/profile?tab=credits");
      } catch {
        setFailed(true);
      }
    },
    [request],
  );
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (start) {
      const prompt = new URLSearchParams(location.search).get("prompt") === "consent";
      const loggedIn = !!getToken();
      if (loggedIn && !prompt) {
        location.replace("/");
        return;
      }
      void sevenConfig()
        .then(async (cfg) =>
          cfg.origin
            ? startSeven(cfg.origin, loggedIn ? "verify" : "login", "/", { prompt })
            : location.replace("/login"),
        )
        .catch(() => setFailed(true));
      return;
    }
    sessionStorage.removeItem(SEVEN_PENDING);
    history.replaceState(history.state, "", location.pathname);
    if (!request?.denied && request?.action !== "bind") queueMicrotask(() => void finish());
  }, [start, request, finish]);
  return (
    <main className="bg-background flex min-h-svh items-center justify-center p-6">
      <div className="bg-card ring-border grid w-full max-w-sm gap-4 rounded-2xl p-6 ring-1">
        <h1 className="text-lg font-semibold">7Code 账号</h1>
        {failed || (!start && request?.denied) ? (
          <>
            {request?.denied ? (
              <p role="status">已取消本次授权，账号和余额均未变更。</p>
            ) : (
              <p role="alert">验证未完成或授权已过期，请重新发起。</p>
            )}
            <Button
              onClick={() => location.replace(getToken() ? "/profile?tab=credits" : "/login")}
            >
              返回
            </Button>
          </>
        ) : !start && request?.action === "bind" ? (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void finish(password);
            }}
          >
            <p className="text-muted-foreground text-sm">
              确认绑定当前画布账号。请在一分钟内输入画布密码，绑定后可使用 7Code 登录。
            </p>
            <Input
              aria-label="画布密码"
              type="password"
              placeholder="画布密码"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Button disabled={busy}>确认绑定</Button>
          </form>
        ) : (
          <p role="status">正在验证登录状态…</p>
        )}
      </div>
    </main>
  );
}
