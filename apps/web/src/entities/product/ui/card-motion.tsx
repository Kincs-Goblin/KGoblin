"use client";

import { cn } from "@/shared/lib/utils";

import type { Rarity } from "../model/types";

type CardMotionProps = {
  rarity: Rarity;
  className?: string;
  children: React.ReactNode;
};

/**
 * A tárgylap mozgása (globals.css `.kg-item-wrap`, `.kg-item`): hoverre felemelkedik, egérrel a kurzor
 * felé billen, és fényfolt követi; a legendás lap keretén fény fut körbe. A billenést és a fényfolt
 * helyét közvetlenül az elemek `transform`-jába írja (nem öröklődő CSS-változóba, ami az egész lap
 * stílusát újraszámoltatná); az árnyék és a fényfolt csak átlátszósággal vált, a körbefutó fény a lap
 * mögött forgó réteg, amelynek a közepét a lap háttere takarja. Így minden mozgás a kompozitoron fut,
 * festés nélkül. Érintésnél nincs billenés.
 */
export function CardMotion({ rarity, className, children }: CardMotionProps) {
  function handlePointerMove(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") return;
    const card = event.currentTarget;
    const rect = card.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width;
    const py = (event.clientY - rect.top) / rect.height;
    card.dataset.tilting = "";
    card.style.transform = `perspective(900px) rotateX(${((0.5 - py) * 10).toFixed(2)}deg) rotateY(${((px - 0.5) * 12).toFixed(2)}deg) translateY(-6px)`;
    const glare = card.querySelector<HTMLElement>("[data-glare]");
    if (glare) {
      glare.style.transform = `translate(${(px * rect.width).toFixed(1)}px, ${(py * rect.height).toFixed(1)}px)`;
    }
  }

  function handlePointerLeave(event: React.PointerEvent<HTMLElement>) {
    const card = event.currentTarget;
    delete card.dataset.tilting;
    card.style.transform = "";
  }

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="kg-item-wrap group"
    >
      <span aria-hidden="true" className="kg-item-shadow" />
      {rarity === "legendary" ? (
        <span aria-hidden="true" className="kg-item-orbit">
          <i />
        </span>
      ) : null}
      <article data-rarity={rarity} className={cn("kg-item", className)}>
        {children}
        <span aria-hidden="true" className="kg-item-glare">
          <i data-glare="" />
        </span>
      </article>
    </div>
  );
}
