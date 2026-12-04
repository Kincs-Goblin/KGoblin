import { SlidersHorizontalIcon } from "lucide-react";
import Link from "next/link";

import { ProductCard, type Product } from "@/entities/product";
import { AddToCartButton } from "@/features/add-to-cart";
import { routes } from "@/shared/config";
import { buttonVariants } from "@/shared/ui/button";
import { Reveal, stagger } from "@/shared/ui/motion";

import { productGridTexts } from "../config/texts";

type ProductGridProps = {
  products: Product[];
  /** Egyedi rács-osztályok; alapból 2 oszlop mobilon, 4 desktopon. */
  className?: string;
};

export function ProductGrid({ products, className }: ProductGridProps) {
  if (products.length === 0) {
    return <p className="py-10 text-center text-muted-foreground">{productGridTexts.empty}</p>;
  }

  return (
    <ul className={className ?? "grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4"}>
      {products.map((product, index) => (
        <li key={product.id}>
          <Reveal delay={Math.min(index, 8) * stagger} className="h-full">
            <ProductCard
              product={product}
              action={
                product.type === "variable" || product.variations.length > 0 ? (
                  <Link
                    href={routes.product(product.slug)}
                    aria-label={productGridTexts.chooseVariantFor(product.name)}
                    title={productGridTexts.chooseVariant}
                    className={buttonVariants({
                      size: "icon-lg",
                      className:
                        "size-10 shadow-[0_6px_16px_-6px_var(--primary)] [&_svg:not([class*='size-'])]:size-5",
                    })}
                  >
                    <SlidersHorizontalIcon aria-hidden="true" />
                  </Link>
                ) : (
                  <AddToCartButton
                    appearance="icon"
                    product={{
                      id: product.id,
                      slug: product.slug,
                      name: product.name,
                    }}
                    disabled={!product.inStock || !product.purchasable}
                  />
                )
              }
            />
          </Reveal>
        </li>
      ))}
    </ul>
  );
}
