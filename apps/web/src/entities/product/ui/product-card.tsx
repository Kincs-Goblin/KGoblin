import Link from "next/link";

import { routes } from "@/shared/config";

import { productTexts } from "../config/texts";
import type { Product } from "../model/types";
import { CardMotion } from "./card-motion";
import { ProductArt } from "./product-art";
import { ProductPrice } from "./product-price";
import { RarityBadge } from "./rarity-badge";
import { StockLabel } from "./stock-label";

type ProductCardProps = {
  product: Product;
  /** A kártya alján lévő művelet (pl. kosárba tétel); a hívó réteg adja, az entitás nem ismeri. */
  action?: React.ReactNode;
};

/**
 * Mágikus tárgy-lap (docs/brand/redesign-scroll-terv.md 3.5): a kép a lapba olvad, bal felül
 * ritkaság-pecsét, alatta kiskapitális név, dőlt alcím (ritkaság és kategória), ritkaságszínű díszvonal,
 * ár és művelet.
 */
export function ProductCard({ product, action }: ProductCardProps) {
  const category = product.categories[0]?.name;

  return (
    <CardMotion rarity={product.rarity}>
      <Link
        href={routes.product(product.slug)}
        className="flex flex-col gap-1 rounded-sm focus-visible:outline-none"
      >
        <ProductArt
          image={product.image}
          rarity={product.rarity}
          framed={false}
          className="kg-item-art aspect-[1/1.02]"
        />
        <h3 className="line-clamp-2 font-heading text-[clamp(0.95rem,1.15vw,1.2rem)] leading-snug font-bold text-heading">
          {product.name}
        </h3>
        <p className="line-clamp-1 text-[0.95rem] text-muted-foreground italic">
          {productTexts.itemKind(productTexts.rarity[product.rarity], category)}
        </p>
      </Link>
      <RarityBadge rarity={product.rarity} className="absolute top-5 left-5 z-10" />
      <span
        aria-hidden="true"
        className="mt-2.5 mb-3 h-0.5 bg-linear-to-r from-transparent via-(--rarity) to-transparent"
        style={{ "--rarity": `var(--rarity-${product.rarity})` } as React.CSSProperties}
      />
      <ProductPrice price={product.price} locale={product.locale} className="mt-auto" />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <StockLabel
          stockStatus={product.stockStatus}
          inStock={product.inStock}
          onBackorder={product.onBackorder}
          lowStockRemaining={product.lowStockRemaining}
        />
        {action ? <div className="ml-auto max-w-full">{action}</div> : null}
      </div>
    </CardMotion>
  );
}
