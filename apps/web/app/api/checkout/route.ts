import type { NextRequest } from "next/server";

import { handleSubmitCheckout } from "@/features/submit-checkout/index.server";

export async function POST(request: NextRequest) {
  return handleSubmitCheckout(request);
}
