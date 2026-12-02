import type { ReactElement } from "react";
import { render } from "react-email";

export interface RenderedEmail {
  html: string;
  /** Plain-text változat ugyanabból a sablonból (a `multipart/alternative` levél második része). */
  text: string;
}

/**
 * Egy sablon HTML- és plain-text változata. Nem logol: a sablon adatai személyes adatot tartalmazhatnak.
 */
export async function renderEmail(element: ReactElement): Promise<RenderedEmail> {
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  return { html, text };
}
