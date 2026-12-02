import { samplePreviewProps } from "../../src/preview/sample-data";
import {
  AccountWelcomeEmail,
  type AccountWelcomeEmailProps,
} from "../../src/templates/account-welcome-email";

/** `pnpm --filter @kg/emails preview`: a gamer brand regisztrációs levelének mintája. */
export default function GamerAccountWelcomeEmail(props: AccountWelcomeEmailProps) {
  return <AccountWelcomeEmail {...props} />;
}

GamerAccountWelcomeEmail.PreviewProps = samplePreviewProps("gamer", "account-welcome");
