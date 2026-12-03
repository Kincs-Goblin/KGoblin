const allowedProtocols = new Set(["https:", "mailto:", "tel:"]);

/**
 * Emailben csak abszolút `https:`, `mailto:` és `tel:` link mehet ki (a sablonadat külső forrásból, pl.
 * követőlinkként is jöhet). Más sémánál (`javascript:`, `http:`, relatív útvonal) a render hibát dob,
 * nem küld ki csendben hibás vagy veszélyes linket (fail-closed).
 */
export function assertSafeHref(href: string): string {
  let protocol: string;
  try {
    protocol = new URL(href).protocol;
  } catch {
    throw new Error("Az email-link nem abszolút URL.");
  }
  if (!allowedProtocols.has(protocol)) {
    throw new Error(`Nem engedélyezett séma az email-linkben: ${protocol}`);
  }
  return href;
}
