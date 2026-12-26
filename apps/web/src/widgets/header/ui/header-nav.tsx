"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { HeaderNavItem } from "./header";

/** A kategória-sor linkjei; az aktuális oldal (vagy annak aloldala) rubin pecsétként jelenik meg. */
export function HeaderNav({ items }: { items: HeaderNavItem[] }) {
  const pathname = usePathname() ?? "";

  return (
    <ul className="mx-auto flex max-w-7xl [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-2 sm:px-6">
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <li key={item.href} className="shrink-0">
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="kg-menu-link"
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
