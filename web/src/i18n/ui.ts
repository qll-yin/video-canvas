import catalog from "./catalog.json";

export const languages = { "zh-CN": "简体中文", "zh-TW": "繁體中文", en: "English" };
export type Language = keyof typeof languages;
const key = "video-canvas-language";

/** 用户显式选择优先，未覆盖的系统语言使用简体中文。 */
export function selectLanguage(saved: string | null, browser: string): Language {
  if (saved && Object.hasOwn(languages, saved)) return saved as Language;
  if (/^zh-(?:hant|tw|hk|mo)(?:-|$)/i.test(browser)) return "zh-TW";
  return /^en(?:-|$)/i.test(browser) ? "en" : "zh-CN";
}
function current(): Language {
  if (typeof window === "undefined") return "zh-CN";
  try {
    return selectLanguage(window.localStorage.getItem(key), window.navigator?.language ?? "");
  } catch {
    return "zh-CN";
  }
}
export const language = current();

/** 翻译静态界面文案。未收录内容与插值保持原样。 */
export function uiText(source: string, locale: Language = language): string {
  if (locale === "zh-CN") return source;
  const text = source.trim();
  const row = Object.hasOwn(catalog, text) ? catalog[text as keyof typeof catalog] : undefined;
  const value = row?.[locale === "en" ? 1 : 0];
  return value ? source.replace(text, () => value) : source;
}

export function uiFormat(source: string, ...values: unknown[]) {
  return uiText(source).replace(/\{(\d+)\}/g, (_, n: string) => String(values[Number(n)]));
}

/** 重新加载以更新模块级菜单和快捷键说明。 */
export function switchLanguage(next: string) {
  if (next === language || !Object.hasOwn(languages, next)) return;
  window.localStorage.setItem(key, next);
  window.location.reload();
}
