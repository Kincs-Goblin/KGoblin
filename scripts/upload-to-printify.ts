import fs from "node:fs";
import path from "node:path";

interface ManifestDesign {
  id: string;
  title: string;
  type: string;
  kittl_cutout_url?: string;
  kittl_upscaled_url?: string;
  files: {
    tee_front: { path: string; width: number; height: number };
    hoodie_front?: { path: string; width: number; height: number };
  };
  mockups?: Record<string, string>;
  printify?: {
    tee_product_id?: string;
    tee_image_id?: string;
    mockup_urls?: string[];
    hoodie_product_id?: string;
    hoodie_mockup_urls?: string[];
  };
}

interface Manifest {
  brand: string;
  collection: string;
  print_mode: string;
  dpi: number;
  color_profile: string;
  recommended_garment_colors: string[];
  suggested_prices_huf: { tee: number; hoodie: number };
  designs: ManifestDesign[];
}

interface PrintifyVariant {
  id: number;
  title: string;
  options: { color: string; size: string };
}

function loadEnvLocal(rootDir: string): void {
  for (const fileName of [".env.local", ".env"]) {
    const envPath = path.join(rootDir, fileName);
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

async function printifyRequest<T>(endpoint: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`https://api.printify.com/v1${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Printify API ${res.status} ${endpoint}: ${text}`);
  }
  return JSON.parse(text) as T;
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  loadEnvLocal(rootDir);

  const token = process.env.PRINTIFY_API_TOKEN?.trim();
  if (!token) {
    throw new Error("Missing PRINTIFY_API_TOKEN in environment or .env.local");
  }

  const manifestPath = path.join(rootDir, "ready-for-print", "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Manifest;

  const shops = await printifyRequest<Array<{ id: number; title: string }>>("/shops.json", token);
  if (shops.length === 0) {
    throw new Error("No Printify shops found for this token");
  }
  const shop = shops[0];
  console.log(`Using Printify shop: ${shop.id} (${shop.title})`);

  // Gildan 5000 (blueprint 6) @ OPT OnDemand CZ (print_provider 30)
  const blueprintId = 6;
  const printProviderId = 30;
  const targetColors = new Set(["Black", "Dark Heather", "Natural"]);
  const targetSizes = new Set(["S", "M", "L", "XL", "2XL"]);
  const defaultPriceCents = 2599; // ~9 990 Ft

  const variantData = await printifyRequest<{ variants: PrintifyVariant[] }>(
    `/catalog/blueprints/${blueprintId}/print_providers/${printProviderId}/variants.json`,
    token,
  );

  const selectedVariants = variantData.variants
    .filter((v) => targetColors.has(v.options.color) && targetSizes.has(v.options.size))
    .map((v) => ({
      id: v.id,
      price: defaultPriceCents,
      is_enabled: true,
    }));

  if (selectedVariants.length === 0) {
    throw new Error("No matching variants found for target colors and sizes");
  }
  console.log(
    `Selected ${selectedVariants.length} variants (Black, Dark Heather, Natural / S–2XL)`,
  );

  for (const design of manifest.designs) {
    if (design.printify?.tee_product_id) {
      console.log(`Skipping ${design.id} (already uploaded: ${design.printify.tee_product_id})`);
      continue;
    }

    const fileName = path.basename(design.files.tee_front.path);
    console.log(`Uploading image for ${design.id}...`);

    const uploadPayload = design.kittl_upscaled_url
      ? { file_name: fileName, url: design.kittl_upscaled_url }
      : {
          file_name: fileName,
          contents: fs
            .readFileSync(path.join(rootDir, design.files.tee_front.path))
            .toString("base64"),
        };

    const uploaded = await printifyRequest<{ id: string }>("/uploads/images.json", token, {
      method: "POST",
      body: JSON.stringify(uploadPayload),
    });

    console.log(`Creating product for ${design.id} (image_id=${uploaded.id})...`);
    const product = await printifyRequest<{
      id: string;
      images?: Array<{ src: string }>;
    }>(`/shops/${shop.id}/products.json`, token, {
      method: "POST",
      body: JSON.stringify({
        title: design.title,
        description: `${manifest.brand} — ${manifest.collection}. Prémium fantasy-streetwear grafika, első oldali (front-only) DTG nyomtatás. Tervezett eladási ár: ${manifest.suggested_prices_huf.tee} Ft.`,
        blueprint_id: blueprintId,
        print_provider_id: printProviderId,
        variants: selectedVariants,
        print_areas: [
          {
            variant_ids: selectedVariants.map((v) => v.id),
            placeholders: [
              {
                position: "front",
                images: [
                  {
                    id: uploaded.id,
                    x: 0.5,
                    y: 0.5,
                    scale: 0.92,
                    angle: 0,
                  },
                ],
              },
            ],
          },
        ],
      }),
    });

    design.printify = {
      tee_product_id: product.id,
      tee_image_id: uploaded.id,
      mockup_urls: (product.images ?? []).map((img) => img.src),
    };
    console.log(`Created product ${product.id} for ${design.id}`);
  }

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log("Updated ready-for-print/manifest.json with Printify tee product IDs.");

  // Gildan SF500 Hoodie (blueprint 1525) @ OPT OnDemand CZ (print_provider 30)
  const hoodieBlueprintId = 1525;
  const hoodieColors = new Set(["Black", "Charcoal", "White"]);
  const hoodiePriceCents = 4999; // ~19 990 Ft

  const hoodieVariantData = await printifyRequest<{ variants: PrintifyVariant[] }>(
    `/catalog/blueprints/${hoodieBlueprintId}/print_providers/${printProviderId}/variants.json`,
    token,
  );

  const selectedHoodieVariants = hoodieVariantData.variants
    .filter((v) => hoodieColors.has(v.options.color) && targetSizes.has(v.options.size))
    .map((v) => ({
      id: v.id,
      price: hoodiePriceCents,
      is_enabled: true,
    }));

  if (selectedHoodieVariants.length === 0) {
    throw new Error("No matching hoodie variants found");
  }
  console.log(
    `Selected ${selectedHoodieVariants.length} hoodie variants (Black, Charcoal, White / S–2XL)`,
  );

  for (const design of manifest.designs) {
    if (design.printify?.hoodie_product_id) {
      console.log(
        `Skipping hoodie ${design.id} (already uploaded: ${design.printify.hoodie_product_id})`,
      );
      continue;
    }

    const imageId = design.printify?.tee_image_id;
    if (!imageId) {
      throw new Error(`Missing uploaded image_id for ${design.id}`);
    }

    console.log(`Creating SF500 hoodie for ${design.id} (image_id=${imageId})...`);
    const hoodieProduct = await printifyRequest<{
      id: string;
      images?: Array<{ src: string }>;
    }>(`/shops/${shop.id}/products.json`, token, {
      method: "POST",
      body: JSON.stringify({
        title: `${design.title} — Hoodie`,
        description: `${manifest.brand} — ${manifest.collection}. Gildan SF500 Softstyle Fleece Hoodie, első oldali (front-only) DTG nyomtatás.`,
        blueprint_id: hoodieBlueprintId,
        print_provider_id: printProviderId,
        variants: selectedHoodieVariants,
        print_areas: [
          {
            variant_ids: selectedHoodieVariants.map((v) => v.id),
            placeholders: [
              {
                position: "back",
                images: [
                  {
                    id: imageId,
                    x: 0.5,
                    y: 0.54,
                    scale: 0.76,
                    angle: 0,
                  },
                ],
              },
            ],
          },
        ],
      }),
    });

    design.printify = {
      ...design.printify,
      hoodie_product_id: hoodieProduct.id,
      hoodie_mockup_urls: (hoodieProduct.images ?? []).map((img) => img.src),
    };
    console.log(`Created hoodie product ${hoodieProduct.id} for ${design.id}`);
  }

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log("Updated ready-for-print/manifest.json with Printify hoodie product IDs.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
