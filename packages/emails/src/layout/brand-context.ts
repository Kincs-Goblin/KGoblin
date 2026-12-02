import { createContext, useContext } from "react";

import type { EmailBrand } from "../brand/email-brand";

export const EmailBrandContext = createContext<EmailBrand | null>(null);

/** A layout alatti elemek ebből veszik a palettát és a fontot; layout nélkül hibát dob. */
export function useEmailBrand(): EmailBrand {
  const brand = useContext(EmailBrandContext);
  if (!brand) throw new Error("Az email-elem csak EmailLayout-on belül használható.");
  return brand;
}
