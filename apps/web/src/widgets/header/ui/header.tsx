import Link from "next/link";

import { SearchAutocomplete } from "@/features/search";
import { routes } from "@/shared/config";
import { BrandMark } from "@/shared/ui/brand-mark";

import { headerTexts } from "../config/texts";

export type HeaderNavItem = { href: string; label: string };

type HeaderProps = {
  brandName: string;
  tagline: string;
  locale: string;
  nav: HeaderNavItem[];
  /** A kosár-gomb helye; az app-réteg tölti ki (a widgetek nem importálják egymást). */
  cart: React.ReactNode;
};

/**
 * A fejléc maga a felső tekercs (`kg-roll`): a papírhenger két vége a faoszlopok mögé fut. Alatta a
 * kategória-sor tintával a pergamenen. Ragadós, hogy a kereső és a kosár mindig kéznél legyen.
 */
export function Header({ brandName, tagline, locale, nav, cart }: HeaderProps) {
  const items = [{ href: routes.products, label: headerTexts.allProducts }, ...nav];

  return (
    <header className="sticky top-0 z-40">
      {/* A tekercs árnyékszűrője saját rétegrendet nyit: a `z-10` kell, hogy a kereső lenyíló listája a
          kategória-sor fölött maradjon. */}
      <div className="kg-roll relative z-10 drop-shadow-[0_12px_14px_rgb(0_0_0/0.45)]">
        <div className="kg-roll-inner">
          <div className="mx-auto flex h-20 max-w-7xl items-center gap-4 px-6 sm:h-24 sm:px-10">
            <Link
              href={routes.home}
              aria-label={`${brandName} - ${headerTexts.homeLabel}`}
              className="flex shrink-0 items-center gap-3 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              <BrandMark className="size-9 sm:size-11" />
              <span className="flex flex-col leading-none">
                <span className="font-display text-lg font-black tracking-wide text-heading [text-shadow:0_1px_0_rgb(255_236_190/0.65)] sm:text-2xl">
                  {brandName}
                </span>
                <span className="mt-1 hidden text-sm text-muted-foreground italic sm:block">
                  {tagline}
                </span>
              </span>
            </Link>

            <SearchAutocomplete
              locale={locale}
              className="ml-auto hidden w-full max-w-sm lg:block"
            />

            <div className="ml-auto lg:ml-0">{cart}</div>
          </div>
        </div>
      </div>

      <div className="relative z-10 border-b border-bronze/40 bg-background/90 px-4 py-2 backdrop-blur-sm lg:hidden">
        <SearchAutocomplete locale={locale} className="w-full" />
      </div>

      <nav
        aria-label={headerTexts.navLabel}
        className="border-b border-bronze/50 bg-background/85 backdrop-blur-sm"
      >
        <ul className="mx-auto flex max-w-7xl [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1.5 sm:px-6">
          {items.map((item) => (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                className="block rounded-md px-3 py-1.5 font-heading text-sm font-bold tracking-wide text-foreground/90 transition-colors hover:bg-accent hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
