import Image from "next/image";
import Link from "next/link";

import { BrandMark } from "@/shared/ui/brand-mark";

import { footerTexts } from "../config/texts";

type FooterProps = {
  brandName: string;
  /** A márkanév melletti kis jel (brand-grafika); hiányában a tokenekből rajzolt címer. */
  markSrc?: string;
  note: string;
};

/** A lap alja a pergamenen, közvetlenül az alsó tekercsvég fölött: tintavonal, márkanév, jogi linkek. */
export function Footer({ brandName, markSrc, note }: FooterProps) {
  const year = new Date().getFullYear();

  return (
    <footer className="kg-footer mt-20">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 pt-10 pb-8 sm:grid-cols-2 sm:px-6">
        <div className="flex items-start gap-3">
          {markSrc ? (
            <Image
              src={markSrc}
              alt=""
              width={20}
              height={33}
              unoptimized
              className="kg-brand-mark mt-0.5"
            />
          ) : (
            <BrandMark className="size-10" />
          )}
          <div>
            <p className="kg-brand text-xl">{brandName}</p>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground italic">{note}</p>
          </div>
        </div>
        <nav aria-label={footerTexts.legalHeading} className="sm:justify-self-end">
          <h2 className="kg-eyebrow">{footerTexts.legalHeading}</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {footerTexts.legalLinks.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className="text-foreground/85 underline-offset-4 hover:text-primary hover:underline"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <p className="kg-footer-rights px-4 pt-4 pb-6 text-center text-xs text-muted-foreground">
        © {year} {brandName}. {footerTexts.rights}
      </p>
    </footer>
  );
}
