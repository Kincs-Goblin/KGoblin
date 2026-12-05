"use client";

import { motion } from "motion/react";

import { cn } from "@/shared/lib/utils";

const draw = {
  hidden: { pathLength: 0 },
  shown: { pathLength: 1 },
};

/**
 * Kirajzolódó tinta-aláhúzás a szakaszcímek alatt (saját rajz): két ecsetvonás és egy rombusz-hegy.
 * Görgetésre egyszer rajzolódik ki; csökkentett mozgásnál a `MotionConfig` azonnal a végállapotot adja.
 */
export function InkSwash({ className }: { className?: string }) {
  return (
    <motion.svg
      viewBox="0 0 220 20"
      aria-hidden="true"
      focusable="false"
      className={cn("kg-swash", className)}
      initial="hidden"
      whileInView="shown"
      viewport={{ once: true, margin: "0px 0px -15% 0px" }}
    >
      <motion.path
        d="M3 13 C 38 4, 70 17, 108 10 S 172 3, 200 9"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.6}
        strokeLinecap="round"
        variants={draw}
        transition={{ duration: 1.3, ease: [0.65, 0, 0.35, 1], delay: 0.15 }}
      />
      <motion.path
        d="M14 16 C 50 10, 86 19, 124 14 S 168 9, 192 12"
        fill="none"
        stroke="currentColor"
        strokeWidth={1}
        strokeLinecap="round"
        opacity={0.55}
        variants={draw}
        transition={{ duration: 1.3, ease: [0.65, 0, 0.35, 1], delay: 0.4 }}
      />
      <motion.path
        d="M204 9 l5 -4.5 l5 4.5 l-5 4.5z"
        fill="currentColor"
        style={{ transformBox: "fill-box", transformOrigin: "center" }}
        variants={{ hidden: { scale: 0 }, shown: { scale: 1 } }}
        transition={{ type: "spring", stiffness: 380, damping: 14, delay: 1.3 }}
      />
    </motion.svg>
  );
}
