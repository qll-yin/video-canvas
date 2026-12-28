import { useEffect, useState } from "react";

import { toast } from "sonner";
import { getSevenConnection, saveSevenConnection } from "@/api/seven";
import type { SevenConnection } from "@/api/seven/type";
import { FormField } from "@/components/admin-ui/form-field";
import { PageHeader, PageHeaderHeading, PageHeaderTitle } from "@/components/admin-ui/page-header";
import { Tag } from "@/components/admin-ui/tag";
import { GLASS_PANEL } from "@/components/admin-ui/glass";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { useAdminStore } from "@/store/admin";
import { canManageInfra } from "@/utils/admin/role";
import { ReadOnlyNotice } from "../shared";
import { useAliveRef } from "../use-admin";
import { SettingsError, SettingsSkeleton } from "./settings-state";

/** 仅展示接入状态。保存后清除两种凭证，更换网关时必须提供新密钥。 */
export function SevenConnectionForm({
  initial,
  canWrite,
}: {
  initial: SevenConnection;
  canWrite: boolean;
}) {
  const alive = useAliveRef();
  const [saved, setSaved] = useState(initial);
  const [origin, setOrigin] = useState(saved.origin);
  const [enabled, setEnabled] = useState(saved.enabled);
  const [secret, setSecret] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const url = origin.trim().replace(/\/$/, "").toLowerCase();
  const changedSite = url !== saved.origin;
  const validSite =
    !changedSite || /^https:\/\/([a-z0-9-]+\.)+[a-z][a-z0-9-]*(?::\d{1,5})?$/.test(url);
  const requiresSecret = changedSite || (!saved.has_secret && enabled);
  const edits = changedSite || saved.enabled !== enabled || !!secret;
  const canSave =
    edits &&
    canWrite &&
    !saving &&
    validSite &&
    (!enabled || !!url) &&
    !!password &&
    ((!requiresSecret && !secret) || secret.length >= 32);
  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const next = await saveSevenConnection({
        origin: url,
        enabled,
        secret,
        password,
        revision: saved.revision,
      });
      if (!alive.current) return;
      setSaved(next);
      setEnabled(next.enabled);
      setOrigin(next.origin);
      setSecret("");
      toast.success("7Code 接入设置已保存");
    } catch {
      // 请求层展示错误，保留待修正的站点设置。
    } finally {
      if (alive.current) {
        setSaving(false);
        setPassword("");
      }
    }
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Card className={GLASS_PANEL}>
        <CardContent className="grid gap-5">
          <div className="flex items-center justify-between gap-5">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold">启用 7Code 快捷登录</h2>
                <Tag tone="neutral">{saved.enabled ? "已启用" : "未启用"}</Tag>
              </div>
              <p className="text-muted-foreground mt-1 text-sm">
                允许用户使用 7Code 登录、绑定账号和兑换画布积分。
              </p>
            </div>
            <Switch
              aria-label="启用 7Code 快捷登录"
              checked={enabled}
              onCheckedChange={setEnabled}
              disabled={!canWrite || saving}
            />
          </div>
          <div className="bg-muted/50 grid gap-1.5 rounded-lg p-4 text-sm">
            <p>在 New API 的「系统设置 → 身份验证 → 视频画布快捷登录」中填写当前画布站点。</p>
            <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
              <span>允许站点</span>
              <code className="text-foreground break-all">{window.location.origin}</code>
            </div>
            <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
              <span>回调地址</span>
              <code className="text-foreground break-all">
                {window.location.origin}/seven/callback
              </code>
            </div>
          </div>
          <FormField
            label="7Code 中转站地址"
            htmlFor="seven-origin"
            error={!validSite ? "请输入 HTTPS 站点地址，不含路径、参数或通配符" : undefined}
          >
            <Input
              id="seven-origin"
              type="url"
              disabled={!canWrite || saving}
              autoComplete="off"
              placeholder="https://ai.7code.cc"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
            />
          </FormField>
          {canWrite ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="服务密钥"
                htmlFor="seven-secret"
                hint={
                  saved.can_store_secret
                    ? "与 New API 相同的专用随机密钥，至少 32 位。"
                    : "服务器需配置 APP_AI_SECRET_KEY 才能保存新密钥。"
                }
              >
                <Input
                  id="seven-secret"
                  type="password"
                  autoComplete="new-password"
                  maxLength={256}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  disabled={saving || !saved.can_store_secret}
                  placeholder={
                    requiresSecret
                      ? "请输入新密钥"
                      : saved.has_secret
                        ? "已配置，留空保持不变"
                        : "未配置"
                  }
                />
              </FormField>
              <FormField
                label="画布管理员密码"
                htmlFor="seven-password"
                hint="仅用于本次身份验证。"
              >
                <Input
                  id="seven-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={saving}
                />
              </FormField>
            </div>
          ) : (
            <p>服务密钥{saved.has_secret ? "已配置" : "未配置"}</p>
          )}
          {edits && saved.enabled && (!enabled || changedSite || secret) && (
            <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
              停用或更换接入信息后，原有绑定保留，自动兑换关闭。停用期间待处理订单暂停核对，重新启用后继续。
            </p>
          )}
        </CardContent>
        <CardFooter className="flex-wrap justify-between gap-3">
          <a className="text-sm underline underline-offset-4" href="/admin/settings/pricing">
            设置 7Code 兑换比例
          </a>
          {canWrite && (
            <Button type="submit" disabled={!canSave}>
              {saving ? "正在保存…" : "保存接入设置"}
            </Button>
          )}
        </CardFooter>
      </Card>
    </form>
  );
}

/** 画布超级管理员管理快捷登录，普通管理员只读。 */
export default function SevenSettingsPage() {
  const canWrite = canManageInfra(useAdminStore((state) => state.role));
  const [data, setData] = useState<SevenConnection>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void getSevenConnection()
      .then((cfg) => {
        if (active) setData(cfg);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return (
    <div className="h-full overflow-y-auto">
      <main className="px-4 py-6 lg:px-6">
        <PageHeader>
          <PageHeaderHeading>
            <PageHeaderTitle>7Code 快捷登录</PageHeaderTitle>
          </PageHeaderHeading>
        </PageHeader>
        {!canWrite && <ReadOnlyNotice what="修改 7Code 接入设置" className="mb-4" />}
        {data ? (
          <SevenConnectionForm initial={data} canWrite={canWrite} />
        ) : failed ? (
          <SettingsError
            onRetry={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        ) : (
          <SettingsSkeleton />
        )}
      </main>
    </div>
  );
}
