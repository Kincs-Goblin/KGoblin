import { samplePreviewProps } from "../../src/preview/sample-data";
import {
  OrderShippedEmail,
  type OrderShippedEmailProps,
} from "../../src/templates/order-shipped-email";

/** `pnpm --filter @kg/emails preview`: a gamer brand feladott csomagról szóló levelének mintája. */
export default function GamerOrderShippedEmail(props: OrderShippedEmailProps) {
  return <OrderShippedEmail {...props} />;
}

GamerOrderShippedEmail.PreviewProps = samplePreviewProps("gamer", "order-shipped");
