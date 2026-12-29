import { language, uiText, uiFormat } from "@/i18n/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { sevenBuy, sevenConfig, sevenPolicy, sevenWallet } from "@/api/seven";
import type { SevenWallet, SevenPolicy } from "@/api/seven/type";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCreditsStore } from "@/store/credits";
import { startSeven } from "@/utils/seven";
import { getRole } from "@/utils/storage/token";

const statusText = {
  paid: uiText("已到账"),
  pending: uiText("确认中"),
  insufficient: uiText("余额不足"),
  denied: uiText("未扣款"),
};
const disabled = { amount: 0, daily: 0, threshold: 0 };

/** 未接入的部署不显示入口。网关暂时不可用时仍允许用户关闭自动兑换。 */
export function SevenWalletPanel({ onCredited }: { onCredited?: () => void } = {}) {
  const latest = useRef(0);
  const paid = useRef<Set<string> | null>(null);
  const [wallet, setWallet] = useState<SevenWallet>();
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await sevenWallet();
      if (request !== latest.current) return;
      setWallet(next);
      setFailed(false);
      void useCreditsStore.getState().refresh();
    } catch {
      if (request === latest.current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (!wallet) return;
    const current = (wallet.orders ?? []).filter((o) => o.status === "paid").map((o) => o.id);
    const previous = paid.current;
    paid.current = new Set(current);
    if (previous && current.some((id) => !previous.has(id))) onCredited?.();
  }, [wallet, onCredited]);
  useEffect(() => {
    let active = true;
    void sevenConfig()
      .then((c) => {
        if (active && c.origin) void refresh();
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [refresh]);
  const pending = wallet?.orders?.some((o) => o.status === "pending");
  useEffect(() => {
    if (!wallet?.subject) return;
    const update = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(update, pending ? 5000 : 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [wallet?.subject, pending, refresh]);
  if (failed)
    return (
      <Button variant="outline" onClick={() => void refresh()}>
        重试加载 7Code 钱包
      </Button>
    );
  if (!wallet) return null;
  if (!wallet.subject)
    return getRole() === "user" ? (
      <Button variant="outline" onClick={() => void startSeven(wallet.origin, "bind")}>
        绑定 7Code 账号，使用余额兑换积分
      </Button>
    ) : null;
  // 刷新后报价、账号或验证状态有变时，必须重新确认，不能沿用上次点击。
  const quote = JSON.stringify([
    wallet.origin,
    wallet.subject,
    wallet.unit_cost,
    wallet.unit_credits,
    wallet.label,
    wallet.verified,
    wallet.payments,
  ]);
  return <WalletCard wallet={wallet} refresh={refresh} key={quote} />;
}

function WalletCard({ wallet: w, refresh }: { wallet: SevenWallet; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("1");
  const [confirm, setConfirm] = useState(false);
  const [rule, setRule] = useState<SevenPolicy>({
    amount: w.amount || 1,
    threshold: w.threshold || 1,
    daily: w.daily || 1,
  });
  const retry = useRef<{ amount: number; id: string } | undefined>(undefined);
  const pending = w.orders?.some((o) => o.status === "pending");
  const units = Number(amount);
  const available = w.quota === null ? 0 : Math.max(0, Math.floor(w.quota / w.unit_cost));
  const valid = Number.isInteger(units) && units >= 1 && units <= Math.min(1000, available);
  const label = w.label;
  const save = async (policy: SevenPolicy) => {
    setBusy(true);
    try {
      await sevenPolicy(w, policy);
      toast.success(policy.amount ? "自动兑换已开启" : "自动兑换已关闭");
    } catch {
      /** 请求层统一提示。 */
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  const purchase = async () => {
    if (!valid || busy || pending) return;
    if (!confirm) {
      setConfirm(true);
      return;
    }
    setBusy(true);
    try {
      if (retry.current?.amount !== units)
        retry.current = { amount: units, id: crypto.randomUUID().replaceAll("-", "") };
      const order = await sevenBuy(w, retry.current.id, units);
      retry.current = undefined;
      toast(statusText[order.status]);
    } catch {
      /** 不确定结果保留同一订单号，刷新后核对。 */
    } finally {
      await refresh();
      setConfirm(false);
      setBusy(false);
    }
  };
  const canPay = w.payments && w.verified;
  return (
    <section className="bg-card ring-border grid gap-4 rounded-xl p-4 text-sm tabular-nums ring-1">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h3 className="font-semibold">7Code 钱包 · #{w.subject}</h3>
          <p className="text-muted-foreground mt-1">
            {w.quota === null ? (
              "余额暂不可用"
            ) : (
              <>
                余额{" "}
                {(w.quota / w.unit_cost).toLocaleString(language, { maximumFractionDigits: 6 })}{" "}
                {label} · {uiFormat("1 {0} 可兑换 {1} 积分", label, w.unit_credits)}
              </>
            )}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="刷新 7Code 余额"
          onClick={() => void refresh()}
          disabled={busy}
        >
          <RefreshCw />
        </Button>
        <a
          className="underline underline-offset-4"
          target="_blank"
          rel="noopener noreferrer"
          href={w.origin + "/wallet"}
        >
          前往充值
        </a>
      </div>
      {!w.verified ? (
        <Button variant="outline" onClick={() => void startSeven(w.origin, "verify")}>
          验证 7Code 账号后兑换
        </Button>
      ) : !w.payments ? (
        <p>中转站暂未开放余额支付</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5">
            {uiFormat("兑换金额（{0}）", label)}
            <Input
              className="w-36"
              type="number"
              min={1}
              max={Math.min(1000, available)}
              value={amount}
              disabled={busy}
              onChange={(e) => {
                setAmount(e.target.value);
                setConfirm(false);
              }}
            />
          </label>
          <Button disabled={!valid || busy || pending} onClick={() => void purchase()}>
            {pending
              ? "订单确认中"
              : confirm
                ? uiFormat("确认扣除 {0} {1}", units, label)
                : valid
                  ? uiFormat("兑换 {0} 积分", units * w.unit_credits)
                  : "请输入可用金额"}
          </Button>
          {confirm && (
            <Button variant="ghost" disabled={busy} onClick={() => setConfirm(false)}>
              取消
            </Button>
          )}
        </div>
      )}
      <details className="border-t pt-3">
        <summary className="cursor-pointer font-medium">
          自动兑换 ·{" "}
          {w.amount
            ? uiFormat("已开启，每次 {0} {1}，每日最多 {2} {1}", w.amount, label, w.daily)
            : "未开启"}
        </summary>
        <p className="text-muted-foreground my-3 leading-relaxed">
          开启后立即按总余额检查，含任务冻结积分。低于阈值时从 7Code
          钱包扣款，按北京时间每日零点重置限额。扣款被拒或余额不足时自动关闭。兑换后不支持转回。
        </p>
        {w.amount > 0 && (
          <Button variant="outline" disabled={busy} onClick={() => void save(disabled)}>
            关闭自动兑换
          </Button>
        )}
        {canPay && (
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save(rule);
            }}
          >
            {(["amount", "threshold", "daily"] as const).map((key) => (
              <label key={key} className="grid gap-1.5">
                {
                  {
                    threshold: uiText("低于多少积分"),
                    amount: uiFormat("每次扣款（{0}）", label),
                    daily: uiFormat("每日上限（{0}）", label),
                  }[key]
                }
                <Input
                  type="number"
                  required
                  className="w-36"
                  min={key === "daily" ? rule.amount : 1}
                  max={
                    key === "amount"
                      ? 1000
                      : key === "threshold"
                        ? rule.amount * w.unit_credits
                        : 10000
                  }
                  value={rule[key] || ""}
                  onChange={(e) => setRule({ ...rule, [key]: Number(e.target.value) })}
                />
              </label>
            ))}
            <Button type="submit" disabled={busy}>
              {w.amount ? "更新规则" : "确认开启自动兑换"}
            </Button>
          </form>
        )}
      </details>
      {w.orders?.length ? (
        <div className="grid gap-2 border-t pt-3 text-xs">
          <h4 className="font-medium">最近兑换</h4>
          {w.orders.map((o) => (
            <div key={o.id} className="text-muted-foreground flex flex-wrap gap-2" title={o.id}>
              <time>{new Date(o.created * 1000).toLocaleString("zh-CN")}</time>
              <span>
                {o.automatic ? "自动" : "手动"} · {o.amount} {label} / {o.credits} 积分
              </span>
              <span className="text-foreground ml-auto">{statusText[o.status]}</span>
            </div>
          ))}
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs">
        仅支持从 7Code 余额兑换画布积分，兑换后不可转回。
      </p>
    </section>
  );
}
