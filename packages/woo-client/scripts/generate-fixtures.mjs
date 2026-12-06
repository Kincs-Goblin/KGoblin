// A Store API-fixture-ök előállítása a POD teszt-katalógusból (wordpress/seed/pod-catalog.json), hogy a fixture
// és a helyi Woo seedje ugyanazt a katalógust adja (docs/brand/pod-teszt-katalogus.md). Az alak a valódi Store
// API-válaszét követi; a fixture-kliens ugyanazon a Zod-sémán vezeti át, mint az élő választ.
// Futtatás: pnpm --filter @kg/woo-client fixtures:generate
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { stdout } from "node:process";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const outDir = resolve(here, "../test/fixtures");
const catalog = JSON.parse(readFileSync(resolve(root, "wordpress/seed/pod-catalog.json"), "utf8"));

const WOO = "http://localhost:8080";
const MEDIA = `${WOO}/wp-content/uploads/${catalog.mediaPath}/`;
const SKU_PREFIX = "KG-GMR";
const NOTIFY_LOW_STOCK = 2;

const TAGS = {
  kiemelt: { id: 26, name: "Kiemelt" },
  "ritkasag-gyakori": { id: 27, name: "Gyakori" },
  "ritkasag-ritka": { id: 28, name: "Ritka" },
  "ritkasag-epikus": { id: 29, name: "Epikus" },
  "ritkasag-legendas": { id: 30, name: "Legendás" },
};

// Attribútumok és kifejezések stabil azonosítókkal.
const attributes = Object.entries(catalog.attributes).map(([slug, attr], index) => ({
  id: index + 1,
  slug,
  name: attr.name,
  taxonomy: `pa_${slug}`,
  terms: Object.entries(attr.terms).map(([termSlug, termName], termIndex) => ({
    id: 300 + (index + 1) * 10 + termIndex,
    name: termName,
    slug: termSlug,
  })),
}));
const attr = Object.fromEntries(attributes.map((a) => [a.slug, a]));
const term = (attrSlug, termSlug) => attr[attrSlug].terms.find((t) => t.slug === termSlug);

const categories = catalog.collections.map((c, index) => ({
  id: 101 + index,
  name: c.name,
  slug: c.slug,
  description: c.description,
}));
const category = Object.fromEntries(categories.map((c) => [c.slug, c]));

let imageSeq = 7000;
const images = new Map();
function image(file, alt) {
  if (!images.has(file)) {
    images.set(file, {
      id: ++imageSeq,
      src: `${MEDIA}${file}`,
      thumbnail: `${MEDIA}${file}`,
      alt,
      name: alt,
    });
  }
  return images.get(file);
}

const paragraphs = (lines, vars) =>
  lines.map((line) => `<p>${line.replace(/\{(\w+)\}/g, (_, key) => vars[key])}</p>`).join("\n");

function prices(price, regular) {
  return {
    price: String(price),
    regular_price: String(regular),
    sale_price: String(price),
    currency_code: "HUF",
    currency_minor_unit: 0,
  };
}

function productPrices(variants) {
  const active = variants.map((v) => v.price);
  const min = Math.min(...active);
  const max = Math.max(...active);
  const cheapest = variants.find((v) => v.price === min);
  return {
    ...prices(min, cheapest.regular),
    price_range: min === max ? null : { min_amount: String(min), max_amount: String(max) },
    currency_symbol: "Ft",
    currency_decimal_separator: ",",
    currency_thousand_separator: " ",
    currency_prefix: "",
    currency_suffix: " Ft",
  };
}

function availability(inStock, onBackorder) {
  if (!inStock) return { text: "Out of stock", class: "out-of-stock" };
  if (onBackorder) return { text: "Available on backorder", class: "available-on-backorder" };
  return { text: "", class: "in-stock" };
}

function productBase({
  id,
  name,
  slug,
  sku,
  type,
  short,
  description,
  collection,
  rarity,
  featured,
}) {
  return {
    id,
    name,
    slug,
    parent: 0,
    type,
    variation: "",
    permalink: `${WOO}/product/${slug}/`,
    sku,
    short_description: `<p>${short}</p>`,
    description,
    average_rating: "0",
    review_count: 0,
    categories: [
      {
        id: category[collection].id,
        name: category[collection].name,
        slug: collection,
        link: `${WOO}/product-category/${collection}/`,
      },
    ],
    tags: [
      ...(featured
        ? [
            {
              id: TAGS.kiemelt.id,
              name: TAGS.kiemelt.name,
              slug: "kiemelt",
              link: `${WOO}/product-tag/kiemelt/`,
            },
          ]
        : []),
      {
        id: TAGS[`ritkasag-${rarity}`].id,
        name: TAGS[`ritkasag-${rarity}`].name,
        slug: `ritkasag-${rarity}`,
        link: `${WOO}/product-tag/ritkasag-${rarity}/`,
      },
    ],
  };
}

