import { samplePreviewProps } from "../../src/preview/sample-data";
import {
  PaymentFailedEmail,
  type PaymentFailedEmailProps,
} from "../../src/templates/payment-failed-email";

/** `pnpm --filter @kg/emails preview`: a gamer brand sikertelen fizetésről szóló levelének mintája. */
export default function GamerPaymentFailedEmail(props: PaymentFailedEmailProps) {
  return <PaymentFailedEmail {...props} />;
}

GamerPaymentFailedEmail.PreviewProps = samplePreviewProps("gamer", "payment-failed");
