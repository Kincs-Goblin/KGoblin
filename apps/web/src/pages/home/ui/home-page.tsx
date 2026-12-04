import type { Brand } from "@kg/brand-config";
import { isWooError, type WooErrorCode } from "@kg/woo-client";
import type { Metadata } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import Image from "next/image";
import Link from "next/link";
import { cache, Suspense } from "react";

import { CategoryCard, type Category } from "@/entities/category";
import { getCategories } from "@/entities/category/index.server";
import { RarityBadge, rarities, type Product } from "@/entities/product";
import { getProducts } from "@/entities/product/index.server";
import { routes } from "@/shared/config";
import { getBrandOrNotFound } from "@/shared/config/index.server";
import {
  JsonLd,
  buildOrganizationJsonLd,
  buildPageMetadata,
  buildWebSiteJsonLd,
} from "@/shared/lib/seo";
import { buttonVariants } from "@/shared/ui/button";
import { ErrorState } from "@/shared/ui/error-state";
import { ArcaneSigil } from "@/shared/ui/ornament";
import { ProductGrid } from "@/widgets/product-grid";

import { homeTexts } from "../config/texts";
import { HomeSectionsSkeleton } from "./home-skeleton";

type HomePageProps = {
  params: Promise<{ brand: string }>;
};

type HomeData =
  { ok: true; featured: Product[]; categories: Category[] } | { ok: false; code: WooErrorCode };

/** Kérésenként egyszer (metadata + oldal); a Woo-fetchek `AbortSignal` miatt nem memoizáltak. */
const loadHome = cache(async (brand: Brand): Promise<HomeData> => {
  try {
    const [featuredProducts, categories] = await Promise.all([
      getProducts(brand, { featured: true, perPage: 8, orderby: "menu_order", order: "asc" }),
      getCategories(brand),
    ]);
    const featured =
      featuredProducts.length > 0
        ? featuredProducts
        : await getProducts(brand, { perPage: 8, orderby: "menu_order", order: "asc" });
    return { ok: true, featured, categories };
  } catch (error) {
    // Csak buildkor rendereljük a hibaállapotot (a `revalidate` úgyis lecseréli). Futáskor a hiba
    // továbbmegy: az ISR-újragenerálás elbukik, és a legutóbbi jó oldal marad a cache-ben.
    if (isWooError(error) && process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) {
      return { ok: false, code: error.code };
    }
    throw error;
  }
});

/** A buildkor renderelt hibaállapot (ISR, legfeljebb a `revalidate` idejéig) ne kerüljön indexbe. */
export async function generateHomeMetadata({ params }: HomePageProps): Promise<Metadata> {
  const brand = getBrandOrNotFound((await params).brand);
  const data = await loadHome(brand);
  if (!data.ok) {
    return { robots: { index: false } };
  }
  return buildPageMetadata({
    brand,
    canonicalPath: routes.home,
  });
}

async function HomeCatalogSections({ brand }: { brand: Brand }) {
  const data = await loadHome(brand);

  if (!data.ok) {
    return (
      <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
        <ErrorState code={data.code} title={homeTexts.errorTitle} />
      </section>
    );
  }

  return (
    <>
      <section aria-labelledby="kiemelt" className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="kiemelt" className="text-engraved text-2xl font-bold sm:text-3xl">
            {homeTexts.featuredHeading}
          </h2>
          <Link
            href={routes.products}
            className="text-sm text-gold underline-offset-4 hover:underline"
          >
            {homeTexts.featuredMore}
          </Link>
        </div>
        <div className="mt-6">
          <ProductGrid products={data.featured} />
        </div>
      </section>

      {data.categories.length > 0 ? (
        <div aria-hidden="true" className="kg-divider mx-auto mt-14 max-w-xl" />
      ) : null}

      {data.categories.length > 0 ? (
        <section aria-labelledby="kategoriak" className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
          <h2 id="kategoriak" className="text-engraved text-2xl font-bold sm:text-3xl">
            {homeTexts.categoriesHeading}
          </h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.categories.map((category) => (
              <li key={category.id}>
                <CategoryCard category={category} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export async function HomePage({ params }: HomePageProps) {
  const brand = getBrandOrNotFound((await params).brand);
  const heroImage = brand.theme.assets?.hero;
  const heroWords = brand.texts.heroTitle.split(/\s+/);

  return (
    <>
      <JsonLd data={buildOrganizationJsonLd(brand)} />
      <JsonLd data={buildWebSiteJsonLd(brand)} />
      <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-10">
        <div className="kg-hero">
          {heroImage ? (
            <Image
              src={heroImage}
              alt=""
              fill
              priority
              sizes="(min-width: 1280px) 1280px, 100vw"
              className="kg-hero-img"
            />
          ) : null}
          <ArcaneSigil id="hero-sigil" className="kg-hero-sigil" />
          <div className="grid max-w-3xl justify-items-start gap-4 p-6 sm:p-12">
            <p
              className="kg-rise flex items-center gap-3 font-heading text-xs font-bold tracking-[0.24em] text-[oklch(0.86_0.1_85)] uppercase before:h-px before:w-9 before:bg-current"
              style={{ "--delay": "0.35s" } as React.CSSProperties}
            >
              {brand.texts.tagline}
            </p>
            <h1 className="kg-hero-title text-4xl text-balance sm:text-6xl">
              {heroWords.map((word, i) => (
                <span key={`${word}-${i}`}>
                  <span className="kg-word" style={{ "--i": i } as React.CSSProperties}>
                    {word}
                  </span>{" "}
                </span>
              ))}
            </h1>
            <p className="kg-rise max-w-xl text-base text-pretty text-[oklch(0.92_0.03_85)] sm:text-lg">
              {brand.texts.heroSubtitle}
            </p>
            <div
              className="kg-rise mt-2 flex flex-wrap gap-3"
              style={{ "--delay": "1.05s" } as React.CSSProperties}
            >
              <Link
                href={routes.products}
                className={buttonVariants({ size: "lg", className: "h-11 px-6 text-sm" })}
              >
                {brand.texts.heroCta} <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <Suspense fallback={<HomeSectionsSkeleton />}>
        <HomeCatalogSections brand={brand} />
      </Suspense>

      <div aria-hidden="true" className="kg-divider mx-auto mt-14 max-w-xl" />

      <section aria-labelledby="ritkasag" className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        <h2 id="ritkasag" className="text-engraved text-2xl font-bold sm:text-3xl">
          {homeTexts.rarityHeading}
        </h2>
        <p className="mt-2 max-w-2xl text-muted-foreground">{homeTexts.rarityIntro}</p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {rarities.map((rarity) => (
            <li key={rarity} className="frame-gold rounded-xl p-5">
              <RarityBadge rarity={rarity} />
              <p className="mt-3 text-sm text-foreground/85">
                {homeTexts.rarityDescriptions[rarity]}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
