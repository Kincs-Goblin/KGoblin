"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

import { emitSparks, type SparkTone } from "./sparks";

export type Relic = { src: string; tone: SparkTone };

type Slot = {
  side: "l" | "r";
  /** Függőleges hely a lap magasságának százalékában. */
  top: number;
  size: string;
  /** Parallax-arány: mennyivel tér el a görgetéstől. */
  speed: number;
  dur: number;
  delay: number;
  /** Csak széles képernyőn látszik (mobilon 2-3 tárgy marad). */
  wide?: boolean;
};

const slots: Slot[] = [
  { side: "r", top: 3.5, size: "clamp(80px, 8vw, 140px)", speed: 0.28, dur: 10.5, delay: 0 },
  { side: "l", top: 9, size: "clamp(70px, 6.5vw, 112px)", speed: 0.2, dur: 12.8, delay: -3 },
  {
    side: "l",
    top: 19,
    size: "clamp(80px, 7vw, 124px)",
    speed: 0.3,
    dur: 13.5,
    delay: -1,
    wide: true,
  },
  {
    side: "r",
    top: 27,
    size: "clamp(64px, 5.5vw, 96px)",
    speed: 0.24,
    dur: 11.2,
    delay: -5,
    wide: true,
  },
  {
    side: "l",
    top: 37,
    size: "clamp(64px, 5.5vw, 96px)",
    speed: 0.26,
    dur: 12,
    delay: -2,
    wide: true,
  },
  {
    side: "r",
    top: 46,
    size: "clamp(70px, 6vw, 108px)",
    speed: 0.3,
    dur: 14.2,
    delay: -4,
    wide: true,
  },
  {
    side: "l",
    top: 55,
    size: "clamp(64px, 5.5vw, 96px)",
    speed: 0.22,
    dur: 12,
    delay: -6,
    wide: true,
  },
  {
    side: "r",
    top: 64,
    size: "clamp(76px, 6.5vw, 116px)",
    speed: 0.26,
    dur: 13.2,
    delay: -2.5,
    wide: true,
  },
  {
    side: "l",
    top: 73,
    size: "clamp(84px, 7.5vw, 130px)",
    speed: 0.28,
    dur: 13.5,
    delay: -1.5,
    wide: true,
  },
  {
    side: "r",
    top: 82,
    size: "clamp(70px, 6vw, 108px)",
    speed: 0.22,
    dur: 12.3,
    delay: -3.5,
    wide: true,
  },
  { side: "l", top: 91, size: "clamp(76px, 6.5vw, 116px)", speed: 0.26, dur: 11.7, delay: -3 },
];

/** Legfeljebb ennyi pixelt tér ki a tárgy a kurzor elől, hogy rá lehessen kattintani. */
const MAX_DODGE = 42;
const DODGE_RADIUS = 200;

/**
 * Lebegő díszítő tárgyak (kövek, bájitalok) a pergamen margójában. A lebegés CSS; a JS a parallaxot, az
 * egér elől való rugós kitérést és a kattintásra villanást adja. Csökkentett mozgásnál semmi nem mozog.
 */
