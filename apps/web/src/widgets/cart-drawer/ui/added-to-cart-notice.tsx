"use client";

import { CheckIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { useCart } from "@/entities/cart";
import { routes } from "@/shared/config";
import { formatMoney } from "@/shared/lib/format";
import { buttonVariants } from "@/shared/ui/button";
import { duration, easing } from "@/shared/ui/motion";

import { cartDrawerTexts } from "../config/texts";

/** Ennyi ideig látszik a panel, ha nem mutat rá egér és nincs benne a fókusz. */
const AUTO_HIDE_MS = 5000;
/** E fölött a panel a kosárgomb alá igazodik; alatta (mobil) alul, teljes szélességben jelenik meg. */
const WIDE_QUERY = "(min-width: 640px)";

const subscribeNothing = () => () => {};
const subscribeWide = (onChange: () => void) => {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/**
 * „Kosárba tettük” panel (a H&M mini-kosarához hasonlóan): sikeres kosárba tétel után a fejléc kosárgombja
 * alatt nyílik meg a hozzáadott tétellel; ha a fejléc görgetés miatt elbújt, a képernyő tetejére kerül.
 * Mobilon alul, kis margóval jelenik meg, hogy ne takarja a választókat. Magától eltűnik, de amíg egér van rajta vagy benne a fókusz, vár;
 * Escape-pel és a bezáró gombbal is zárható. A fókuszt nem veszi el, a felolvasó csak bejelenti.
 */
export function AddedToCartNotice({
  locale,
  onViewCart,
}: {
  locale?: string;
  onViewCart: () => void;
}) {
  const { lastAdded, dismissAdded } = useCart();
  const isClient = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  const isWide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  );
  const panelRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const deadlineRef = useRef(0);
  const remainingRef = useRef(AUTO_HIDE_MS);

  const pause = useCallback(() => {
    clearTimeout(timerRef.current);
    remainingRef.current = Math.max(1200, deadlineRef.current - Date.now());
  }, []);
  const resume = useCallback(() => {
    clearTimeout(timerRef.current);
    deadlineRef.current = Date.now() + remainingRef.current;
    timerRef.current = setTimeout(dismissAdded, remainingRef.current);
  }, [dismissAdded]);

  const shownAt = lastAdded?.at;
  useEffect(() => {
    if (shownAt === undefined) return;
    const panel = panelRef.current;
    if (panel && isWide) {
      // A fejléc alatt, a kosárgombhoz igazítva; elbújt fejlécnél a képernyő tetején.
      const header = document.querySelector<HTMLElement>(".kg-header");
      const trigger = document.querySelector<HTMLElement>("[data-cart-trigger]");
      const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
      panel.style.top = `${Math.max(12, headerBottom + 8)}px`;
      if (trigger) {
        panel.style.right = `${Math.max(12, window.innerWidth - trigger.getBoundingClientRect().right)}px`;
      }
    }
    remainingRef.current = AUTO_HIDE_MS;
    resume();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissAdded();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timerRef.current);
      window.removeEventListener("keydown", onKey);
    };
  }, [shownAt, isWide, resume, dismissAdded]);

  if (!isClient) return null;

  const item = lastAdded?.item;
  const variantLabel = item?.variation.map((v) => v.value).join(", ");

  return createPortal(
    <AnimatePresence>
      {item ? (
        <motion.div
          key={lastAdded.at}
          ref={panelRef}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: isWide ? -12 : 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: isWide ? -8 : 12 }}
          transition={{ duration: duration.base, ease: easing.out }}
          onPointerEnter={pause}
          onPointerLeave={resume}
          onFocus={pause}
          onBlur={resume}
          className="kg-added fixed inset-x-3 bottom-3 z-45 sm:inset-x-auto sm:bottom-auto sm:w-88"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 font-heading text-sm font-bold text-heading">
              <CheckIcon className="size-4 text-primary" aria-hidden="true" />
              {cartDrawerTexts.addedTitle}
            </p>
            <button
              type="button"
              onClick={dismissAdded}
              aria-label={cartDrawerTexts.addedClose}
              className="-m-1 rounded-sm p-1 text-muted-foreground transition-colors hover:text-heading focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              <XIcon className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 flex gap-3">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-[3px] border border-border/40 bg-white">
              {item.image ? (
                <Image
                  src={item.image.src}
                  alt={item.image.alt}
                  fill
                  sizes="64px"
                  className="object-cover"
                />
              ) : null}
            </div>
            <div className="min-w-0 text-sm">
              <p className="line-clamp-2 font-heading leading-snug font-bold text-foreground">
                {item.name}
              </p>
              {variantLabel ? <p className="text-muted-foreground">{variantLabel}</p> : null}
              <p className="mt-0.5 text-foreground tabular-nums">
                {cartDrawerTexts.addedQuantity(lastAdded.quantity)} ·{" "}
                {formatMoney(item.unitPrice, locale)}
              </p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onViewCart}
              aria-label={cartDrawerTexts.addedViewCartLabel}
              className={buttonVariants({ variant: "outline", className: "h-10" })}
            >
              {cartDrawerTexts.addedViewCart}
            </button>
            <Link
              href={routes.checkout}
              onClick={dismissAdded}
              className={buttonVariants({ className: "h-10" })}
            >
              {cartDrawerTexts.addedCheckout}
            </Link>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
