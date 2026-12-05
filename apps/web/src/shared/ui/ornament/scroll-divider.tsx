"use client";

import { motion } from "motion/react";

import { cn } from "@/shared/lib/utils";

/**
 * Szakaszelválasztó arany filigrán (brand-grafika, `--asset-divider`): amikor a képernyőre ér, középről
 * kifelé rajzolódik ki. Csak `clip-path` animálódik.
 */
export function ScrollDivider({ className }: { className?: string }) {
  return (
    <motion.div
      aria-hidden="true"
      className={cn("kg-divider", className)}
      initial={{ clipPath: "inset(0% 50% 0% 50%)" }}
      whileInView={{ clipPath: "inset(0% 0% 0% 0%)" }}
      viewport={{ once: true, margin: "0px 0px -12% 0px" }}
      transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
    />
  );
}
