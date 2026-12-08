import { themeToCssVars, type Brand } from "@kg/brand-config";

import { fontVariableByKey } from "./fonts";

/**
 * A brand tokenjei CSS-változóként a `:root`-ra. Egy kérés egy brandet szolgál ki, így a portálok
 * (drawer, dialog) is megkapják a témát. Az értékeket a brand-config sémája validálja. A
 * `data-color-scheme` a Tailwind `dark:` variánsát kapcsolja (globals.css), így az a brand sémáját
 * követi, nem az operációs rendszerét.
 */
export function BrandThemeStyle({ brand }: { brand: Brand }) {
  const { fonts } = brand.theme;
  const vars: Record<string, string> = {
    ...themeToCssVars(brand.theme),
    "--font-heading": `var(${fontVariableByKey[fonts.heading]}), ui-serif, serif`,
    "--font-body": `var(${fontVariableByKey[fonts.body]}), ui-sans-serif, sans-serif`,
    "--font-display": `var(${fontVariableByKey[fonts.display ?? fonts.heading]}), ui-serif, serif`,
    "color-scheme": brand.theme.colorScheme,
  };
  const css = `:root{${Object.entries(vars)
    .map(([name, value]) => `${name}:${value};`)
    .join("")}}`;

  return (
    <style
      id={`brand-theme-${brand.id}`}
      data-color-scheme={brand.theme.colorScheme}
      dangerouslySetInnerHTML={{ __html: css }}
    />
  );
}
