import { useEffect, useState } from "react";
import { toast } from "sonner";
import { sevenConfig, updateSevenRate } from "@/api/seven";
import type { SevenConfig } from "@/api/seven/type";
import { FormField } from "@/components/admin-ui/form-field";
import { GLASS_PANEL } from "@/components/admin-ui/glass";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAliveRef } from "../use-admin";
import { SettingsError } from "./settings-state";

/** 独立保存站点兑换比例，避免与模型的人民币定价混用。 */
export function SevenRateSettings() {
  const alive = useAliveRef();
  const [config, setConfig] = useState<SevenConfig>();
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void sevenConfig()
      .then((cfg) => {
        if (!active) return;
        setConfig(cfg);
        setDraft(String(cfg.unit_credits));
        setError(false);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  if (error) return <SettingsError onRetry={() => setRevision((n) => n + 1)} />;
  if (!config?.origin) return null;
  const label = config.label === "USD" ? "美元" : config.label;
  const credits = Number(draft);
  const valid = /^[1-9]\d{0,6}$/.test(draft) && credits <= 1000000;
  const changed = valid && credits !== config.unit_credits;
  const save = async () => {
    if (!changed || saving) return;
    setSaving(true);
    try {
      const next = await updateSevenRate(config.unit_credits, credits);
      if (!alive.current) return;
      setConfig(next);
      setDraft(String(next.unit_credits));
      toast.success("7Code 兑换比例已生效");
    } catch {
      // 请求层提示失败原因，重新读取站点报价，防止反复提交过期设置。
      if (alive.current) setRevision((n) => n + 1);
    } finally {
      if (alive.current) setSaving(false);
    }
  };
  return (
    <form
      className="mt-5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Card className={GLASS_PANEL}>
        <CardContent className="grid gap-5">
          <div className="space-y-1">
            <h2 className="font-semibold">7Code 余额兑换</h2>
            <p className="text-muted-foreground text-sm">
              当前 1 {label} = {config.unit_credits} 积分。仅用于 7Code
              余额转入画布，模型定价和已有积分保持不变。
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 sm:items-end">
            <FormField
              label={`1 ${label} 可兑换的积分`}
              htmlFor="seven-rate"
              error={valid ? undefined : "请输入 1 至 1000000 之间的整数"}
            >
              <Input
                id="seven-rate"
                inputMode="numeric"
                value={draft}
                disabled={saving}
                aria-invalid={!valid}
                onChange={(event) => setDraft(event.target.value)}
              />
            </FormField>
            {valid && (
              <output
                htmlFor="seven-rate"
                className="bg-muted/60 rounded-lg px-3 py-2 text-sm tabular-nums"
              >
                试算 · 5 {label} = {5 * credits} 积分
              </output>
            )}
          </div>
          {changed && (
            <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
              保存后新订单立即按新比例兑换，已提交的订单沿用原比例。系统将关闭现有自动兑换，用户需按新比例重新开启。
            </p>
          )}
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={!changed || saving}>
            {saving ? "正在保存…" : "保存兑换比例"}
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
