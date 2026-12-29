import { uiText as t } from "@/i18n/ui";
import type { SiteSettings } from "@/store/site";

/** 无效或不完整的图片地址不发起预览请求。 */
export function validImage(raw: string) {
  if (!raw) return true;
  if (raw.length > 2048 || /[\r\n\\]/.test(raw)) return false;
  try {
    if (raw.startsWith("/files/"))
      return (
        new URL(raw, "https://example.org").pathname.startsWith("/files/") && raw !== "/files/"
      );
    const url = new URL(raw);
    return (
      raw.startsWith("https://") && url.protocol === "https:" && !url.username && !url.password
    );
  } catch {
    return false;
  }
}
export function siteProblem(site: SiteSettings) {
  if (!site.name.trim() || site.name.trim().length > 32) return t("请填写站点名称");
  if (!/^https:\/\/(?:[a-z0-9-]+\.)+[a-z0-9-]+(?::\d+)?\/?$/i.test(site.url.trim()))
    return t("请填写 HTTPS 站点地址，不包含路径");
  if (![site.logo, site.logo_dark, site.favicon, site.share_image].every(validImage))
    return t("图片应使用站内文件或 HTTPS 地址");
  return "";
}
