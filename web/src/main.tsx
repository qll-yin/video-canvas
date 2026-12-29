import { applySite, initialSite, defaults } from "@/store/site";
import { applySiteTheme } from "@/store/settings";
import { getSite } from "@/api/site";
import { language } from "@/i18n/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";

async function start() {
  document.documentElement.lang = language;
  const site = initialSite ?? (await getSite().catch(() => defaults));
  applySite(site);
  applySiteTheme(site.theme);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
void start();
