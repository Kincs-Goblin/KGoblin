"use client";

import { useEffect, useRef } from "react";

/** Ennyi görgetés után húzódik össze a tekercs. */
const COMPACT_AFTER = 120;
/** Ennyi görgetés után bújik el lefelé görgetéskor. */
const HIDE_AFTER = 420;

type HeaderShellProps = {
  children: React.ReactNode;
};

/**
 * A ragadós fejléc viselkedése: görgetésre összehúzódik (`data-compact`), lefelé görgetve elbújik,
 * felfelé visszajön (`data-hidden`), a `data-header-progress` elem a görgetés arányát mutatja. Az attribútumokat közvetlenül a
 * DOM-on állítja, hogy a görgetés ne rendereljen újra. Csökkentett mozgásnál és amíg a fejlécen belül
 * van a fókusz (pl. a keresőben), nem bújik el.
 */
export function HeaderShell({ children }: HeaderShellProps) {
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const progress = header.querySelector<HTMLElement>("[data-header-progress]");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lastY = window.scrollY;
    let ticking = false;

    const frame = () => {
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progress) progress.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max) : 0})`;
      header.toggleAttribute("data-compact", y > COMPACT_AFTER);
      if (!reduce) {
        const focusInside = header.contains(document.activeElement);
        if (y > HIDE_AFTER && y > lastY + 2 && !focusInside)
          header.toggleAttribute("data-hidden", true);
        else if (y < lastY - 2 || y <= HIDE_AFTER || focusInside)
          header.toggleAttribute("data-hidden", false);
      }
      lastY = y;
      ticking = false;
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(frame);
    };
    const onFocusIn = () => header.toggleAttribute("data-hidden", false);

    frame();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    header.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      header.removeEventListener("focusin", onFocusIn);
    };
  }, []);

  return (
    <header ref={headerRef} className="kg-header">
      {children}
    </header>
  );
}
