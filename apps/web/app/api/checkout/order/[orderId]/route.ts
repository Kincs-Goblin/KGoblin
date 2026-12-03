import type { NextRequest } from "next/server";

import { handleOrderGet, handleOrderLookup } from "@/entities/order/index.server";

export async function GET(request: NextRequest, context: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await context.params;
  return handleOrderGet(request, orderId);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await context.params;
  return handleOrderLookup(request, orderId);
}
