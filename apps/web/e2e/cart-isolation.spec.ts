import { expect, test, type Page } from "@playwright/test";

import { fixtureIsolationURL } from "../playwright.config";

async function addItem(page: Page, origin: string, product: RegExp) {
  await page.goto(`${origin}/termekek`);
  await page.getByRole("button", { name: product }).click();
  await expect(
    page.getByRole("banner").getByRole("button", { name: /^Kosár/ }),
  ).toHaveAccessibleName("Kosár, 1 termék");
}

async function expectOwnCart(page: Page, origin: string, product: string) {
  const response = await page.goto(`${origin}/api/cart`);
  expect(response?.status()).toBe(200);
  expect(await response?.json()).toMatchObject({
    ok: true,
    cart: {
      itemsCount: 1,
      items: [{ name: expect.stringContaining(product), quantity: 1 }],
    },
  });
}

test("két külön fixture-folyamaton mindkét látogató csak a saját kosarát kapja", async ({
  baseURL,
  browser,
  page,
}) => {
  test.skip(!fixtureIsolationURL, "A Worker-izolációt két fixture-szerver szimulálja.");
  if (!baseURL || !fixtureIsolationURL) throw new Error("Hiányzik az egyik fixture-szerver címe.");

  const secondShopper = await browser.newContext();
  try {
    const secondPage = await secondShopper.newPage();
    await addItem(page, baseURL, /Mimik-kincstár matricacsomag.* kosárba tétele/);
    await addItem(secondPage, fixtureIsolationURL, /Respawn-pont matricacsomag.* kosárba tétele/);

    // A böngésző ugyanazt a hosthoz tartozó cookie-t küldi a másik porton futó folyamatnak.
    await expectOwnCart(page, fixtureIsolationURL, "Mimik-kincstár matricacsomag");
    await expectOwnCart(secondPage, baseURL, "Respawn-pont matricacsomag");
  } finally {
    await secondShopper.close();
  }
});
