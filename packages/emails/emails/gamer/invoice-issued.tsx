import { samplePreviewProps } from "../../src/preview/sample-data";
import {
  InvoiceIssuedEmail,
  type InvoiceIssuedEmailProps,
} from "../../src/templates/invoice-issued-email";

/** `pnpm --filter @kg/emails preview`: a gamer brand számlalevelének mintája. */
export default function GamerInvoiceIssuedEmail(props: InvoiceIssuedEmailProps) {
  return <InvoiceIssuedEmail {...props} />;
}

GamerInvoiceIssuedEmail.PreviewProps = samplePreviewProps("gamer", "invoice-issued");
