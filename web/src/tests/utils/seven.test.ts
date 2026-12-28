import { expect, test } from "bun:test";
import { parseSevenReturn, startSeven } from "@/utils/seven";
test("授权走独立页面，拒绝必须匹配原有会话", async () => {
  const { installDom } = await import("@/tests/helpers/dom");
  const dom = await installDom();
  try {
    const url = await startSeven("https://ai.example.com", "login", "/", {
      navigate: () => {},
      prompt: true,
    });
    expect(url.pathname).toBe("/oauth/canvas/authorize");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("redirect_uri")).toBe(window.location.origin + "/seven/callback");
    const state = url.searchParams.get("state");
    const pending = sessionStorage.getItem("seven.pending");
    expect(
      parseSevenReturn("#error=access_denied&state=" + state, pending, Date.now())?.denied,
    ).toBe(true);
    expect(parseSevenReturn("#error=access_denied&state=wrong", pending, Date.now())).toBeNull();
  } finally {
    dom.restore();
  }
});
test("兑换授权回调要求匹配本标签页的 state 和时效", () => {
  const state = "a".repeat(43);
  const code = "b".repeat(43);
  const pending = JSON.stringify({ state, verifier: state, created: 1000, action: "login" });
  expect(parseSevenReturn("#code=" + code + "&state=" + state, pending, 2000)?.code).toBe(code);
  expect(parseSevenReturn("#code=" + code + "&state=" + code, pending, 2000)).toBeNull();
  expect(parseSevenReturn("#code=" + code + "&state=" + state, pending, 1000000)).toBeNull();
  expect(parseSevenReturn("#code=" + code + "&state=" + state, null, 2000)).toBeNull();
});
