import { test, expect } from "bun:test";
import translations from "@/i18n/catalog.json";
import { uiText, selectLanguage } from "@/i18n/ui";
import { localizeUI } from "../../../build/localize-ui";

test("语言偏好优先，中文地区和英文正确回退", () => {
  expect(selectLanguage("en", "zh-TW")).toBe("en");
  expect(selectLanguage(null, "zh-HK")).toBe("zh-TW");
  expect(selectLanguage(null, "en-GB")).toBe("en");
  expect(selectLanguage(null, "de")).toBe("zh-CN");
  expect(uiText("登录", "en")).toBe("Sign in");
  expect(uiText("视频生成", "zh-TW")).toBe("影片生成");
  expect(uiText("我的原创作品甲", "en")).toBe("我的原创作品甲");
});
test("只翻译界面文案，保留表单值、用户输入和生成提示词", () => {
  const src =
    '<button title="登录" value="提交" onClick={()=>send("生成")}>{project.name}登录</button>';
  const out = localizeUI(src, "/src/components/demo.tsx")!;
  expect(out).toContain('__siteText("登录")');
  expect(out).toContain('value="提交"');
  expect(out).toContain('send("生成")');
  expect(out).toContain("{project.name}");
  expect(localizeUI(src, "/src/pages/admin/users/index.tsx")).toBeUndefined();
});

test("繁体和英文保留每一个插值，订单和授权用语不混用", () => {
  const slots = (s: string) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();
  for (const [key, row] of Object.entries(translations)) {
    for (const text of row) {
      expect(slots(text)).toEqual(slots(key));
    }
  }
  expect(uiText("兑换 {0} 积分", "en")).toBe("Get {0} credits");
  expect(uiText("站点设置", "zh-TW")).toBe("網站設定");
  expect(uiText("自动兑换已关闭", "en")).toBe("Auto exchange disabled");
});
test("模板插值保持原求值次序，后台接口和数据字段不参与翻译", () => {
  const s = '<div title={`已导入「${name}」`}><input value="登录" data-id="登录" />{content}</div>';
  const result = localizeUI(s, "E:/web/src/pages/home/test.tsx");
  expect(result).toContain('__siteFormat("已导入「{0}」",(name))');
  expect(result).toContain('data-id="登录"');
  expect(localizeUI('const o={label:"作品"}', "/src/api/auth/index.ts")).toBeUndefined();
});

test("翻译文案表时保留预设提示和提交值", () => {
  const result = localizeUI(
    'const MODE_LABELS=[{label:"画布",prompt:"生成",value:"登录",text:"写一个故事"}]',
    "/src/components/menu.tsx",
  );
  expect(result).toContain('label:__siteText("画布")');
  expect(result).toContain('prompt:"生成"');
  expect(result).toContain('value:"登录"');
  expect(result).toContain('text:"写一个故事"');
});

test("站点设置中的登录页管理支持繁中和英文", () => {
  expect(uiText("展示作品", "en")).toBe("Showcase videos");
  expect(uiText("轮播设置", "zh-TW")).toBe("輪播設定");
  expect(uiText("登录宣传语", "en")).not.toBe("登录宣传语");
});
