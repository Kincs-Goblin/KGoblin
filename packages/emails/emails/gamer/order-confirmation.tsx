import { samplePreviewProps } from "../../src/preview/sample-data";
import {
  OrderConfirmationEmail,
  type OrderConfirmationEmailProps,
} from "../../src/templates/order-confirmation-email";

/** `pnpm --filter @kg/emails preview`: a gamer brand rendelés-visszaigazolásának mintája. */
export default function GamerOrderConfirmationEmail(props: OrderConfirmationEmailProps) {
  return <OrderConfirmationEmail {...props} />;
}

GamerOrderConfirmationEmail.PreviewProps = samplePreviewProps("gamer", "order-confirmation");
