import { DefaultMark } from "@/components/brand/logo";
import { useState } from "react";
import { Moon, Sun, Plus } from "lucide-react";
import { language, uiText as t } from "@/i18n/ui";
import { displayName, englishName, palette, type SiteSettings } from "@/store/site";
import { validImage } from "@/utils/admin/site";

/** 登录舞台固定使用深色 Logo，工作台跟随预览主题。 */
export function PreviewBrand({
  site,
  dark,
  ink,
}: {
  site: SiteSettings;
  dark: boolean;
  ink: string;
}) {
  const logo = (dark ? site.logo_dark : site.logo) || site.logo || site.logo_dark;
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm">
      {logo && validImage(logo) ? (
        <img src={logo} className="size-6 object-contain" alt="" />
      ) : (
        <DefaultMark color={ink} />
      )}
      <b className="truncate">{displayName(site).trim() || t("未命名站点")}</b>
      {site.signature && <span className="shrink-0 text-[11px] opacity-70">by 7Code</span>}
    </div>
  );
}

/** 所有预览都只读取草稿，图片地址合法后才渲染。 */
export function SitePreview({ site, seo }: { site: SiteSettings; seo: boolean }) {
  const [night, setNight] = useState<boolean>();
  const dark =
    night ??
    (site.theme === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : site.theme === "dark");
  const tones = palette(site.brand_color);
  const ink = dark ? tones.dark : tones.light;
  const name = displayName(site).trim() || t("未命名站点");
  const title = site.seo_title || name;
  const cover = site.share_image && validImage(site.share_image) ? site.share_image : "";
  const action = (
    <span
      className="inline-flex items-center gap-1 rounded-full px-4 py-2 font-semibold"
      style={{ background: ink, color: dark ? "#091719" : "white" }}
    >
      <Plus size={14} />
      {t("开始创作")}
    </span>
  );
  return (
    <aside className="min-w-0 self-start lg:sticky lg:top-5">
      <div className="mb-3 flex items-center gap-1 overflow-auto text-xs">
        <span className="text-muted-foreground font-medium">
          {seo ? t("搜索与分享") : t("工作台")} · {t("实时预览")}
        </span>
        <button
          type="button"
          className="ml-auto p-2"
          title={t("切换预览明暗")}
          onClick={() => setNight(!dark)}
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>
      <div
        className="overflow-hidden rounded-2xl border text-xs shadow-sm"
        style={{ background: dark ? "#17191c" : "#faf9f6", color: dark ? "#fafafa" : "#182023" }}
      >
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <span className="mr-2 opacity-40">● ● ●</span>
          {site.favicon && validImage(site.favicon) && (
            <img className="size-4" alt="" src={site.favicon} />
          )}
          <span className="truncate">{seo ? title : name}</span>
        </div>
        {!seo ? (
          <div className="min-h-64 p-6">
            <PreviewBrand site={site} dark={dark} ink={ink} />
            <p className="mt-2 truncate opacity-70">
              {language === "en" ? site.name : englishName(site)}
            </p>
            <h3 className="mt-10 mb-4 text-lg font-semibold">{t("我的作品")}</h3>
            <div className="mb-5 grid grid-cols-2 gap-3">
              <div className="aspect-video rounded-xl bg-current/5 ring-1" style={{ color: ink }} />
              <img
                className="aspect-video w-full rounded-xl object-cover"
                src="/drama-styles/cyberpunk_real.webp"
                alt=""
              />
            </div>
            {action}
          </div>
        ) : (
          <div className="space-y-2 p-6 break-words">
            <div className="truncate opacity-75">{site.url}</div>
            <h3 className="text-lg font-medium" style={{ color: dark ? "#98bfff" : "#174bad" }}>
              {title}
            </h3>
            <p className="line-clamp-3 leading-relaxed opacity-80">
              {site.seo_description || site.description}
            </p>
            <div className="mt-6 overflow-hidden rounded-xl border">
              {cover && <img src={cover} alt="" className="aspect-[1.91] w-full object-cover" />}
              <div className="p-4">
                <strong>{site.share_title || title}</strong>
                <p className="mt-1 truncate opacity-70">{site.url}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
