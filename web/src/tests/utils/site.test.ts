import { test, expect } from "bun:test";
import { defaults, useSite, palette, canIndex } from "@/store/site";
import { homePageTitle, canvasPageTitle } from "@/utils/page-title";
import { siteProblem } from "@/utils/admin/site";

test("标题使用站点资料，作品名不被改写", () => {
  try {
    useSite.setState({ ...defaults, name: "新站", seo_title: "新站 · AI 影像" });
    expect(canvasPageTitle("登录")).toBe("登录 - 新站");
    expect(homePageTitle("/")).toBe("新站 · AI 影像");
    expect(homePageTitle("/assets")).toBe("资产 - 新站");
  } finally {
    useSite.setState(defaults);
  }
});
test("品牌设置校验空白名称、站点来源和图片，默认值可以保存", () => {
  expect(siteProblem(defaults)).toBe("");
  expect(siteProblem({ ...defaults, name: " " })).toBeTruthy();
  expect(siteProblem({ ...defaults, url: "http://example.org" })).toBeTruthy();
  expect(siteProblem({ ...defaults, logo: "//evil.org" })).toBeTruthy();
  expect(siteProblem({ ...defaults, logo: "/files/static.png" })).toBe("");
  expect(siteProblem({ ...defaults, url: "https://abc.org/foo" })).toBeTruthy();
});
test("浅色和深色中的强调色均有明暗适配", () => {
  expect(palette("#000000").dark).not.toEqual("rgb(0 0 0)");
  expect(palette("#ffffff").light).not.toEqual("rgb(255 255 255)");
});

test("允许索引只适用于公开入口，回调参数、个人页面和关闭收录时均禁用", () => {
  for (const path of ["/", "/login"]) expect(canIndex(path, true)).toBe(true);
  for (const path of [
    "/login?next=/admin",
    "/seven/callback",
    "/profile",
    "/admin/settings/site",
    "/canvas/42",
    "/login#code",
  ])
    expect(canIndex(path, true)).toBe(false);
  expect(canIndex("/", false)).toBe(false);
});
