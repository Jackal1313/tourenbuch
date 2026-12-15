import { cn } from "@/lib/utils";

/**
 * Logo-Symbol (siehe `public/logo.svg`), inline und themefaehig:
 * Seiten in `--primary` (Latschengruen), Spur und Gipfelkreuz in `--tb-alpenglow`.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("size-7 shrink-0", className)}>
      <g fill="var(--primary)">
        <path d="M4 51 22 25l9 13v18c-8-4-18-5-27-2Z" />
        <path d="M33 38 44 17l16 34v3c-9-3-19-2-27 2Z" />
      </g>
      <g fill="none" stroke="var(--tb-alpenglow)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 49 18 40l8 4 9-10 9-11" strokeDasharray="1 5" />
        <path d="M44 6v10M40 9.5h8" />
      </g>
    </svg>
  );
}
