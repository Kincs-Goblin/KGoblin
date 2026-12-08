"use client";

import { MotionConfig } from "motion/react";

/**
 * A Motion-animációk a `prefers-reduced-motion` rendszerbeállítástól függetlenül futnak (ADR-0022): a
 * mozgás a brand élményének része, kikapcsolási lehetőség nincs.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="never">{children}</MotionConfig>;
}