const productAttribute = (slug, termSlugs, hasVariations) => ({
  id: attr[slug].id,
  name: attr[slug].name,
  taxonomy: attr[slug].taxonomy,
  has_variations: hasVariations,
  terms: termSlugs.map((s) => term(slug, s)),
});

let productSeq = 1000;
let variationSeq = 5000;
const products = [];
const slugRedirects = {};
const key = (pair) => pair.join("|");

for (const design of catalog.designs) {
  for (const typeSlug of ["polo", "pulover", "matrica"]) {
    const type = catalog.types[typeSlug];
    const over = design.overrides[typeSlug] ?? {};
    const id = ++productSeq;
    const slug = `${design.slug}-${typeSlug}`;
    const name = `${design.title} ${type.nameSuffix}`;
    const sku = `${SKU_PREFIX}-${design.code}-${type.code}`;
    const vars = { title: design.title, story: design.story };

    // Változatok: ruhán szín × méret, matricán méret.
    const combos =
      typeSlug === "matrica"
        ? Object.keys(type.sizes).map((size) => ({ attrs: [["matricameret", size]], size }))
        : type.colors.flatMap((color) =>
            type.sizes.map((size) => ({
              attrs: [
                ["szin", color],
                ["meret", size],
              ],
              color,
              size,
            })),
          );
    const missing = new Set((over.missing ?? []).map(key));
    const outOfStock = new Set((over.outOfStock ?? []).map(key));

    const variants = combos
      .filter((c) => !missing.has(key([c.color, c.size])))
      .map((c) => {
        const regular = typeSlug === "matrica" ? type.sizes[c.size] : type.price;
        const sizeSale = over.saleSizes?.[c.size];
        const sale = over.sale ?? sizeSale;
        const price = sale ? sale.price : regular;
        const soldOut = over.soldOut || outOfStock.has(key([c.color, c.size]));
        const lowStock = over.lowStock?.[key([c.color, c.size])] ?? null;
        const file =
          typeSlug === "matrica"
            ? `${design.slug}-matrica.webp`
            : `${design.slug}-${typeSlug}-${c.color}.webp`;
        const alt =
          typeSlug === "matrica"
            ? `${design.title} matrica`
            : `${design.title} ${type.nameSuffix}, ${term("szin", c.color).name.toLowerCase()}`;
        const skuTail =
          typeSlug === "matrica"
            ? type.sizeCodes[c.size]
            : `${catalog.colorCodes[c.color]}-${term("meret", c.size).name}`;
        return {
          id: ++variationSeq,
          sku: `${sku}-${skuTail}`,
          attributes: c.attrs.map(([a, t]) => ({
            name: attr[a].name,
            taxonomy: attr[a].taxonomy,
            value: term(a, t).name,
            slug: t,
          })),
          price,
          regular,
          prices: prices(price, regular),
          on_sale: price < regular,
          lowest_price_30_days: sale ? sale.lowest30 : regular,
          is_in_stock: !soldOut,
          is_on_backorder: !soldOut && Boolean(over.backorder),
          is_purchasable: true,
          low_stock_remaining: lowStock,
          // A kg-headless a változatnak a szülő szállítási-idő metáját adja, készlettől függetlenül.
          delivery_time: over.deliveryTime ?? type.deliveryTime,
          image: over.noImage ? null : image(file, alt),
        };
      });

    const inStock = variants.some((v) => v.is_in_stock);
    const onBackorder = inStock && variants.every((v) => !v.is_in_stock || v.is_on_backorder);
    // `noImage`: szándékosan kép nélküli termék a placeholder teszteléséhez.
    const productImages = over.noImage
      ? []
      : typeSlug === "matrica"
        ? [variants[0].image]
        : type.colors
            .map((color) => variants.find((v) => v.attributes[0].slug === color)?.image)
            .filter(Boolean);

    products.push({
      ...productBase({
        id,
        name,
        slug,
        sku,
        type: "variable",
        short: type.shortDescription.replace("{title}", design.title),
        description: paragraphs(type.description, vars),
        collection: design.collection,
        rarity: design.rarity,
        featured: design.featured.includes(typeSlug),
      }),
      on_sale: variants.some((v) => v.on_sale),
      prices: productPrices(variants),
      images: productImages,
      attributes:
        typeSlug === "matrica"
          ? [
              productAttribute("tipus", ["matrica"], false),
              productAttribute("matricameret", Object.keys(type.sizes), true),
            ]
          : [
              productAttribute("tipus", [typeSlug], false),
              productAttribute("szin", type.colors, true),
              productAttribute("meret", type.sizes, true),
            ],
      variations: variants.map((v) => ({
        id: v.id,
        attributes: v.attributes.map((a) => ({ name: a.name, value: a.slug })),
      })),
      has_options: true,
      is_purchasable: true,
      is_in_stock: inStock,
      is_on_backorder: onBackorder,
      low_stock_remaining: null,
      stock_availability: availability(inStock, onBackorder),
      extensions: {
        kg_headless: {
          lowest_price_30_days: null,
          is_on_sale: variants.some((v) => v.on_sale),
          currency_minor_unit: 0,
          delivery_time: over.deliveryTime ?? type.deliveryTime,
          variations: variants.map(({ price: _p, regular: _r, ...rest }) => rest),
        },
      },
    });
    for (const old of over.oldSlugs ?? []) slugRedirects[old] = slug;
  }
}

