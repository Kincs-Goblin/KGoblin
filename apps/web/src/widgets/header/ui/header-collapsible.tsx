"use client";

import { useEffect, useState } from "react";

import { cn } from "@/shared/lib/utils";

import { hideOnScrollDefaults, nextHidden } from "../lib/hide-on-scroll";

/**
 * A fejléc összecsukható része (menü, mobilon a kereső is): lefelé görgetve felcsúszik a logós sáv mögé és
 * elhalványul, felfelé görgetve visszajön. Ha benne van a fókusz (billentyűzet, gépelés a keresőbe), látszik.
 * Csak `transform` és `opacity` animálódik; csökkentett mozgásnál animáció nélkül vált.
 */
export function HeaderCollapsible({ children }: { children: React.ReactNode }) {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let previousY = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const currentY = window.scrollY;
        setHidden((current) => nextHidden(current, previousY, currentY, hideOnScrollDefaults));
        previousY = currentY;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div
      data-hidden={hidden}
      className={cn(
        "header-glass pointer-events-auto border-b border-border/50 backdrop-blur-sm transition-[translate,opacity] duration-300 ease-out motion-reduce:transition-none",
        "data-[hidden=true]:not-focus-within:pointer-events-none data-[hidden=true]:not-focus-within:-translate-y-full data-[hidden=true]:not-focus-within:opacity-0",
      )}
    >
      {children}
    </div>
  );
}
