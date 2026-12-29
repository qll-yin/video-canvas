import { test, expect, spyOn } from "bun:test";
import { createMemoryRouter, RouterProvider } from "react-router";
import { installDom } from "@/tests/helpers/dom";
import { defaults, useSite, type SiteSettings } from "@/store/site";

test("站点设置只有超级管理员能写，预览不修改线上资料，保存后重新读取", async () => {
  const dom = await installDom();
  dom.win.localStorage.setItem("video-canvas-language", "zh-CN");
  const { default: service } = await import("@/utils/requests/service");
  const { useAdminStore } = await import("@/store/admin");
  const { default: Settings } = await import("@/pages/admin/settings/site-settings");
  const role = useAdminStore.getState().role;
  let site = { ...defaults };
  const read = spyOn(service, "get").mockImplementation(async () => site);
  const write = spyOn(service, "put").mockImplementation(async (_path, body) => {
    site = body as SiteSettings;
    return site;
  });
  const router = createMemoryRouter([{ path: "/", element: <Settings /> }]);
  useAdminStore.setState({ role: "admin" });
  const { container, unmount } = await dom.mount(<RouterProvider router={router} />);
  const button = (name: string) =>
    Array.from(container.querySelectorAll("button")).find((el) => el.textContent === name);
  try {
    expect(read).toHaveBeenCalledWith("/admin/settings/site");
    expect(button("保存")).toBeUndefined();
    expect(container.querySelector<HTMLInputElement>("input")?.disabled).toBe(true);
    await dom.act(async () => {
      useAdminStore.setState({ role: "super_admin" });
    });
    const name = container.querySelector("input");
    await dom.type(name, "新名称");
    const english = container.querySelector<HTMLInputElement>('input[value="Opening Act"]');
    expect(english?.disabled).toBe(false);
    await dom.type(english, "New Studio");
    expect(container.querySelector("aside")?.textContent).toContain("新名称");
    expect(useSite.getState().name).toBe(defaults.name);
    await dom.click(button("外观"));
    await dom.click(button("浅色"));
    await dom.click(button("薄荷绿"));
    await dom.click(button("搜索与分享"));
    await dom.type(container.querySelector("section input"), "新的搜索标题");
    expect(write).not.toHaveBeenCalled();
    expect(button("保存")?.disabled).toBe(false);
    await dom.click(button("保存"));
    expect(write).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2);
    expect(useSite.getState()).toMatchObject({
      name: "新名称",
      english_name: "New Studio",
      theme: "light",
      brand_color: "#68dfaf",
      seo_title: "新的搜索标题",
    });
    expect(button("保存")?.disabled).toBe(true);
  } finally {
    await unmount();
    router.dispose();
    read.mockRestore();
    write.mockRestore();
    useSite.setState(defaults);
    useAdminStore.setState({ role });
    const { applySiteTheme } = await import("@/store/settings");
    applySiteTheme(defaults.theme);
    dom.restore();
  }
});

test("登录页标签沿用作品和轮播配置，宣传语与站点草稿一起保存", async () => {
  const dom = await installDom();
  const { default: service } = await import("@/utils/requests/service");
  const { useAdminStore } = await import("@/store/admin");
  const { default: Settings } = await import("@/pages/admin/settings/site-settings");
  const role = useAdminStore.getState().role;
  const settings = { clip_seconds: 7, show_on_login: false, poster_only_on_save_data: true };
  const view = {
    settings,
    items: [
      {
        id: 10,
        enabled: true,
        prompt: "留存的作品",
        video_url: "/existing.mp4",
        poster_url: "",
        model_label: "",
        start_sec: 0,
      },
    ],
  };
  const site = { ...defaults, name: "我的站点", slogan: "原有宣传语" };
  const read = spyOn(service, "get").mockImplementation(async (path) =>
    path === "/admin/settings/showcase" ? view : site,
  );
  const write = spyOn(service, "put").mockImplementation(async (_path, body) => body);
  const router = createMemoryRouter([{ path: "/admin/settings/site", element: <Settings /> }], {
    initialEntries: ["/admin/settings/site?tab=login"],
  });
  useAdminStore.setState({ role: "admin" });
  const { container, unmount } = await dom.mount(<RouterProvider router={router} />);
  const button = (name: string) =>
    Array.from(container.querySelectorAll("button")).find((el) => el.textContent === name);
  const seconds = () => container.querySelector<HTMLButtonElement>('[aria-label="增加一秒"]');
  try {
    expect(read).toHaveBeenCalledWith("/admin/settings/showcase", undefined);
    expect(container.textContent).toContain("留存的作品");
    expect(container.textContent).toContain("登录页播放已关闭");
    expect(container.querySelectorAll("aside video")).toHaveLength(0);
    expect(seconds()?.disabled).toBe(true);
    expect(button("上传视频")).toBeUndefined();
    await dom.act(async () => {
      useAdminStore.setState({ role: "super_admin" });
    });
    expect(button("上传视频")).toBeDefined();
    expect(button("从素材库添加")).toBeDefined();
    const slogan = container.querySelector('input[value="原有宣传语"]');
    await dom.type(slogan, "新宣传语");
    expect(container.querySelector("aside")?.textContent).toContain("新宣传语");
    expect(container.querySelector("aside")?.textContent).toContain("我的站点");
    expect(write).not.toHaveBeenCalled();
    await dom.click(seconds());
    expect(write).toHaveBeenCalledWith("/admin/settings/showcase/settings", {
      ...settings,
      clip_seconds: 8,
    });
    await dom.click(button("品牌资料"));
    expect(container.textContent).not.toContain("登录宣传语");
    await dom.click(button("登录页"));
    expect(router.state.location.search).toBe("?tab=login");
    expect(container.querySelector("aside")?.textContent).toContain("新宣传语");
    await dom.click(button("保存"));
    expect(write).toHaveBeenCalledWith("/admin/settings/site", { ...site, slogan: "新宣传语" });
  } finally {
    await unmount();
    router.dispose();
    read.mockRestore();
    write.mockRestore();
    useSite.setState(defaults);
    useAdminStore.setState({ role });
    dom.restore();
  }
});

test("语言菜单使用项目下拉组件，标记当前语言并保留原文名称", async () => {
  const dom = await installDom();
  const { LanguagePicker } = await import("@/components/brand/language-picker");
  const { container, unmount } = await dom.mount(<LanguagePicker />);
  try {
    expect(container.querySelectorAll("select")).toHaveLength(0);
    const trigger = container.querySelector('[data-slot="dropdown-menu-trigger"]');
    expect(trigger?.getAttribute("aria-label")).toBe("语言");
    await dom.click(trigger);
    const choices = Array.from(dom.win.document.querySelectorAll('[role="menuitemradio"]'));
    expect(choices.map((item) => item.textContent)).toEqual(["简体中文", "繁體中文", "English"]);
    expect(choices[0]?.getAttribute("aria-checked")).toBe("true");
  } finally {
    await unmount();
    dom.restore();
  }
});
