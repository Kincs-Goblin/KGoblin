import { ShoppingBagIcon } from "lucide-react";
import Image from "next/image";

import { cn } from "@/shared/lib/utils";

import type { CartItemDto } from "../model/types";

type CartItemThumbProps = {
  image: CartItemDto["image"];
  /** A négyzetes bélyeg mérete pixelben (a `sizes` is ehhez igazodik). */
  size: number;
  className?: string;
};

/**
 * Kosársor termékképe: fehér alapon, vékony kerettel, mint a termékkártyán. Díszítő kép (a név mellette
 * áll), ezért üres az alt; kép nélküli tételnél halvány ikon.
 */
export function CartItemThumb({ image, size, className }: CartItemThumbProps) {
  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-[3px] border border-border/40 bg-white",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {image ? (
        <Image src={image.src} alt="" fill sizes={`${size}px`} className="object-cover" />
      ) : (
        <ShoppingBagIcon
          aria-hidden="true"
          className="absolute inset-0 m-auto size-1/2 text-muted-foreground/40"
        />
      )}
    </div>
  );
}
