/** 本标签页独立保存登录请求。授权码放在 URL 片段内，不进入服务端日志。 */
export const SEVEN_PENDING = "seven.pending";
export const SEVEN_PROOF = "seven.proof";
export type SevenAction = "login" | "bind" | "verify";
function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
function random() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** 保存一次性随机状态与 PKCE 校验值。浏览器只向网关传递摘要。 */
export async function startSeven(
  origin: string,
  action: SevenAction,
  next = "/",
  options: { prompt?: boolean; navigate?: (url: string) => void } = {},
) {
  const verifier = random();
  const state = random();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  sessionStorage.setItem(
    SEVEN_PENDING,
    JSON.stringify({ state, verifier, action, created: Date.now(), next }),
  );
  const url = new URL("/oauth/canvas/authorize", origin);
  url.searchParams.set("canvas", base64url(new Uint8Array(digest)));
  url.searchParams.set("state", state);
  url.searchParams.set("redirect_uri", window.location.origin + "/seven/callback");
  if (options.prompt) url.searchParams.set("prompt", "consent");
  if (options.navigate) options.navigate(url.href);
  else window.location.assign(url.href);
  return url;
}

/** 仅允许本次请求，禁止外部返回地址。 */
export function parseSevenReturn(hash: string, stored: string | null, now: number) {
  if (!stored) return null;
  try {
    const p = JSON.parse(stored) as {
      verifier: string;
      state: string;
      created: number;
      action: SevenAction;
      next?: string;
    };
    const params = new URLSearchParams(hash.slice(1));
    const code = params.get("code") ?? "";
    const denied = params.get("error") === "access_denied" && !params.has("code");
    const token = /^[A-Za-z0-9_-]{43}$/;
    if (
      (!denied && (params.has("error") || !token.test(code))) ||
      !token.test(p.verifier) ||
      !token.test(p.state) ||
      p.state !== params.get("state") ||
      !Number.isFinite(p.created) ||
      now < p.created ||
      now - p.created > 600000 ||
      !["login", "bind", "verify"].includes(p.action)
    )
      return null;
    const next =
      p.next?.startsWith("/") &&
      !p.next.startsWith("//") &&
      !p.next.includes("\\") &&
      ![...p.next].some((c) => c.charCodeAt(0) < 32)
        ? p.next
        : "/";
    return { code, denied, verifier: p.verifier, action: p.action, next };
  } catch {
    return null;
  }
}
