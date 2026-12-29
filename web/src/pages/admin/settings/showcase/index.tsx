import { useState, type ReactNode } from "react";
import { Film, ImageIcon, Minus, Plus, Upload } from "lucide-react";

import type { ShowcaseAdminItem, ShowcaseSettings } from "@/api/admin/showcase/type";
import { EmptyState, EmptyStateIcon, EmptyStateTitle } from "@/components/admin-ui/empty-state";
import { Notice } from "@/components/admin-ui/notice";
import { uiText as t, uiFormat } from "@/i18n/ui";
import { ShowcaseLayers } from "@/components/showcase/showcase-layers";
import { ShowcaseProgress } from "@/components/showcase/showcase-progress";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { GLASS_PANEL } from "@/components/admin-ui/glass";
import { cn } from "@/lib/utils";
import { useShowcasePlayer } from "@/hooks/use-showcase-player";
import { palette, type SiteSettings } from "@/store/site";
import { LoginStage, loginCopy } from "@/pages/login/login-stage";
import { CLIP_SECONDS_MAX, CLIP_SECONDS_MIN } from "@/utils/showcase/rules";

import { PreviewBrand } from "../site-preview";
import { ShowcaseLibrary } from "./showcase-library";
import { ShowcaseList } from "./showcase-list";
import { ShowcaseSheet } from "./showcase-sheet";
import { useShowcaseAdmin } from "./use-showcase-admin";

/** 启用的作品超过这个数，访客就很难看完一轮，提示精简 */
const RECOMMENDED_MAX = 8;

/** 抽屉的状态：关闭、上传新视频（item 为 null）、编辑某一条 */
type SheetState = { open: boolean; item: ShowcaseAdminItem | null };

/** 面板标题行：左标题，右辅助说明（设计稿 panel-head） */
function PanelHead({ title, aside }: { title: string; aside?: string }) {
  return (
    <CardHeader className="flex-row items-center justify-between gap-3 border-b py-3.5">
      <CardTitle className="text-sm">{title}</CardTitle>
      {aside && <span className="text-muted-foreground text-xs tabular-nums">{aside}</span>}
    </CardHeader>
  );
}

/** 草稿文案和已启用的作品共用访客登录页的舞台与播放器。 */
function ShowcasePreview({
  site,
  items,
  settings,
}: {
  site: SiteSettings;
  items: ReturnType<typeof useShowcaseAdmin>["playerItems"];
  settings: ShowcaseSettings;
}) {
  const player = useShowcasePlayer(
    settings.show_on_login ? items : [],
    settings.clip_seconds,
    settings.poster_only_on_save_data,
  );
  const ink = palette(site.brand_color).dark;
  const copy = loginCopy(site);
  const note = !settings.show_on_login
    ? t("登录页播放已关闭")
    : items.length === 0
      ? t("没有启用的作品，显示默认背景")
      : uiFormat("{0} 条 · 一轮约 {1} 秒", items.length, items.length * settings.clip_seconds);

  return (
    <Card className={cn(GLASS_PANEL, "gap-0 py-0")}>
      <PanelHead title={t("实时预览")} />
      <CardContent className="py-4">
        <div className="bg-stage text-on-stage relative isolate flex aspect-[16/10] min-h-56 flex-col justify-between gap-3 overflow-hidden rounded-xl p-4">
          <LoginStage>{player.count > 0 && <ShowcaseLayers player={player} />}</LoginStage>
          <div className="relative flex min-w-0 items-center justify-between gap-2">
            <PreviewBrand site={site} dark ink={ink} />
            <span className="shrink-0 text-xs">{t("登录")}</span>
          </div>
          <div className="relative grid min-w-0 justify-items-center gap-2 text-center">
            <span className="bg-stage-glass border-stage-glass-border text-on-stage-muted max-w-full truncate rounded-full border px-2 py-1 text-[11px]">
              {copy.description}
            </span>
            <h3 className="line-clamp-3 max-w-full text-xl font-bold break-words text-balance">
              {copy.lead}
              <span style={{ color: ink }}>{copy.accent}</span>
            </h3>
            <span
              className="mt-1 rounded-full px-4 py-1.5 text-xs font-medium text-black"
              style={{ background: ink }}
            >
              {t("开始创作")}
            </span>
          </div>
          <div className="text-on-stage-muted relative min-h-4 truncate text-[11px]">
            {player.current
              ? player.current.prompt
              : [site.copyright, site.icp, site.contact].filter(Boolean).join(" · ")}
          </div>
        </div>
        {player.count > 0 && (
          <ShowcaseProgress player={player} tone="plain" className="mt-3 justify-between" />
        )}
        <p className="text-muted-foreground mt-2.5 text-xs leading-relaxed">{note}</p>
      </CardContent>
    </Card>
  );
}

/** 一行设置：左边标题，右边控件；行与行之间一条细线（设计稿 set-row） */
function SettingRow({
  title,
  htmlFor,
  children,
}: {
  title: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 not-first:border-t">
      <label htmlFor={htmlFor} className="block text-sm font-medium">
        {title}
      </label>
      {children}
    </div>
  );
}

