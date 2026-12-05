import { cn } from "@/shared/lib/utils";

import { InkSwash } from "./ink-swash";

type SectionHeadingProps = {
  id: string;
  /** Kis felirat a cím fölött (rubin rombusszal). */
  eyebrow: string;
  children: React.ReactNode;
  className?: string;
};

/** Szakaszfej: kiskapitális felirat, bordó cím, alatta kirajzolódó tinta-aláhúzás. */
export function SectionHeading({ id, eyebrow, children, className }: SectionHeadingProps) {
  return (
    <div className={cn("grid justify-items-start gap-2", className)}>
      <p className="kg-eyebrow">{eyebrow}</p>
      <h2
        id={id}
        className="text-engraved text-[clamp(1.6rem,2.6vw,2.5rem)] leading-tight font-bold"
      >
        {children}
      </h2>
      <InkSwash />
    </div>
  );
}
