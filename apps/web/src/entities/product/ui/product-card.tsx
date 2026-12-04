import Link from "next/link";

import { routes } from "@/shared/config";

import type { Product } from "../model/types";
import { CardMotion } from "./card-motion";
import { ProductArt } from "./product-art";
import { ProductPrice } from "./product-price";
import { RarityBadge } from "./rarity-badge";
import { StockLabel } from "./stock-label";

type ProductCardProps = {
  product: Product;
  /** A kártya jobb alsó sarkában lévő művelet (pl. kosár-ikon); a hívó réteg adja, az entitás nem ismeri. */
  action?: React.ReactNode;
};

/** Kép, név, rövid leírás, készlet; alul az ár balra, a művelet jobbra. */
export function ProductCard({ product, action }: ProductCardProps) {
  const summary = product.summary[0];

  return (
    <CardMotion rarity={product.rarity}>
      <Link
        href={routes.product(product.slug)}
        className="flex flex-1 flex-col gap-2 rounded-lg focus-visible:outline-none"
      >
        <div className="relative mb-1">
          <ProductArt image={product.image} rarity={product.rarity} />
          <RarityBadge rarity={product.rarity} className="absolute top-2 left-2" />
        </div>
        <h3 className="line-clamp-2 font-sans text-sm leading-snug font-semibold tracking-normal text-foreground normal-case group-hover:text-primary-soft sm:text-base">
          {product.name}
        </h3>
        {summary ? (
          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
            {summary}
          </p>
        ) : null}
      </Link>
      <div className="mt-3 flex flex-col gap-2">
        <StockLabel
          stockStatus={product.stockStatus}
          inStock={product.inStock}
          onBackorder={product.onBackorder}
          lowStockRemaining={product.lowStockRemaining}
        />
        <div className="flex items-end justify-between gap-2 border-t border-border/60 pt-3">
          <ProductPrice price={product.price} locale={product.locale} className="min-w-0" />
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      </div>
    </CardMotion>
  );
}