/** 轮播设置：每条时长、登录页开关、省流量开关。每改一项就立即保存 */
function SettingsPanel({
  settings,
  canWrite,
  onChange,
}: {
  settings: ShowcaseSettings;
  canWrite: boolean;
  onChange: (next: ShowcaseSettings) => void;
}) {
  const setSeconds = (seconds: number) => {
    if (seconds < CLIP_SECONDS_MIN || seconds > CLIP_SECONDS_MAX) return;
    onChange({ ...settings, clip_seconds: seconds });
  };

  return (
    <Card className={cn(GLASS_PANEL, "gap-0 py-0")}>
      <PanelHead title={t("轮播设置")} />
      <CardContent className="py-1.5">
        <SettingRow title={t("每条播放时长")}>
          <div className="border-border inline-flex items-center overflow-hidden rounded-lg border">
            <button
              type="button"
              aria-label={t("减少一秒")}
              disabled={!canWrite || settings.clip_seconds <= CLIP_SECONDS_MIN}
              onClick={() => setSeconds(settings.clip_seconds - 1)}
              className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 grid size-7.5 place-items-center outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Minus className="size-4" />
            </button>
            <output className="w-11 text-center text-sm tabular-nums">
              {uiFormat("{0} 秒", settings.clip_seconds)}
            </output>
            <button
              type="button"
              aria-label={t("增加一秒")}
              disabled={!canWrite || settings.clip_seconds >= CLIP_SECONDS_MAX}
              onClick={() => setSeconds(settings.clip_seconds + 1)}
              className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring/50 grid size-7.5 place-items-center outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Plus className="size-4" />
            </button>
          </div>
        </SettingRow>
        <SettingRow title={t("登录页播放")} htmlFor="showcase-on-login">
          <Switch
            id="showcase-on-login"
            checked={settings.show_on_login}
            disabled={!canWrite}
            onCheckedChange={(checked) => onChange({ ...settings, show_on_login: checked })}
          />
        </SettingRow>
        <SettingRow title={t("省流量时只显示封面")} htmlFor="showcase-save-data">
          <Switch
            id="showcase-save-data"
            checked={settings.poster_only_on_save_data}
            disabled={!canWrite}
            onCheckedChange={(checked) =>
              onChange({ ...settings, poster_only_on_save_data: checked })
            }
          />
        </SettingRow>
      </CardContent>
    </Card>
  );
}

/** 站点设置的登录页标签。宣传语保留在上层草稿中，作品和播放设置沿用原接口。 */
export default function LoginSettings({
  site,
  canWrite,
  children,
}: {
  site: SiteSettings;
  canWrite: boolean;
  children: ReactNode;
}) {
  const admin = useShowcaseAdmin();
  const [sheet, setSheet] = useState<SheetState>({ open: false, item: null });
  const [libraryOpen, setLibraryOpen] = useState(false);
  const { view, status } = admin;
  const enabledCount = view?.items.filter((item) => item.enabled).length ?? 0;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <section className="bg-card grid min-w-0 gap-2 rounded-2xl border p-5">
        {children}
        <p className="text-muted-foreground text-xs leading-relaxed">
          {t("宣传语随站点设置保存，作品和轮播调整即时生效。")}
        </p>
      </section>
      {status === "loading" && <Skeleton className="h-80 w-full rounded-xl" />}
      {status === "error" && (
        <Button variant="outline" onClick={() => void admin.reload()}>
          {t("加载失败，点击重试")}
        </Button>
      )}
      {status === "ready" && view && (
        <>
          <aside className="grid min-w-0 gap-5 lg:sticky lg:top-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <ShowcasePreview site={site} items={admin.playerItems} settings={view.settings} />
            <SettingsPanel
              settings={view.settings}
              canWrite={canWrite}
              onChange={(next) => void admin.saveSettings(next)}
            />
          </aside>
          <Card className={cn(GLASS_PANEL, "min-w-0 gap-0 py-0 lg:col-start-1")}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b py-3.5">
              <div className="grid gap-1">
                <CardTitle className="text-sm">{t("展示作品")}</CardTitle>
                {view.items.length > 0 && (
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {uiFormat("{0} / {1} 已启用", enabledCount, view.items.length)}
                  </span>
                )}
              </div>
              {canWrite && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSheet({ open: true, item: null })}
                  >
                    <Upload />
                    {t("上传视频")}
                  </Button>
                  <Button size="sm" onClick={() => setLibraryOpen(true)}>
                    <ImageIcon />
                    {t("从素材库添加")}
                  </Button>
                </div>
              )}
            </CardHeader>
            {view.items.length > 0 && enabledCount === 0 && (
              <Notice tone="warning" className="m-3 mb-0">
                {t("没有启用的作品，登录页显示默认背景")}
              </Notice>
            )}
            {enabledCount > RECOMMENDED_MAX && (
              <Notice tone="warning" className="m-3 mb-0">
                {uiFormat("已启用 {0} 条，建议不超过 {1} 条", enabledCount, RECOMMENDED_MAX)}
              </Notice>
            )}
            {view.items.length === 0 ? (
              <EmptyState className="m-4 border-0">
                <EmptyStateIcon>
                  <Film />
                </EmptyStateIcon>
                <EmptyStateTitle>{t("还没有展示作品")}</EmptyStateTitle>
              </EmptyState>
            ) : (
              <ShowcaseList
                items={view.items}
                busyIds={admin.busyIds}
                canWrite={canWrite}
                onReorder={(items) => void admin.reorder(items)}
                onToggle={(item) => void admin.toggleEnabled(item)}
                onEdit={(item) => setSheet({ open: true, item })}
                onRemove={(item) => void admin.remove(item)}
              />
            )}
          </Card>
        </>
      )}
      {canWrite && (
        <>
          {" "}
          <ShowcaseSheet
            open={sheet.open}
            item={sheet.item}
            onClose={() => setSheet((prev) => ({ ...prev, open: false }))}
            onSaved={admin.upsert}
          />
          <ShowcaseLibrary
            open={libraryOpen}
            onClose={() => setLibraryOpen(false)}
            onAdd={admin.addFromLibrary}
          />
        </>
      )}
    </div>
  );
}
