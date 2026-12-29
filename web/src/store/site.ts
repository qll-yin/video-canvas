import { language, type Language } from "@/i18n/ui";
import { create } from "zustand";
import type { ThemeSetting } from "@/lib/theme";

/** 公开站点配置。名称、署名与第三方授权来源相互独立。 */
export type SiteSettings = {
  name: string;
  english_name: string;
  signature: boolean;
  slogan: string;
  description: string;
  url: string;
  contact: string;
  icp: string;
  copyright: string;
  logo: string;
  logo_dark: string;
  favicon: string;
  share_image: string;
  seo_title: string;
  seo_description: string;
  keywords: string;
  share_title: string;
  indexable: boolean;
  theme: ThemeSetting;
  brand_color: string;
};
export const defaults: SiteSettings = {
  name: "开场有戏",
  english_name: "Opening Act",
  signature: true,
  slogan: "第一秒，就让人入戏。",
  description: "AI 短剧与视频创作平台",
  url: "https://video.7code.cc",
  indexable: true,
  theme: "dark",
  brand_color: "#51d4e0",
  logo: "",
  logo_dark: "",
  favicon: "",
  share_image: "",
  contact: "",
  icp: "",
  copyright: "",
  seo_title: "",
  seo_description: "",
  share_title: "",
  keywords: "",
};

/** 生产环境由 Nginx 注入配置。开发模式和静态预览由入口补读。 */
function readEmbedded(): SiteSettings | undefined {
  if (typeof document === "undefined") return;
  const raw = document.getElementById?.("site-config")?.textContent;
  if (!raw) return;
  try {
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return;
  }
}
export const initialSite = readEmbedded();
export const useSite = create<SiteSettings>(() => initialSite ?? defaults);
/** 兼容尚未保存英文名称的旧站点。 */
export function englishName(site: SiteSettings = useSite.getState()) {
  return site.english_name?.trim() || defaults.english_name;
}

export function displayName(site: SiteSettings, locale: Language = language) {
  return locale === "en" ? englishName(site) : site.name;
}

export const siteName = () => displayName(useSite.getState());

/** 保证浅底与深底上都能看清强调文字，按钮前景与背景成对变化。 */
export function palette(hex: string) {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  function tone(dark: boolean) {
    for (let i = 0; i <= 10; i++) {
      const color = rgb.map((v) => Math.round(v + ((dark ? 255 - v : -v) * i) / 10));
      const L = color.reduce(
        (n, v, j) =>
          n +
          [0.2126, 0.7152, 0.0722][j]! *
            (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4),
        0,
      );
      if (dark ? L >= 0.31 : L <= 0.16) return "rgb(" + color.join(" ") + ")";
    }
    return dark ? "#ffffff" : "#000000";
  }
  return { light: tone(false), dark: tone(true) };
}

export function applySite(site: SiteSettings) {
  const previous = siteName();
  const name = displayName(site);
  useSite.setState(site);
  const { dark, light } = palette(site.brand_color);
  const root = document.documentElement;
  root.style.setProperty("--site-light", light);
  root.style.setProperty("--site-dark", dark);
  for (const rel of ["icon", "apple-touch-icon"]) {
    const el =
      document.querySelector<HTMLLinkElement>('link[rel="' + rel + '"]') ??
      document.createElement("link");
    el.rel = rel;
    el.href = site.favicon || "/favicon.svg";
    if (!el.isConnected) document.head.append(el);
  }
  const meta: Record<string, string> = {
    description: site.seo_description || site.description,
    keywords: site.keywords,
    "og:site_name": name,
    "og:title": site.share_title || site.seo_title || name,
    "og:description": site.seo_description || site.description,
    "og:url": site.url + "/",
    "og:image": site.share_image ? new URL(site.share_image, site.url).href : "",
  };
  for (const [key, value] of Object.entries(meta)) {
    const attr = key.startsWith("og:") ? "property" : "name";
    const el =
      document.querySelector<HTMLMetaElement>("meta[" + attr + '="' + key + '"]') ??
      document.createElement("meta");
    el.setAttribute(attr, key);
    el.content = value;
    if (!el.isConnected) document.head.append(el);
  }
  if (
    !document.title ||
    document.title === previous ||
    document.title === site.name ||
    document.title === defaults.name
  )
    document.title = site.seo_title || name;
  else if (document.title.endsWith(" - " + previous))
    document.title = document.title.slice(0, -previous.length) + name;
}

/** 与 Nginx 的入口白名单一致，SPA 导航后同步 robots 与规范链接。 */
export function canIndex(path: string, enabled: boolean) {
  return enabled && (path === "/" || path === "/login");
}

export function syncIndexing(path: string, site: SiteSettings, signedIn: boolean) {
  const enabled = !signedIn && canIndex(path, site.indexable);
  const robots =
    document.querySelector<HTMLMetaElement>('meta[name="robots"]') ??
    document.createElement("meta");
  robots.name = "robots";
  robots.content = enabled ? "index,follow" : "noindex,nofollow";
  if (!robots.isConnected) document.head.append(robots);
  const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!enabled) {
    link?.remove();
    return;
  }
  const canonical = link ?? document.createElement("link");
  canonical.rel = "canonical";
  canonical.href = site.url + "/";
  if (!link) document.head.append(canonical);
}
