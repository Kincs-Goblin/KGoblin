import { cn } from "@/shared/lib/utils";

import { InkSwash } from "./ink-swash";

type SectionHeadingProps = {
  id: string;
  children: React.ReactNode;
  className?: string;
};

/** Szakaszfej: bordó cím, alatta kirajzolódó tinta-aláhúzás. */
export function SectionHeading({ id, children, className }: SectionHeadingProps) {
  return (
    <div className={cn("grid justify-items-start gap-2", className)}>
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
