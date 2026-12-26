"use client";

import { CartProvider } from "@/entities/cart";
import { MotionProvider } from "@/shared/ui/motion";
import { Toaster } from "@/shared/ui/sonner";

export function AppProviders({
  brandId,
  children,
}: {
  brandId: string;
  children: React.ReactNode;
}) {
  return (
    <MotionProvider>
      <CartProvider brandId={brandId}>
        {children}
        {/* Asztalon jobbra lent, mobilon (600 px alatt) alul, kis margóval: ne takarja a tartalmat. */}
        <Toaster position="bottom-right" mobileOffset={{ bottom: 12, left: 12, right: 12 }} />
      </CartProvider>
    </MotionProvider>
  );
}
