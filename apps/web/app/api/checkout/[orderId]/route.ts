import type { NextRequest } from "next/server";

import { handleRetryOrderPayment } from "@/entities/order/index.server";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await context.params;
  return handleRetryOrderPayment(request, orderId);
}
