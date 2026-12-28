import { expect, spyOn, test } from "bun:test";
import { installDom } from "@/tests/helpers/dom";

test("7Code 接入设置可只读查看，修改时不能沿用不同站点的密钥", async () => {
  const dom = await installDom();
  const { SevenConnectionForm } = await import("@/pages/admin/settings/seven-settings");
  const { default: service } = await import("@/utils/requests/service");
  const cfg = {
    origin: "https://ai.example.com",
    revision: 4,
    enabled: true,
    has_secret: true,
    can_store_secret: true,
  };
  const put = spyOn(service, "put").mockResolvedValue({
    ...cfg,
    revision: 5,
    origin: "https://new.example.com",
  });
  const render = (canWrite: boolean) =>
    dom.mount(<SevenConnectionForm initial={cfg} canWrite={canWrite} />);
  const readonly = await render(false);
  expect(readonly.container.querySelector("input")?.disabled).toBe(true);
  expect(readonly.container.querySelector("input[type=password]")).toBeNull();
  await readonly.unmount();
  const view = await render(true);
  try {
    const field = (id: string) => view.container.querySelector("#seven-" + id);
    const button = view.container.querySelector<HTMLButtonElement>("button[type=submit]");
    await dom.type(field("origin"), "https://new.example.com");
    await dom.type(field("password"), "admin-test");
    expect(button?.disabled).toBe(true);
    const key = "new-key!".repeat(5);
    await dom.type(field("secret"), key);
    expect(button?.disabled).toBe(false);
    await dom.click(button);
    expect(put).toHaveBeenCalledWith("/admin/settings/seven", {
      revision: 4,
      origin: "https://new.example.com",
      enabled: true,
      password: "admin-test",
      secret: key,
    });
    expect((field("secret") as HTMLInputElement).value).toBe("");
    expect((field("password") as HTMLInputElement).value).toBe("");
  } finally {
    await view.unmount();
    put.mockRestore();
    dom.restore();
  }
});
