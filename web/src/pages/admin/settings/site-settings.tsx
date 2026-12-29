import { useState, useEffect } from "react";
import { useBlocker, useSearchParams } from "react-router";
import { Check, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { getAdminSite, saveSite } from "@/api/site";
import { uploadAsset } from "@/api/asset";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { LanguagePicker } from "@/components/brand/language-picker";
import { uiText as t } from "@/i18n/ui";
import { applySite, defaults, type SiteSettings } from "@/store/site";
import { applySiteTheme } from "@/store/settings";
import { useAdminStore } from "@/store/admin";
import { canManageInfra } from "@/utils/admin/role";
import { siteProblem } from "@/utils/admin/site";
import { SettingsSkeleton } from "./settings-state";
import { SitePreview } from "./site-preview";
import LoginSettings from "./showcase";

const tabs = {
  brand: t("品牌资料"),
  login: t("登录页"),
  seo: t("搜索与分享"),
  appearance: t("外观"),
};
const themes = { dark: t("深色"), light: t("浅色"), system: t("跟随系统") };
const colors = {
  "#51d4e0": t("冰川青"),
  "#68dfaf": t("薄荷绿"),
  "#a096fa": t("蓝紫"),
  "#f2b95a": t("琥珀"),
};
type ImageField = "logo" | "logo_dark" | "favicon" | "share_image";
type TextField = Exclude<
  keyof SiteSettings,
  ImageField | "theme" | "signature" | "indexable" | "brand_color"
>;

/** 站点资料共享一份草稿。登录页的作品与轮播沿用原有的即时保存接口。 */
export default function SiteSettingsPage() {
  const canWrite = canManageInfra(useAdminStore((s) => s.role));
  const [saved, setSaved] = useState<SiteSettings>();
  const [draft, setDraft] = useState<SiteSettings>(defaults);
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") ?? "brand";
  const tab = Object.hasOwn(tabs, requested) ? requested : "brand";
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const dirty =
    !!saved &&
    (Object.keys(saved) as (keyof SiteSettings)[]).some((key) => saved[key] !== draft[key]);
  const blocked = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (dirty || busy) && currentLocation.pathname !== nextLocation.pathname,
  );
  const disabled = busy || !canWrite;
  const problem = siteProblem(draft);
  useEffect(() => {
    let active = true;
    getAdminSite()
      .then((data) => {
        if (active) {
          setSaved(data);
          setDraft(data);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, busy]);
  useEffect(() => {
    if (blocked.state !== "blocked") return;
    if (!busy && window.confirm(t("放弃未保存的修改并离开？"))) blocked.proceed();
    else blocked.reset();
  }, [blocked, busy]);
  const patch = (data: Partial<SiteSettings>) => setDraft((prev) => ({ ...prev, ...data }));
  async function submit() {
    if (!dirty || problem || disabled) return;
    setBusy(true);
    try {
      const result = await saveSite(draft);
      const data = await getAdminSite().catch(() => result);
      setSaved(data);
      setDraft(data);
      applySite(data);
      applySiteTheme(data.theme);
      toast.success(t("站点设置已保存"));
    } catch {
      toast.error(t("保存失败，修改已保留"));
    } finally {
      setBusy(false);
    }
  }
  async function upload(key: ImageField, file?: File) {
    if (!file || disabled) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      toast.error(t("请选择 5 MB 以内的 PNG、JPG 或 WebP 图片"));
      return;
    }
    setBusy(true);
    try {
      const asset = await uploadAsset(file);
      patch({ [key]: asset.url });
    } catch {
      toast.error(t("图片上传失败"));
    } finally {
      setBusy(false);
    }
  }
  const field = (key: TextField, label: string, hint = "") => (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      {label}
      <Input
        disabled={disabled}
        value={draft[key]}
        maxLength={
          key === "name"
            ? 32
            : key === "english_name"
              ? 48
              : key === "slogan"
                ? 60
                : key === "description"
                  ? 100
                  : 300
        }
        placeholder={hint}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    </label>
  );
  const toggle = (key: "signature" | "indexable", label: string) => (
    <label className="flex items-center justify-between gap-4 text-sm">
      {label}
      <Switch
        disabled={disabled}
        checked={draft[key]}
        onCheckedChange={(value) => patch({ [key]: value })}
      />
    </label>
  );
  const image = (key: ImageField, label: string) => (
    <div className="grid gap-2">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <Input
          aria-label={label}
          disabled={disabled}
          className="min-w-0 flex-1"
          value={draft[key]}
          placeholder={t("图片地址或上传文件")}
          maxLength={2048}
          onChange={(e) => patch({ [key]: e.target.value })}
        />
        <label className="hover:bg-muted relative inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs focus-within:ring-2">
          <Upload size={14} />
          {t("上传")}
          <input
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            type="file"
            aria-label={t("上传") + label}
            disabled={disabled}
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              void upload(key, e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
    </div>
  );
  return (
    <div className="h-full overflow-y-auto">
      <main className="mx-auto max-w-7xl p-4 lg:p-7">
        <header className="mb-6 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-xl font-semibold">{t("站点设置")}</h1>
          <LanguagePicker disabled={dirty || busy} guardInputs={false} />
          {canWrite && saved && (
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t("将草稿恢复为默认值？保存后生效。")))
                    setDraft({ ...defaults });
                }}
              >
                <RotateCcw />
                {t("恢复默认")}
              </Button>
              <Button disabled={!dirty || !!problem || busy} onClick={() => void submit()}>
                <Check />
                {t("保存")}
              </Button>
            </>
          )}
        </header>
        {failed ? (
          <Button
            variant="outline"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            {t("加载失败，点击重试")}
          </Button>
        ) : !saved ? (
          <SettingsSkeleton />
        ) : (
          <>
            {!canWrite && (
              <p className="text-muted-foreground mb-4 text-sm">
                {t("当前为只读模式，仅超级管理员可修改站点设置。")}
              </p>
            )}
            <div className="mb-5 flex gap-5 overflow-auto border-b text-sm">
              {Object.entries(tabs).map(([id, title]) => (
                <button
                  type="button"
                  key={id}
                  className="text-muted-foreground hover:text-foreground aria-pressed:text-foreground aria-pressed:border-primary shrink-0 border-b-2 border-transparent px-1 py-2 font-medium"
                  aria-pressed={tab === id}
                  onClick={() =>
                    setParams(
                      (prev) => {
                        const next = new URLSearchParams(prev);
                        if (id === "brand") next.delete("tab");
                        else next.set("tab", id);
                        return next;
                      },
                      { replace: true },
                    )
                  }
                >
                  {title}
                </button>
              ))}
            </div>
            {problem && (
              <p role="alert" className="text-destructive mb-3 text-sm">
                {problem}
              </p>
            )}
            {dirty && (
              <div className="text-muted-foreground mb-3 flex items-center justify-between text-sm">
                {t("有未保存的修改")}
                <Button disabled={busy} size="sm" variant="ghost" onClick={() => setDraft(saved)}>
                  {t("撤销修改")}
                </Button>
              </div>
            )}

            {tab === "login" ? (
              <LoginSettings site={draft} canWrite={!disabled}>
                {field("slogan", t("登录宣传语"))}
              </LoginSettings>
            ) : (
              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                <section className="order-last min-w-0 lg:order-first">
                  <div className="bg-card grid gap-5 rounded-2xl border p-5">
                    {tab === "brand" && (
                      <>
                        {field("name", t("站点名称"))}
                        <div className="grid gap-2">
                          {field("english_name", t("英文名称"), defaults.english_name)}
                          <p className="text-muted-foreground text-xs">
                            {t("用于英文界面和 CLI 提示，留空使用 Opening Act。")}
                          </p>
                        </div>
                        {toggle("signature", t("显示 by 7Code 署名"))}
                        {field("description", t("站点简介"))}
                        <hr />
                        {image("logo", t("浅色 Logo"))}
                        {image("logo_dark", t("深色 Logo"))}
                        {image("favicon", t("浏览器图标"))}
                        <p className="text-muted-foreground text-xs">
                          {t("支持 PNG、JPG 和 WebP，最大 5 MB。清空地址即可恢复默认图标。")}
                        </p>
                        <hr />
                        {field("url", t("站点地址"), "https://video.7code.cc")}
                        <p className="text-muted-foreground text-xs">
                          {t("用于规范链接和分享，不改变 7Code 登录的可信站点。")}
                        </p>
                        {field("contact", t("客服联系方式"))}
                        {field("icp", t("备案号"))}
                        {field("copyright", t("版权信息"))}
                      </>
                    )}
                    {tab === "seo" && (
                      <>
                        {field("seo_title", t("搜索标题"), draft.name)}
                        {field("seo_description", t("搜索描述"), draft.description)}
                        {field("keywords", t("关键词"), t("用逗号分隔"))}
                        {field("share_title", t("分享标题"), draft.seo_title || draft.name)}
                        {image("share_image", t("分享封面"))}
                        {toggle("indexable", t("允许搜索引擎收录公开入口"))}
                        <p className="text-muted-foreground text-xs">
                          {t("仅首页和登录页可以收录，实际展示由搜索引擎决定。")}
                        </p>
                      </>
                    )}
                    {tab === "appearance" && (
                      <>
                        <h2 className="text-sm font-medium">{t("品牌色")}</h2>
                        <div className="grid grid-cols-2 gap-2">
                          {Object.entries(colors).map(([hex, label]) => (
                            <Button
                              key={hex}
                              variant="outline"
                              aria-pressed={draft.brand_color === hex}
                              className="aria-pressed:border-primary justify-start"
                              disabled={disabled}
                              onClick={() => patch({ brand_color: hex })}
                            >
                              <span className="size-4 rounded-full" style={{ background: hex }} />
                              {label}
                            </Button>
                          ))}
                        </div>
                        <label className="flex items-center gap-3 text-sm">
                          {t("自定义颜色")}
                          <code className="text-muted-foreground ml-auto">{draft.brand_color}</code>
                          <input
                            type="color"
                            disabled={disabled}
                            value={draft.brand_color}
                            onChange={(e) => patch({ brand_color: e.target.value })}
                          />
                        </label>
                        <hr />
                        <h2 className="text-sm font-medium">{t("默认外观")}</h2>
                        <div className="flex flex-wrap gap-2">
                          {(Object.keys(themes) as SiteSettings["theme"][]).map((key) => (
                            <Button
                              variant="outline"
                              key={key}
                              disabled={disabled}
                              aria-pressed={draft.theme === key}
                              className="aria-pressed:border-primary grow"
                              onClick={() => patch({ theme: key })}
                            >
                              {themes[key]}
                            </Button>
                          ))}
                        </div>
                        <p className="text-muted-foreground text-xs">
                          {t("用户已有的明暗偏好优先。")}
                        </p>
                      </>
                    )}
                  </div>
                </section>
                <SitePreview key={draft.theme} seo={tab === "seo"} site={draft} />
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
