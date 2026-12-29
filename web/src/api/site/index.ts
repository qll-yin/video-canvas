import service from "@/utils/requests/service";
import { defaults, type SiteSettings } from "@/store/site";

/** 站点资料无敏感字段，公开入口与管理端共用结构。 */
export const getSite = () =>
  service.get<SiteSettings>("/site", undefined, { timeout: 3500, silent: true });
export const getAdminSite = async () => ({
  ...defaults,
  ...(await service.get<SiteSettings>("/admin/settings/site")),
});
export const saveSite = (site: SiteSettings) =>
  service.put<SiteSettings>("/admin/settings/site", site);
