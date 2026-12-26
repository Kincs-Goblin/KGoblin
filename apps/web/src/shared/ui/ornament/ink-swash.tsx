"use client";

import { motion } from "motion/react";

import { cn } from "@/shared/lib/utils";

/**
 * Kirajzolódó tinta-aláhúzás a szakaszcímek alatt (saját rajz): két ecsetvonás és egy rombusz-hegy.
 * Görgetésre egyszer, balról jobbra tárul fel. Csak `clip-path` animálódik (kompozitált); az SVG-vonal
 * hosszának animálása a fő szálon futna, és minden képkockán layoutot kérne.
 */
export function InkSwash({ className }: { className?: string }) {
  return (
    <motion.svg
      viewBox="0 0 220 20"
      aria-hidden="true"
      focusable="false"
      className={cn("kg-swash", className)}
      initial={{ clipPath: "inset(0% 100% 0% 0%)" }}
      whileInView={{ clipPath: "inset(0% 0% 0% 0%)" }}
      viewport={{ once: true, margin: "0px 0px -15% 0px" }}
      transition={{ duration: 1.4, ease: [0.65, 0, 0.35, 1], delay: 0.15 }}
    >
      <path
        d="M3 13 C 38 4, 70 17, 108 10 S 172 3, 200 9"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.6}
        strokeLinecap="round"
      />
      <path
        d="M14 16 C 50 10, 86 19, 124 14 S 168 9, 192 12"
        fill="none"
        stroke="currentColor"
        strokeWidth={1}
        strokeLinecap="round"
        opacity={0.55}
      />
      <path d="M204 9 l5 -4.5 l5 4.5 l-5 4.5z" fill="currentColor" />
    </motion.svg>
  );
}
