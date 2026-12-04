import type { Brand } from "@kg/brand-config";
import { isWooError, type WooErrorCode } from "@kg/woo-client";
import { ArrowRightIcon } from "lucide-react";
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
import { Reveal } from "@/shared/ui/motion";
import { ProductGrid } from "@/widgets/product-grid";

import { homeTexts } from "../config/texts";
import { splitAccent } from "../lib/split-accent";
import { heroImages } from "./hero-images";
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
        <h2
          id="kiemelt"
          className="text-engraved border-b border-border/60 pb-3 text-2xl font-semibold sm:text-3xl"
        >
          {homeTexts.featuredHeading}
        </h2>
        <div className="mt-6">
          <ProductGrid products={data.featured} />
        </div>
        <div className="mt-8 flex justify-center">
          <Link
            href={routes.products}
            className={buttonVariants({ variant: "outline", size: "lg", className: "h-11 px-6" })}
          >
            {homeTexts.featuredMore}
            <ArrowRightIcon aria-hidden="true" />
          </Link>
        </div>
      </section>

      {data.categories.length > 0 ? (
        <section aria-labelledby="kategoriak" className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
          <h2
            id="kategoriak"
            className="text-engraved border-b border-border/60 pb-3 text-2xl font-semibold sm:text-3xl"
          >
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
  const heroImage = heroImages[brand.id];
  const heroTitle = splitAccent(brand.texts.heroTitle, brand.texts.heroTitleAccent);

  return (
    <>
      <JsonLd data={buildOrganizationJsonLd(brand)} />
      <JsonLd data={buildWebSiteJsonLd(brand)} />
      {/*
        A hero háttere a lap tetejétől indul: becsúszik az áttetsző fejléc mögé, lent a kiemelt
        termékek mögé nyúlik, és ködösen beleolvad az oldal hátterébe.
      */}
      <div
        aria-hidden="true"
        className="hero-backdrop surface-hero pointer-events-none absolute inset-x-0 top-0 -z-10 h-[52rem] overflow-hidden sm:h-[64rem]"
      >
        {heroImage ? (
          <Image
            src={heroImage}
            alt=""
            fill
            priority
            placeholder="blur"
            sizes="100vw"
            className="object-cover object-[25%_50%] sm:object-center"
          />
        ) : null}
        <div className="hero-scrim absolute inset-0" />
      </div>
      <section className="relative">
        <Reveal
          fade={false}
          className="mx-auto flex min-h-[26rem] max-w-7xl flex-col items-center justify-center px-4 py-20 text-center sm:min-h-[34rem] sm:px-6 sm:py-28"
        >
          <p className="flex items-center justify-center gap-3 text-xs tracking-[0.25em] text-foreground/75 uppercase">
            <span aria-hidden="true" className="h-px w-10 bg-gold/60" />
            {brand.texts.tagline}
            <span aria-hidden="true" className="h-px w-10 bg-gold/60" />
          </p>
          <h1 className="text-engraved mt-4 text-4xl font-semibold text-balance sm:text-6xl">
            {heroTitle ? (
              <>
                {heroTitle.before}
                <span className="text-primary-soft">{heroTitle.accent}</span>
                {heroTitle.after}
              </>
            ) : (
              brand.texts.heroTitle
            )}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-pretty text-foreground/90 sm:text-lg">
            {brand.texts.heroSubtitle}
          </p>
          <Link
            href={routes.products}
            className={buttonVariants({
              size: "lg",
              className: "mt-8 h-11 px-6 text-base",
            })}
          >
            {brand.texts.heroCta}
            <ArrowRightIcon aria-hidden="true" />
          </Link>
        </Reveal>
      </section>

      <Suspense fallback={<HomeSectionsSkeleton />}>
        <HomeCatalogSections brand={brand} />
      </Suspense>

      <section aria-labelledby="ritkasag" className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
        <h2
          id="ritkasag"
          className="text-engraved border-b border-border/60 pb-3 text-2xl font-semibold sm:text-3xl"
        >
          {homeTexts.rarityHeading}
        </h2>
        <p className="mt-3 max-w-2xl text-muted-foreground">{homeTexts.rarityIntro}</p>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {rarities.map((rarity) => (
            <li key={rarity} data-rarity={rarity} className="frame-rarity rounded-xl p-5">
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
