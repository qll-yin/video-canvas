import { ChevronDown, Languages } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { language, languages, switchLanguage, uiText } from "@/i18n/ui";

function hasVisibleDraft() {
  return (
    Array.from(
      document.querySelectorAll<HTMLInputElement>(
        "input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),textarea",
      ),
    ).some((el) => el.value && el.offsetParent !== null) ||
    Array.from(document.querySelectorAll<HTMLElement>('[contenteditable="true"]')).some(
      (el) => el.offsetParent !== null && el.innerText.trim(),
    )
  );
}

/** 登录页、工作台和站点设置共用。站点表单自行检测草稿，避免将已保存的字段当作输入。 */
export function LanguagePicker({
  disabled = false,
  compact = false,
  side = "bottom",
  guardInputs = true,
}: {
  disabled?: boolean;
  compact?: boolean;
  side?: "top" | "bottom";
  guardInputs?: boolean;
}) {
  function select(next: string) {
    if (disabled || next === language) return;
    if (
      guardInputs &&
      hasVisibleDraft() &&
      !window.confirm(uiText("切换语言会刷新页面，未提交的内容将丢失。继续吗？"))
    )
      return;
    switchLanguage(next);
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        type="button"
        disabled={disabled}
        aria-label={uiText("语言")}
        className="group inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full px-2.5 text-sm outline-none hover:bg-current/5 focus-visible:ring-2 data-popup-open:bg-current/5 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Languages className="size-4" />
        <span className={compact ? "max-sm:hidden" : ""} lang={language}>
          {languages[language]}
        </span>
        <ChevronDown
          className={compact ? "size-3.5 opacity-60 max-sm:hidden" : "size-3.5 opacity-60"}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-40"
        side={side}
        align={side === "top" ? "start" : "end"}
        sideOffset={6}
      >
        <DropdownMenuRadioGroup value={language} onValueChange={select}>
          {Object.entries(languages).map(([id, label]) => (
            <DropdownMenuRadioItem key={id} value={id} lang={id}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
