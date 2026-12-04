"use client";

import { motion } from "motion/react";

import { cn } from "@/shared/lib/utils";
import { duration, spring } from "@/shared/ui/motion";

import type { Rarity } from "../model/types";

const rarityGlow: Record<Rarity, string> = {
  common: "shadow-[0_0_18px_0_var(--glow)]",
  rare: "shadow-[0_0_20px_1px_var(--rarity-rare)]",
  epic: "shadow-[0_0_20px_1px_var(--rarity-epic)]",
  legendary: "shadow-[0_0_24px_2px_var(--rarity-legendary)]",
};

type CardMotionProps = {
  rarity: Rarity;
  className?: string;
  children: React.ReactNode;
};

/**
 * A termékkártya mozgása: vékony, a ritkaság színében derengő keret, hoverre felemelkedik és a fény
 * erősödik; a legendás kártya keretén lassú fény fut körbe. Csak `transform` és `opacity` animálódik;
 * csökkentett mozgásnál a transform elmarad.
 */
export function CardMotion({ rarity, className, children }: CardMotionProps) {
  return (
    <motion.article
      initial="rest"
      animate="rest"
      whileHover="hover"
      variants={{ rest: { y: 0 }, hover: { y: -6 } }}
      transition={spring.gentle}
      data-rarity={rarity}
      className={cn(
        "frame-rarity group relative flex h-full flex-col rounded-xl p-3 focus-within:ring-2 focus-within:ring-ring/60",
        className,
      )}
    >
      <motion.div
        aria-hidden="true"
        variants={{ rest: { opacity: 0 }, hover: { opacity: 0.55 } }}
        transition={{ duration: duration.base }}
        className={cn("pointer-events-none absolute -inset-px rounded-xl", rarityGlow[rarity])}
      />
      {rarity === "legendary" ? (
        <div
          aria-hidden="true"
          className="mask-frame-line pointer-events-none absolute -inset-px overflow-hidden rounded-xl"
        >
          <motion.div
            className="absolute top-1/2 left-1/2 aspect-square w-[300%] -translate-x-1/2 -translate-y-1/2 bg-[conic-gradient(from_0deg,transparent_0_72%,var(--rarity-legendary)_88%,transparent_100%)]"
            animate={{ rotate: 360 }}
            transition={{ duration: 6, ease: "linear", repeat: Infinity }}
          />
        </div>
      ) : null}
      <div className="relative flex h-full flex-col">{children}</div>
    </motion.article>
  );
}
