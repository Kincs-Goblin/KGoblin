import { expect, test, type Locator } from "@playwright/test";

async function expectCartAmounts(main: Locator, lineAmounts: string[], summaryAmounts: string[]) {
  await expect(main.getByTestId("cart-line-total")).toHaveText(lineAmounts);
  await expect(
    main.getByRole("complementary", { name: "Összesítés" }).getByRole("definition"),
  ).toHaveText(summaryAmounts);
}

/**
 * KG-12 teljes kosár-folyamat a BFF + httpOnly cookie + fixture Store API fölött:
 * kosárba → mennyiség → kupon (érvénytelen + GOBLIN10) → irányítószám és szállítási mód → újratöltés.
 */
test("kosár teljes folyamat: kosárba → mennyiség → kupon → szállítási mód → újratöltés", async ({
  page,
}) => {
  await page.goto("/termekek");
  await page.getByRole("button", { name: /TitanWeave XXL.* kosárba tétele/ }).click();

  const cartButton = page.getByRole("banner").getByRole("button", { name: /^Kosár/ });
  await expect(cartButton).toHaveAccessibleName("Kosár, 1 termék");

  // Drawer megnyitása és navigáció a /kosar oldalra
  await cartButton.click();
  const drawer = page.getByRole("dialog", { name: "Zsákmányod" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: "Kosár megtekintése" }).click();

  await expect(page).toHaveURL(/\/kosar$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Kosarad" })).toBeVisible();

  // A /kosar oldal minden környezetben noindex
  const robots = await page.locator('meta[name="robots"]').getAttribute("content");
  expect(robots).toContain("noindex");

  // Ingyenes szállítás sáv 25 000 Ft alatt ("Még X Ft az ingyenes szállításig")
  await expect(main.getByTestId("free-shipping-banner")).toContainText("az ingyenes szállításig");

  // Mennyiség növelése 1 -> 2
  const initialTotal = await main.getByTestId("cart-total").textContent();
  await main.getByRole("button", { name: /TitanWeave XXL.*eggyel több/ }).click();
  await expect(main.getByRole("group", { name: "Mennyiség" })).toContainText("2");
  await expect(main.getByTestId("cart-total")).not.toHaveText(initialTotal ?? "");

  // A már kiválasztott futár helyét a küszöb felett az ingyenes szállítás veszi át.
  await expect(main.getByTestId("cart-shipping")).toContainText(/1\s?490/);
  await main.getByRole("button", { name: /TitanWeave XXL.*eggyel több/ }).click();
  await expect(main.getByTestId("free-shipping-banner")).toHaveText(
    "Elérted az ingyenes szállítást!",
  );
  await expect(main.getByTestId("cart-shipping")).toHaveText("Ingyenes");
  await expect(main.getByTestId("cart-total")).toHaveText(
    (await main.getByTestId("cart-subtotal").innerText()).trim(),
  );
  await expect(main.getByRole("radio", { name: /Csomagautomata/ })).toBeVisible();
  await expect(main.getByRole("radio", { name: /Házhozszállítás/ })).toHaveCount(0);

  await main.getByRole("button", { name: /TitanWeave XXL.*eggyel kevesebb/ }).click();
  await expect(main.getByTestId("free-shipping-banner")).toContainText("az ingyenes szállításig");
  await expect(main.getByTestId("cart-shipping")).toContainText(/1\s?490/);

  // Érvénytelen kupon -> mezőszintű hiba
  await main.getByLabel("Kuponkód megadása").fill("ROSSZKUPON");
  await main.getByRole("button", { name: "Alkalmazás" }).click();
  await expect(main.getByRole("alert")).toContainText("kuponkód nem érvényes");

  // Érvényes kupon (GOBLIN10) -> kedvezmény megjelenik
  await main.getByLabel("Kuponkód megadása").fill("GOBLIN10");
  await main.getByRole("button", { name: "Alkalmazás" }).click();
  await expect(main.getByTestId("cart-discount")).toBeVisible();

  // Irányítószám kalkuláció és csomagautomata szállítási mód választása
  await main.getByLabel("Irányítószám").fill("1053");
  await main.getByRole("button", { name: "Szállítás kalkulálása" }).click();
  await expect(main.getByRole("button", { name: "Szállítás kalkulálása" })).toBeEnabled();

  await main.getByRole("radio", { name: /Csomagautomata/ }).check();
  await expect(main.getByRole("radio", { name: /Csomagautomata/ })).toBeChecked();
  await expect(main.getByTestId("pickup-point-slot")).toBeVisible();
  await expect(main.getByTestId("cart-shipping")).toContainText("990");

  // Újratöltés után minden megmarad a httpOnly cookie + BFF miatt
  const totalBeforeReload = await main.getByTestId("cart-total").textContent();
  await page.reload();
  await expect(main.getByRole("group", { name: "Mennyiség" })).toContainText("2");
  await expect(main.getByTestId("cart-discount")).toBeVisible();
  await expect(main.getByRole("radio", { name: /Csomagautomata/ })).toBeChecked();
  await expect(main.getByTestId("cart-total")).toHaveText(totalBeforeReload ?? "");

  // Kosár ürítése
  await main.getByRole("button", { name: "Kosár ürítése" }).click();
  await expect(
    main.getByRole("heading", { level: 1, name: "A kosarad jelenleg üres" }),
  ).toBeVisible();
  await expect(cartButton).toHaveAccessibleName("Kosár, üres");
});

test("többtermékes kosár: a tételsorok és az összesítés egyeznek kuponnal és törlés után", async ({
  page,
}) => {
  await page.goto("/termekek");
  await page.getByRole("button", { name: /TitanWeave XXL.* kosárba tétele/ }).click();
  const cartButton = page.getByRole("banner").getByRole("button", { name: /^Kosár/ });
  await expect(cartButton).toHaveAccessibleName("Kosár, 1 termék");
  await page.getByRole("button", { name: /LumiBar Pro.* kosárba tétele/ }).click();
  await expect(cartButton).toHaveAccessibleName("Kosár, 2 termék");

  await page.goto("/kosar");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /TitanWeave XXL.*eggyel több/ }).click();
  await expect(cartButton).toHaveAccessibleName("Kosár, 3 termék");
  await main.getByLabel("Kuponkód megadása").fill("GOBLIN10");
  await main.getByRole("button", { name: "Alkalmazás" }).click();

  const discountedAmounts = ["34 970 Ft", "−3497 Ft", "Ingyenes", "31 473 Ft"];
  await expectCartAmounts(main, ["17 980 Ft", "16 990 Ft"], discountedAmounts);

  await page.reload();
  await expect(cartButton).toHaveAccessibleName("Kosár, 3 termék");
  await expectCartAmounts(main, ["17 980 Ft", "16 990 Ft"], discountedAmounts);

  await main.getByRole("button", { name: /LumiBar Pro.* eltávolítása/ }).click();
  await expect(cartButton).toHaveAccessibleName("Kosár, 2 termék");
  await expectCartAmounts(main, ["17 980 Ft"], ["17 980 Ft", "−1798 Ft", "1490 Ft", "17 672 Ft"]);
});
