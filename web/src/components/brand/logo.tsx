import { useSite } from "@/store/site";
import { useId, type SVGProps } from "react";

import { cn } from "@/lib/utils";

/** 与站点原型一致的场记板，拆开三段斜纹以沿用原加载动效。 */
const SMALL_MAX = 24;
const strokes = {
  left: "M2 9a5 5 0 0 1 5-5h11L9 16H2zm0 10h7L2 29z",
  right: "M34 7v20a5 5 0 0 1-5 5H19l10-13h5v-3h-8z",
  beam: "M7 32l10-13h8L15 32zM22 4h9l-9 12h-9z",
};

/** 后台草稿使用独立的标记，不读取已保存的自定义图标。 */
export function DefaultMark({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 36 36" width={22} height={22} aria-hidden="true" fill={color}>
      <path d={strokes.left + strokes.right + strokes.beam} />
    </svg>
  );
}

type LogoProps = Omit<SVGProps<SVGSVGElement>, "viewBox" | "width" | "height"> & {
  size?: number;
  bright?: boolean;
  animated?: boolean;
};

/** 大尺寸的中间斜纹带轻微明暗变化。 */
function BeamGradient({ id, beam }: { id: string; beam: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={beam} stopOpacity={0.78} />
      <stop offset="0.5" stopColor={beam} />
      <stop offset="1" stopColor={beam} stopOpacity={0.78} />
    </linearGradient>
  );
}

/** 使用站点图标。默认场记板在深色舞台上使用亮色，加载时分层播放。 */
export function Logo({
  size = 32,
  bright = false,
  animated = false,
  className,
  ...props
}: LogoProps) {
  const uid = useId();
  const { logo, logo_dark } = useSite();
  if (logo || logo_dark) {
    const light = logo || logo_dark,
      dark = logo_dark || light;
    return (
      <span
        data-slot="logo"
        className={cn("inline-flex shrink-0", className)}
        style={{ width: size, height: size }}
      >
        {!bright && <img className="size-full object-contain dark:hidden" src={light} alt="" />}
        <img
          className={cn("size-full object-contain", !bright && "hidden dark:block")}
          src={dark}
          alt=""
        />
      </span>
    );
  }
  const gradientId = `${uid}-beam`;
  const beam = bright ? "var(--beam-bright)" : "var(--beam)";
  const variant = size <= SMALL_MAX && !animated ? "small" : "large";

  if (animated) {
    const layer = "absolute inset-0 size-full overflow-visible";
    return (
      <span
        aria-hidden="true"
        data-slot="logo"
        className={cn("logo-anim relative inline-block shrink-0", className)}
        style={{ width: size, height: size, color: beam }}
      >
        <span data-part="glow" className={layer}>
          <svg viewBox="0 0 36 36" className={cn(layer, "blur-[6px]")}>
            <path d={strokes.beam} fill={beam} />
          </svg>
        </span>
        <span data-part="left" className={layer}>
          <svg viewBox="0 0 36 36" className={layer}>
            <path d={strokes.left} fill="currentColor" />
          </svg>
        </span>
        <span data-part="right" className={layer}>
          <svg viewBox="0 0 36 36" className={layer}>
            <path d={strokes.right} fill="currentColor" />
          </svg>
        </span>
        <span data-part="beam" className={layer}>
          <svg viewBox="0 0 36 36" className={layer}>
            <defs>
              <BeamGradient id={gradientId} beam={beam} />
            </defs>
            <path d={strokes.beam} fill={`url(#${gradientId})`} />
          </svg>
        </span>
      </span>
    );
  }

  return (
    <svg
      viewBox="0 0 36 36"
      width={size}
      height={size}
      aria-hidden="true"
      data-slot="logo"
      data-variant={variant}
      className={cn("shrink-0", className)}
      {...props}
      style={{ color: beam, ...props.style }}
    >
      {variant === "large" && (
        <defs>
          <BeamGradient id={gradientId} beam={beam} />
        </defs>
      )}
      <path d={strokes.left} fill="currentColor" />
      <path d={strokes.right} fill="currentColor" />
      <path d={strokes.beam} fill={variant === "large" ? `url(#${gradientId})` : beam} />
    </svg>
  );
}
