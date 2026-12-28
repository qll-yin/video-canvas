import { expect, mock, spyOn, test } from "bun:test";
import { installDom } from "@/tests/helpers/dom";

test("后台单独修改 7Code 比例，校验整积分并带上旧报价", async () => {
  const dom = await installDom();
  const { SevenRateSettings } = await import("@/pages/admin/settings/seven-rate-settings");
  const { default: service } = await import("@/utils/requests/service");
  const cfg = { origin: "https://ai.example.com", unit_cost: 500, unit_credits: 100, label: "USD" };
  const get = spyOn(service, "get").mockResolvedValue(cfg);
  const put = spyOn(service, "put").mockResolvedValue({ ...cfg, unit_credits: 3 });
  const view = await dom.mount(<SevenRateSettings />);
  try {
    const field = view.container.querySelector("input");
    const button = view.container.querySelector("button");
    expect(button?.disabled).toBe(true);
    await dom.type(field, "0.5");
    expect(button?.disabled).toBe(true);
    await dom.type(field, "3");
    expect(view.container.textContent).toContain("5 美元 = 15 积分");
    await dom.click(button);
    expect(put).toHaveBeenCalledWith("/admin/settings/seven-rate", {
      expected: 100,
      unit_credits: 3,
    });
    expect(button?.disabled).toBe(true);
  } finally {
    await view.unmount();
    get.mockRestore();
    put.mockRestore();
    dom.restore();
  }
});

test("7Code 刷新报价后需要重新确认，到账仅刷新一次积分流水", async () => {
  const dom = await installDom();
  const { SevenWalletPanel } = await import("@/components/payment/seven-wallet");
  const { default: service } = await import("@/utils/requests/service");
  const { useCreditsStore } = await import("@/store/credits");
  const oldCredits = useCreditsStore.getState().credits;
  const wallet = {
    origin: "https://ai.example.com",
    subject: 10,
    quota: 5000,
    unit_cost: 500,
    unit_credits: 100,
    amount: 0,
    daily: 0,
    threshold: 0,
    label: "USD",
    payments: true,
    verified: true,
  };
  const orders: unknown[] = [];
  const get = spyOn(service, "get").mockImplementation(async (url) =>
    url === "/seven/config" ? wallet : { balance: 0, frozen: 0, available: 0 },
  );
  const post = spyOn(service, "post").mockImplementation(async (url, data) => {
    if (url === "/seven/buy") {
      const order = {
        ...(data as object),
        status: "paid",
        created: 1000,
        credits: wallet.unit_credits,
      };
      orders.push(order);
      return order;
    }
    return { ...wallet, orders: [...orders] };
  });
  const credited = mock(() => {});
  const view = await dom.mount(<SevenWalletPanel onCredited={credited} />);
  const button = (label: string) =>
    [...view.container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
  const refresh = () => dom.click(view.container.querySelector('[aria-label="刷新 7Code 余额"]'));
  try {
    await dom.click(button("兑换 100 积分"));
    expect(button("确认扣除 1 USD")).toBeDefined();
    wallet.unit_credits = 80;
    await refresh();
    expect(view.container.textContent).not.toContain("确认扣除 1 USD");
    await dom.click(button("兑换 80 积分"));
    expect(orders).toHaveLength(0);
    await dom.click(button("确认扣除 1 USD"));
    expect(orders).toHaveLength(1);
    expect(credited).toHaveBeenCalledTimes(1);
    await refresh();
    expect(credited).toHaveBeenCalledTimes(1);
  } finally {
    await view.unmount();
    get.mockRestore();
    post.mockRestore();
    useCreditsStore.setState({ credits: oldCredits });
    dom.restore();
  }
});