export function FloatingRelics({ relics }: { relics: Relic[] }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const els = Array.from(root.querySelectorAll<HTMLElement>(".kg-relic"));
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const state = els.map(() => ({ cx: 0, cy: 0, ox: 0, oy: 0, kick: 0 }));
    let mx = -9999;
    let my = -9999;
    let frame = 0;

    const measure = () => {
      els.forEach((el, i) => {
        const prev = el.style.transform;
        el.style.transform = "none";
        const r = el.getBoundingClientRect();
        state[i]!.cx = r.left + r.width / 2;
        state[i]!.cy = r.top + window.scrollY + r.height / 2;
        el.style.transform = prev;
      });
    };

    const update = () => {
      const y = window.scrollY;
      const vh = window.innerHeight;
      els.forEach((el, i) => {
        const s = state[i]!;
        const par = (s.cy - (y + vh / 2)) * Number(el.dataset.speed);
        let tx = 0;
        let ty = 0;
        const dx = s.cx - mx;
        const dy = s.cy - y + par - my;
        const d = Math.hypot(dx, dy);
        if (d < DODGE_RADIUS) {
          const k = 1 - d / DODGE_RADIUS;
          const push = k * k * MAX_DODGE;
          tx = (dx / (d || 1)) * push;
          ty = (dy / (d || 1)) * push;
        }
        s.ox += (tx - s.ox) * 0.045;
        s.oy += (ty - s.oy) * 0.045;
        s.kick *= 0.96;
        el.style.transform = `translate3d(${s.ox.toFixed(1)}px, ${(par + s.oy - s.kick).toFixed(1)}px, 0) rotate(${(s.ox * 0.25).toFixed(2)}deg)`;
      });
    };

    const loop = () => {
      update();
      frame = requestAnimationFrame(loop);
    };
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      frame = requestAnimationFrame(() => {
        update();
        ticking = false;
      });
    };
    const onMove = (e: PointerEvent) => {
      mx = e.clientX;
      my = e.clientY;
    };
    const onLeave = () => {
      mx = -9999;
      my = -9999;
    };
    const onResize = () => {
      measure();
      update();
    };

    measure();
    update();
    window.addEventListener("resize", onResize);
    window.addEventListener("load", onResize);
    if (finePointer) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
      frame = requestAnimationFrame(loop);
    } else {
      window.addEventListener("scroll", onScroll, { passive: true });
    }

    // A képernyő alatti tárgyak akkor gurulnak be, amikor odaér a görgetés.
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          delete (entry.target as HTMLElement).dataset.pending;
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => {
      if (el.getBoundingClientRect().top > window.innerHeight) {
        el.dataset.pending = "";
        io.observe(el);
      }
    });

    // Kattintásra villanás, fénygyűrű és szikrák a tárgy színében.
    const cleanups = els.map((el, i) => {
      const fx = el.querySelector<HTMLElement>(".kg-relic-fx");
      if (!fx) return () => {};
      const onClick = () => {
        delete fx.dataset.zap;
        void fx.offsetWidth;
        fx.dataset.zap = "";
        const ring = document.createElement("span");
        ring.className = "kg-relic-ring";
        ring.addEventListener("animationend", () => ring.remove());
        fx.append(ring);
        state[i]!.kick = 26;
        const r = fx.getBoundingClientRect();
        emitSparks({
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          tone: el.dataset.tone === "sapphire" ? "sapphire" : "ruby",
        });
      };
      const onEnd = (e: AnimationEvent) => {
        if (e.animationName === "kg-zap") delete fx.dataset.zap;
      };
      fx.addEventListener("click", onClick);
      fx.addEventListener("animationend", onEnd);
      return () => {
        fx.removeEventListener("click", onClick);
        fx.removeEventListener("animationend", onEnd);
      };
    });

    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
      cleanups.forEach((fn) => fn());
      window.removeEventListener("resize", onResize);
      window.removeEventListener("load", onResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  if (relics.length === 0) return null;

  return (
    <div ref={rootRef} aria-hidden="true" className="kg-relics">
      {slots.map((slot, i) => {
        const relic = relics[i % relics.length]!;
        const left = slot.side === "l";
        return (
          <div
            key={`${slot.side}-${slot.top}`}
            className="kg-relic"
            data-side={slot.side}
            data-tone={relic.tone}
            data-speed={slot.speed}
            data-wide={slot.wide ? "" : undefined}
            style={{ top: `${slot.top}%`, width: slot.size }}
          >
            <div
              className="kg-relic-roll"
              style={
                {
                  "--from": left ? "-120px" : "120px",
                  "--spin": left ? "-60deg" : "60deg",
                } as React.CSSProperties
              }
            >
              <span className="kg-relic-fx">
                <span
                  className="kg-relic-bob"
                  style={
                    { "--dur": `${slot.dur}s`, "--delay": `${slot.delay}s` } as React.CSSProperties
                  }
                >
                  <Image
                    src={relic.src}
                    alt=""
                    width={420}
                    height={420}
                    unoptimized
                    draggable={false}
                  />
                </span>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
