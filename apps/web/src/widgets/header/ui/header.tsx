import Link from "next/link";

import { SearchAutocomplete } from "@/features/search";
import { routes } from "@/shared/config";
import { BrandMark } from "@/shared/ui/brand-mark";

import { headerTexts } from "../config/texts";
import { HeaderCollapsible } from "./header-collapsible";

export type HeaderNavItem = { href: string; label: string };

type HeaderProps = {
  brandName: string;
  tagline: string;
  locale: string;
  nav: HeaderNavItem[];
  /** A kosár-gomb helye; az app-réteg tölti ki (a widgetek nem importálják egymást). */
  cart: React.ReactNode;
};

export function Header({ brandName, tagline, locale, nav, cart }: HeaderProps) {
  const items = [{ href: routes.products, label: headerTexts.allProducts }, ...nav];

  return (
    // A fejléc doboza átlátszó és nem kattintható; a sávok maguk kapják a hátteret, így az elrejtett menü
    // helyén a tartalom látszik és kattintható.
    <header className="pointer-events-none sticky top-0 z-40">
      <div className="header-glass pointer-events-auto relative z-10 border-b border-border/50 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:h-20 sm:px-6">
          <Link
            href={routes.home}
            aria-label={`${brandName} - ${headerTexts.homeLabel}`}
            className="flex shrink-0 items-center gap-3 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
          >
            <BrandMark className="size-9 sm:size-11" />
            <span className="flex flex-col leading-none">
              <span className="text-engraved font-heading text-lg font-semibold tracking-[0.08em] uppercase sm:text-2xl">
                {brandName}
              </span>
              <span className="hidden text-xs text-muted-foreground sm:block">{tagline}</span>
            </span>
          </Link>

          <SearchAutocomplete locale={locale} className="ml-auto hidden w-full max-w-sm lg:block" />

          <div className="ml-auto lg:ml-0">{cart}</div>
        </div>
      </div>

      <HeaderCollapsible>
        <div className="border-b border-border/40 px-4 py-2 lg:hidden">
          <SearchAutocomplete locale={locale} className="w-full" />
        </div>

        <nav aria-label={headerTexts.navLabel}>
          <ul className="mx-auto flex max-w-7xl [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1.5 sm:px-6">
            {items.map((item) => (
              <li key={item.href} className="shrink-0">
                <Link
                  href={item.href}
                  className="block rounded-md px-3 py-1.5 font-heading text-xs tracking-[0.18em] text-muted-foreground uppercase transition-colors hover:text-gold focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </HeaderCollapsible>
    </header>
  );
}
