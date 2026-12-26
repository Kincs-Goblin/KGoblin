import { expect, test } from "@playwright/test";

test("vendég checkout teljes folyamat: validáció, hibás adószám, elutasított fizetés, SimplePay nyilatkozat és sikeres visszaigazolás", async ({
  page,
}) => {
  await page.goto("/termekek");
  await page.getByRole("button", { name: /Mimik-kincstár matricacsomag.* kosárba tétele/ }).click();

  const cartButton = page.getByRole("banner").getByRole("button", { name: /^Kosár/ });
  await expect(cartButton).toHaveAccessibleName("Kosár, 1 termék");
  await cartButton.click();

  const drawer = page.getByRole("dialog", { name: "Zsákmányod" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: "Tovább a pénztárhoz" }).click();

  await expect(page).toHaveURL(/\/penztar$/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1, name: "Pénztár" })).toBeVisible();

  const robots = await page.locator('meta[name="robots"]').getAttribute("content");
  expect(robots).toContain("noindex");

  // 1. Üres beküldés -> mezőszintű validációs hibák
  await main.getByRole("button", { name: "Rendelés leadása és fizetés" }).click();
  await expect(main.getByText("Kérjük, javítsd a megjelölt mezőket.")).toBeVisible();

  // Számlázási adatok kitöltése
  await main.locator("#billing-lastName").fill("Teszt");
  await main.locator("#billing-firstName").fill("Elek");
  await main.locator("#billing-email").fill("elek@example.com");
  await main.locator("#billing-phone").fill("+36301234567");
  await main.locator("#billing-postcode").fill("1053");
  await main.locator("#billing-city").fill("Budapest");
  await main.locator("#billing-address1").fill("Kossuth utca 1.");

  // 2. Hibás adószám -> mezőszintű hiba
  await main.getByLabel("Céges számlát kérek").check();
  await main.locator("#company-name").fill("KincsGoblin Teszt Kft.");
  await main.locator("#tax-number").fill("12345-HIBAS");

  // 3. Hiányzó ÁSZF -> mezőszintű hiba
  await main.getByRole("button", { name: "Rendelés leadása és fizetés" }).click();
  await expect(main.getByText(/Érvénytelen magyar adószám/)).toBeVisible();
  await expect(
    main.getByText("Az ÁSZF és az adatkezelési tájékoztató elfogadása kötelező."),
  ).toBeVisible();

  // Javítás + SimplePay választása -> kötelező logó és adattovábbítási nyilatkozat megjelenik
  await main.locator("#tax-number").fill("12345678-2-42");
  await main.getByRole("radio", { name: /OTP SimplePay/ }).check();
  await expect(main.getByText("SimplePay adattovábbítási nyilatkozat")).toBeVisible();
  await expect(
    main.getByRole("img", { name: "OTP SimplePay online bankkártyás fizetés" }),
  ).toBeVisible();

  await main.getByLabel(/Elolvastam és elfogadom az Általános Szerződési Feltételeket/).check();
  await main
    .getByLabel(/Tudomásul veszem, hogy a rendelés leadása fizetési kötelezettséggel jár/)
    .check();

  // 4. Elutasított fizetés szimulálása
  await main.locator("#customer-note").fill("fixture:decline");
  await main.getByRole("button", { name: "Rendelés leadása és fizetés" }).click();
  await expect(main.getByText(/A fizetés nem sikerült/)).toBeVisible();

  // 5. Sikeres beküldés -> rendelés-visszaigazoló oldal, kosár kiürül
  await main.locator("#customer-note").fill("");
  await main.getByRole("button", { name: "Rendelés leadása és fizetés" }).click();

  await expect(page).toHaveURL(/\/rendeles-visszaigazolas\/\d+\?key=/);
  await expect(main.getByText("Fizetve / Feldolgozás alatt")).toBeVisible();
  await expect(main.getByText(/Mimik-kincstár matricacsomag/)).toBeVisible();
  await expect(cartButton).toHaveAccessibleName("Kosár, üres");
});

test("függőben lévő rendelés státuszfrissítése, újrapróbálása, visszatérési hiba és email-fallback", async ({
  page,
  context,
}) => {
  await page.goto("/termekek");
  await page.getByRole("button", { name: /Mimik-kincstár matricacsomag.* kosárba tétele/ }).click();
  await expect(
    page.getByRole("banner").getByRole("button", { name: /^Kosár/ }),
  ).toHaveAccessibleName("Kosár, 1 termék");
  await page.goto("/penztar?payment_error=cancelled&transactionId=sp_tx_998877");

  const main = page.getByRole("main");
  await expect(main.getByText("A fizetés nem fejeződött be")).toBeVisible();
  await expect(main.getByText(/sp_tx_998877/)).toBeVisible();

  await main.locator("#billing-lastName").fill("Teszt");
  await main.locator("#billing-firstName").fill("Elek");
  await main.locator("#billing-email").fill("elek@example.com");
  await main.locator("#billing-phone").fill("+36301234567");
  await main.locator("#billing-postcode").fill("1053");
  await main.locator("#billing-city").fill("Budapest");
  await main.locator("#billing-address1").fill("Kossuth utca 1.");
  await main.locator("#customer-note").fill("fixture:pending");

  await main.getByRole("radio", { name: /Barion/ }).check();
  await main.getByLabel(/Elolvastam és elfogadom az Általános Szerződési Feltételeket/).check();
  await main
    .getByLabel(/Tudomásul veszem, hogy a rendelés leadása fizetési kötelezettséggel jár/)
    .check();

  await main.getByRole("button", { name: "Rendelés leadása és fizetés" }).click();
  await expect(page).toHaveURL(/\/rendeles-visszaigazolas\/\d+\?key=/);
  await expect(main.getByText("Fizetésre vár")).toBeVisible();

  // Státusz frissítése gomb működik; sima pending rendelésnél returnedError nélkül nincs retry gomb
  await main.getByRole("button", { name: "Státusz frissítése" }).click();
  await expect(main.getByText("Fizetésre vár")).toBeVisible();
  await expect(main.getByRole("button", { name: "Fizetés újrapróbálása" })).toHaveCount(0);

  // Visszatérési hibával (returnedError) a pending rendelés újrapróbálható -> Fizetve / Feldolgozás alatt
  await page.goto(`${page.url()}&payment_error=cancelled`);
  await main.getByRole("button", { name: "Fizetés újrapróbálása" }).click();
  await expect(main.getByText("Fizetve / Feldolgozás alatt")).toBeVisible();

  // Vendég cookie törlése után email-megerősítő fallback jelenik meg (nincs email az URL-ben)
  expect(page.url()).not.toContain("elek@example.com");
  await context.clearCookies();
  await page.reload();
  await expect(main.getByText("Add meg a rendeléshez tartozó email-címet")).toBeVisible();

  await main.locator("#confirm-billing-email").fill("elek@example.com");
  await main.getByRole("button", { name: "Rendelés megtekintése" }).click();
  await expect(main.getByText("Fizetve / Feldolgozás alatt")).toBeVisible();
});