for (const pack of catalog.packs) {
  const id = ++productSeq;
  const price = pack.sale ? pack.sale.price : pack.price;
  const lowStock = pack.stock <= NOTIFY_LOW_STOCK ? pack.stock : null;
  products.push({
    ...productBase({
      id,
      name: pack.name,
      slug: pack.slug,
      sku: `${SKU_PREFIX}-${pack.code}`,
      type: "simple",
      short: pack.shortDescription,
      description: paragraphs(pack.description, {}),
      collection: pack.collection,
      rarity: pack.rarity,
      featured: pack.featured,
    }),
    on_sale: price < pack.price,
    prices: { ...productPrices([{ price, regular: pack.price }]) },
    images: [image(`${pack.slug}.webp`, pack.name)],
    attributes: [productAttribute("tipus", ["matrica"], false)],
    variations: [],
    has_options: false,
    is_purchasable: true,
    is_in_stock: true,
    is_on_backorder: false,
    low_stock_remaining: lowStock,
    stock_availability: availability(true, false),
    extensions: {
      kg_headless: {
        lowest_price_30_days: pack.sale ? pack.sale.lowest30 : pack.price,
        is_on_sale: price < pack.price,
        currency_minor_unit: 0,
        delivery_time: catalog.types.matrica.deliveryTime,
        variations: [],
      },
    },
  });
}

// Az alapértelmezett („legújabb elöl”) sorrend: a seed is ebben a sorrendben hozza létre őket, így a csomagok
// (utoljára létrehozva) állnak elöl.
products.sort((a, b) => b.id - a.id);

const count = (pred) => products.filter(pred).length;
const categoriesOut = categories.map((c) => ({
  id: c.id,
  name: c.name,
  slug: c.slug,
  description: c.description,
  parent: 0,
  count: count((p) => p.categories.some((pc) => pc.id === c.id)),
  image: null,
  review_count: 0,
  permalink: `${WOO}/product-category/${c.slug}/`,
}));
const attributesOut = attributes.map((a) => ({
  id: a.id,
  name: a.name,
  taxonomy: a.taxonomy,
  type: "select",
  order: "menu_order",
  has_archives: false,
  count: a.terms.length,
}));
const termsOut = Object.fromEntries(
  attributes.map((a) => [
    String(a.id),
    a.terms.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      description: "",
      parent: 0,
      count: count((p) =>
        p.attributes.some((pa) => pa.id === a.id && pa.terms.some((pt) => pt.id === t.id)),
      ),
    })),
  ]),
);

const write = (file, data) =>
  writeFileSync(resolve(outDir, file), `${JSON.stringify(data, null, 2)}\n`);
write("products.json", products);
write("categories.json", categoriesOut);
write("attributes.json", attributesOut);
write("attribute-terms.json", termsOut);
write("slug-redirects.json", slugRedirects);
const variationCount = products.reduce((n, p) => n + p.variations.length, 0);
stdout.write(`${products.length} termék, ${variationCount} változat, ${images.size} kép\n`);
