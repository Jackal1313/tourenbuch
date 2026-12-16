import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Logo-Symbol (siehe `public/logo.svg`), inline und themefaehig:
 * Buchseiten/Berge in `--primary` (Latschengruen), Spur und Gipfelfaehnchen in
 * `--tb-alpenglow`. Die Wegpunkte sparen die Berge per Maske aus (Halo), so
 * stimmt es auf jedem Hintergrund in Hell und Dunkel.
 */
export function LogoMark({ className }: { className?: string }) {
  const maskId = useId();
  return (
    <svg viewBox="56 63 400 400" aria-hidden className={cn("size-7 shrink-0", className)}>
      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
        <rect width="512" height="512" fill="#fff" />
        <path
          d="M80 392 144 320 208 352 280 272 352 184"
          fill="none"
          stroke="#000"
          strokeWidth="30"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="8 40"
        />
      </mask>
      <g transform="translate(0 -22) translate(256 256) scale(.84) translate(-256 -256)">
        <g fill="var(--primary)" mask={`url(#${maskId})`}>
          <path d="M24 460C100 436 186 442 256 480 326 442 412 436 488 460V486C412 462 326 466 256 504 186 466 100 462 24 486Z" />
          <path d="M36 440C108 418 180 422 248 458V466C180 430 108 426 36 448ZM476 440C404 418 332 422 264 458V466C332 430 404 426 476 448Z" />
          <path d="M36 430 176 200 248 304V448C180 412 108 408 36 430ZM264 262 352 136 476 430C404 408 332 412 264 448Z" />
        </g>
        <path
          d="M80 392 144 320 208 352 280 272 352 184"
          fill="none"
          stroke="var(--tb-alpenglow)"
          strokeWidth="20.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="8 40"
        />
        <g
          transform="translate(2 -4)"
          stroke="var(--tb-alpenglow)"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M350 138V78" strokeWidth="9" />
          <path d="M354 80 398 96 354 112Z" fill="var(--tb-alpenglow)" strokeWidth="6" />
        </g>
      </g>
    </svg>
  );
}
