"use client";

import { cn } from "@/shared/lib/utils";

import type { Rarity } from "../model/types";

type CardMotionProps = {
  rarity: Rarity;
  className?: string;
  children: React.ReactNode;
};

/**
 * A tárgylap mozgása: hoverre felemelkedik, egérrel a kurzor felé billen, és fény követi; a legendás lap
 * keretén fény fut körbe (globals.css `.kg-item`). Csak CSS-változókat állít, a `transform` a CSS-ben
 * van, így csökkentett mozgásnál a billenés elmarad. Érintésnél nincs billenés.
 */
export function CardMotion({ rarity, className, children }: CardMotionProps) {
  function handlePointerMove(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") return;
    const card = event.currentTarget;
    const rect = card.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    card.dataset.tilting = "";
    card.style.setProperty("--ry", `${((px - 0.5) * 12).toFixed(2)}deg`);
    card.style.setProperty("--rx", `${((0.5 - py) * 10).toFixed(2)}deg`);
    card.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
    card.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
  }

  function handlePointerLeave(event: React.PointerEvent<HTMLElement>) {
    const card = event.currentTarget;
    delete card.dataset.tilting;
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
  }

  return (
    <article
      data-rarity={rarity}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={cn("kg-item group", className)}
    >
      {children}
    </article>
  );
}
