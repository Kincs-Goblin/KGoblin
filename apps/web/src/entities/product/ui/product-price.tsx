import { formatMoney } from "@/shared/lib/format";
import { cn } from "@/shared/lib/utils";

import { productTexts } from "../config/texts";
import type { ProductPrice as ProductPriceModel } from "../model/types";

type ProductPriceProps = {
  price: ProductPriceModel;
  locale?: string;
  size?: "sm" | "lg";
  className?: string;
};

/** Csak a Woo által adott árakat jeleníti meg; kedvezményt vagy különbözetet nem számol. */
export function ProductPrice({ price, locale, size = "sm", className }: ProductPriceProps) {
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span
          className={cn(
            "font-heading font-bold text-foreground tabular-nums",
            size === "lg" ? "text-3xl" : "text-[clamp(1.125rem,1.4vw,1.4rem)] leading-tight",
          )}
        >
          {formatMoney(price.current, locale)}
        </span>
        {price.onSale ? (
          <span className="text-sm text-muted-foreground line-through">
            <span className="sr-only">{productTexts.regularPrice}: </span>
            {formatMoney(price.regular, locale)}
          </span>
        ) : null}
      </div>
      {price.lowest30Days ? (
        <p className="text-xs text-muted-foreground">
          {productTexts.lowest30Days} {formatMoney(price.lowest30Days, locale)}
        </p>
      ) : null}
    </div>
  );
}
