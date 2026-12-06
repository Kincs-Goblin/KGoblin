"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/shared/lib/utils";

import type { Rarity } from "../model/types";

type CardMotionProps = {
  rarity: Rarity;
  className?: string;
  children: React.ReactNode;
};

/** Ekkora a billenés a lap szélén (fok) és az emelés hoverre (px). */
const TILT_X = 10;
const TILT_Y = 12;
const LIFT = 6;
/** Képkockánként ennyit közelít a lap a cél-helyzethez (a 80 ms-os átmenet helyett). */
const EASE = 0.3;

/**
 * A tárgylap mozgása (globals.css `.kg-item-wrap`, `.kg-item`): hoverre felemelkedik, egérrel a kurzor
 * felé billen, és fényfolt követi; a legendás lap keretén fény fut körbe. A billenést képkockánként
 * legfeljebb egyszer írja a `transform`-ba (requestAnimationFrame, simítással), CSS-átmenet nélkül: az
 * egérmozgásonként újrainduló átmenet minden eseménynél stílusszámolást és rétegváltást, vagyis újrafestést
 * kért. A méretet a meg nem döntött szülőről olvassa, mert a megdöntött lap mérete minden lépésben változna.
 * Érintésnél nincs billenés.
 */
export function CardMotion({ rarity, className, children }: CardMotionProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const state = useRef({ active: false, frame: 0, cx: 0, cy: 0, rx: 0, ry: 0, lift: 0 });

  useEffect(() => {
    const s = state.current;
    return () => cancelAnimationFrame(s.frame);
  }, []);

  function tick() {
    const wrap = wrapRef.current;
    const s = state.current;
    s.frame = 0;
    if (!wrap || !s.active) return;
    // A külső keret nem billen, így a mérete stabil.
    const rect = (wrap.parentElement ?? wrap).getBoundingClientRect();
    const px = Math.min(1, Math.max(0, (s.cx - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (s.cy - rect.top) / rect.height));
    const targetRx = (0.5 - py) * TILT_X;
    const targetRy = (px - 0.5) * TILT_Y;
    s.rx += (targetRx - s.rx) * EASE;
    s.ry += (targetRy - s.ry) * EASE;
    s.lift += (LIFT - s.lift) * EASE;
    wrap.style.transform = `perspective(900px) rotateX(${s.rx.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg) translateY(${(-s.lift).toFixed(2)}px)`;
    const glare = wrap.querySelector<HTMLElement>("[data-glare]");
    if (glare) {
      glare.style.transform = `translate(${(px * rect.width).toFixed(1)}px, ${(py * rect.height).toFixed(1)}px)`;
    }
    const settled =
      Math.abs(targetRx - s.rx) < 0.05 &&
      Math.abs(targetRy - s.ry) < 0.05 &&
      Math.abs(LIFT - s.lift) < 0.05;
    if (!settled) s.frame = requestAnimationFrame(tick);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") return;
    const s = state.current;
    if (!s.active) {
      // A nyugalmi helyzetből indul, és a simítás veszi át az emelést is, így nincs ugrás.
      s.active = true;
      const wrap = wrapRef.current;
      if (wrap) {
        wrap.dataset.tilting = "";
        wrap.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg) translateY(0px)";
      }
    }
    s.cx = event.clientX;
    s.cy = event.clientY;
    if (!s.frame) s.frame = requestAnimationFrame(tick);
  }

  function handlePointerLeave() {
    const s = state.current;
    cancelAnimationFrame(s.frame);
    Object.assign(s, { active: false, frame: 0, rx: 0, ry: 0, lift: 0 });
    // Az átmenet visszakapcsol, így a lap a CSS-ben megadott 0,5 s alatt áll vissza.
    const wrap = wrapRef.current;
    if (wrap) {
      delete wrap.dataset.tilting;
      wrap.style.transform = "";
    }
  }

  return (
    // Az egeret a mozdulatlan külső keret figyeli, a lap (`wrapRef`) csak billen.
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="kg-item-hit group"
    >
      <div ref={wrapRef} className="kg-item-wrap">
        <span aria-hidden="true" className="kg-item-shadow" />
        {rarity === "legendary" ? (
          <>
            <span aria-hidden="true" className="kg-item-aura" />
            <span aria-hidden="true" className="kg-item-orbit" data-glow="">
              <i />
            </span>
            <span aria-hidden="true" className="kg-item-orbit">
              <i />
            </span>
          </>
        ) : null}
        <article data-rarity={rarity} className={cn("kg-item", className)}>
          {children}
          <span aria-hidden="true" className="kg-item-glare">
            <i data-glare="" />
          </span>
        </article>
      </div>
    </div>
  );
}
