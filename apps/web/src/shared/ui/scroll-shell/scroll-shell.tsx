type ScrollShellProps = {
  children: React.ReactNode;
  /** A két oldalsó faragott oszlop; csak akkor, ha a brandnek van oszlop-grafikája. */
  withPillars: boolean;
  /** A pergamenen lebegő díszítő réteg (pl. lebegő tárgyak); a tartalom fölött, a fejléc alatt. */
  decorations?: React.ReactNode;
};

/**
 * A „Tekercs” lapváz: sötét háttér előtt egy pergamenoszlop, két oldalán rögzített faoszlop, alul
 * feltekert tekercsvég. Csak megjelenítés; a grafikák a brand CSS-változóiból jönnek (`--asset-*`).
 */
export function ScrollShell({ children, withPillars, decorations }: ScrollShellProps) {
  return (
    <div className="kg-scroll-page">
      {withPillars ? (
        <>
          <div aria-hidden="true" className="kg-pillar kg-pillar-l" />
          <div aria-hidden="true" className="kg-pillar kg-pillar-r" />
        </>
      ) : null}
      <div className="kg-sheet">
        {decorations}
        {children}
        <div aria-hidden="true" className="kg-roll kg-roll-bottom" />
      </div>
    </div>
  );
}
