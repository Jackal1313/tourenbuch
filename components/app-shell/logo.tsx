import Link from "next/link";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo-mark";

/** Logo-Symbol + Wortmarke (Fraunces). Mit `href` als Link, sonst reines Element. */
export function Logo({ href = "/tours", size = "md", className }: { href?: string | null; size?: "md" | "lg"; className?: string }) {
  const content = (
    <>
      <LogoMark className={size === "lg" ? "size-12" : "size-8"} />
      <span>Tourenbuch</span>
    </>
  );
  const classes = cn(
    "flex items-center gap-2 font-heading font-semibold tracking-tight text-primary",
    size === "lg" ? "text-3xl" : "text-xl",
    className,
  );
  return href ? (
    <Link href={href} className={classes} aria-label="Tourenbuch – Startseite">
      {content}
    </Link>
  ) : (
    <div className={classes}>{content}</div>
  );
}
