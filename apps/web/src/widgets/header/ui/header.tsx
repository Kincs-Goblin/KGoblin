import Image from "next/image";
import Link from "next/link";

import { SearchAutocomplete } from "@/features/search";
import { routes } from "@/shared/config";
import { BrandMark } from "@/shared/ui/brand-mark";

import { headerTexts } from "../config/texts";
import { HeaderNav } from "./header-nav";
import { HeaderShell } from "./header-shell";

export type HeaderNavItem = { href: string; label: string };

type HeaderProps = {
  brandName: string;
  /** A márkanév melletti kis jel (brand-grafika); hiányában a tokenekből rajzolt címer. */
  markSrc?: string;
  locale: string;
  nav: HeaderNavItem[];
  /** A kosár-gomb helye; az app-réteg tölti ki (a widgetek nem importálják egymást). */
  cart: React.ReactNode;
};

/**
 * A fejléc maga a felső tekercs (`kg-roll`): a papírhenger két vége a faoszlopok mögé fut. Alatta a
 * kategória-sor tintával a pergamenen. Ragadós, görgetésre összehúzódik és elbújik (`HeaderShell`), hogy
 * a kereső és a kosár felfelé görgetve mindig kéznél legyen.
 */
export function Header({ brandName, markSrc, locale, nav, cart }: HeaderProps) {
  const items = [{ href: routes.products, label: headerTexts.allProducts }, ...nav];

  return (
    <HeaderShell>
      {/* A tekercs árnyékszűrője saját rétegrendet nyit: a `z-10` kell, hogy a kereső lenyíló listája a
          kategória-sor fölött maradjon. */}
      <div className="kg-roll kg-roll-bar relative z-10 drop-shadow-[0_12px_14px_rgb(0_0_0/0.45)]">
        <div className="kg-roll-inner h-full">
          <div className="mx-auto flex h-full max-w-7xl items-center gap-4 px-4 sm:px-6">
            <Link
              href={routes.home}
              aria-label={`${brandName} - ${headerTexts.homeLabel}`}
              className="kg-brand flex shrink-0 items-center gap-2.5 rounded-sm focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
            >
              {markSrc ? (
                <Image
                  src={markSrc}
                  alt=""
                  width={22}
                  height={37}
                  unoptimized
                  className="kg-brand-mark"
                />
              ) : (
                <BrandMark className="size-9 sm:size-11" />
              )}
              {brandName}
            </Link>

            <SearchAutocomplete
              locale={locale}
              className="ml-auto hidden w-full max-w-sm lg:block"
            />

            <div className="ml-auto lg:ml-0">{cart}</div>
          </div>
        </div>
        <span aria-hidden="true" className="kg-progress">
          <i data-header-progress="" />
        </span>
      </div>

      <div className="kg-menu relative z-10 px-4 py-2 lg:hidden">
        <SearchAutocomplete locale={locale} className="w-full" />
      </div>

      <nav aria-label={headerTexts.navLabel} className="kg-menu">
        <HeaderNav items={items} />
      </nav>
    </HeaderShell>
  );
}
