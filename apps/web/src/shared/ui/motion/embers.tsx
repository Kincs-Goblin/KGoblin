"use client";

import { useEffect, useRef } from "react";

import { SPARKS_EVENT, type SparksDetail } from "./sparks";

type Ember = {
  x: number;
  y: number;
  r: number;
  vy: number;
  sway: number;
  ph: number;
  blue: boolean;
  life: number;
};

type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  blue: boolean;
};

/**
 * Felszálló parázs- és manaszikrák egy rögzített canvason, plusz a lebegő tárgyak kattintásos
 * szikra-robbanása (`SPARKS_EVENT`). Csak desktopon (700px felett), rejtett lapon szünetel,
 * csökkentett mozgásnál nem rajzol.
 */
export function Embers() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.innerWidth < 700) {
      cv.style.display = "none";
      return;
    }

    let w = 0;
    let h = 0;
    let embers: Ember[] = [];
    const sparks: Spark[] = [];
    const spawn = (anyY: boolean): Ember => ({
      x: Math.random() * w,
      y: anyY ? Math.random() * h : h + 10,
      r: 0.6 + Math.random() * 1.9,
      vy: 0.12 + Math.random() * 0.36,
      sway: 0.4 + Math.random() * 1.2,
      ph: Math.random() * Math.PI * 2,
      blue: Math.random() < 0.3,
      life: 0.35 + Math.random() * 0.55,
    });
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      embers = Array.from({ length: Math.min(70, Math.round(w / 28)) }, () => spawn(true));
    };
    const onSparks = (e: Event) => {
      const { x, y, tone } = (e as CustomEvent<SparksDetail>).detail;
      for (let k = 0; k < 34; k++) {
        const a = Math.random() * Math.PI * 2;
        const v = 0.8 + Math.random() * 2.8;
        sparks.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - 0.8,
          r: 0.8 + Math.random() * 2.2,
          life: 1,
          blue: tone === "sapphire" ? Math.random() < 0.85 : Math.random() < 0.15,
        });
      }
    };

    let t = 0;
    let frame = 0;
    const dot = (x: number, y: number, r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    const tick = () => {
      t += 0.016;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const p of embers) {
        p.y -= p.vy;
        p.x += Math.sin(t * p.sway * 0.6 + p.ph) * 0.25;
        if (p.y < -12) Object.assign(p, spawn(false));
        const fade = Math.min(1, (h - p.y) / 120) * Math.min(1, p.y / 140);
        const a = Math.max(0, p.life * fade * (0.7 + 0.3 * Math.sin(t * 2.4 + p.ph)));
        dot(
          p.x,
          p.y,
          p.r * 4,
          `rgba(${p.blue ? "120,170,255" : "255,150,70"},${(a * 0.18).toFixed(3)})`,
        );
        dot(p.x, p.y, p.r, `rgba(${p.blue ? "200,225,255" : "255,215,150"},${a.toFixed(3)})`);
      }
      for (let k = sparks.length - 1; k >= 0; k--) {
        const s = sparks[k]!;
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.975;
        s.vy = s.vy * 0.975 + 0.035;
        s.life -= 0.009;
        if (s.life <= 0) {
          sparks.splice(k, 1);
          continue;
        }
        dot(
          s.x,
          s.y,
          s.r * 4,
          `rgba(${s.blue ? "120,175,255" : "255,140,70"},${(s.life * 0.3).toFixed(3)})`,
        );
        dot(s.x, s.y, s.r, `rgba(${s.blue ? "220,235,255" : "255,230,170"},${s.life.toFixed(3)})`);
      }
      ctx.globalCompositeOperation = "source-over";
      frame = requestAnimationFrame(tick);
    };
    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(tick);
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener(SPARKS_EVENT, onSparks);
    document.addEventListener("visibilitychange", onVisibility);
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener(SPARKS_EVENT, onSparks);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="kg-embers" />;
}
