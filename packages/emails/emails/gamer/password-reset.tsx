import { samplePreviewProps } from "../../src/preview/sample-data";
import {
  PasswordResetEmail,
  type PasswordResetEmailProps,
} from "../../src/templates/password-reset-email";

/** `pnpm --filter @kg/emails preview`: a gamer brand jelszó-visszaállító levelének mintája. */
export default function GamerPasswordResetEmail(props: PasswordResetEmailProps) {
  return <PasswordResetEmail {...props} />;
}

GamerPasswordResetEmail.PreviewProps = samplePreviewProps("gamer", "password-reset");
