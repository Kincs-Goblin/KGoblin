export { resolveEmailBrand, type EmailBrand } from "./brand/email-brand";
export { contrastRatio, cssColorToHex } from "./brand/color";
export { EmailLayout, type EmailLayoutProps } from "./layout/email-layout";
export {
  EmailButton,
  EmailHeading,
  EmailLines,
  EmailLink,
  EmailSubheading,
  EmailSummaryTable,
  EmailText,
  type EmailSummaryRow,
} from "./layout/elements";
export { renderEmail, type RenderedEmail } from "./render";
export { NoticeEmail, type NoticeEmailProps } from "./templates/notice-email";
export {
  OrderConfirmationEmail,
  type OrderConfirmationEmailProps,
} from "./templates/order-confirmation-email";
export { PaymentFailedEmail, type PaymentFailedEmailProps } from "./templates/payment-failed-email";
export { OrderShippedEmail, type OrderShippedEmailProps } from "./templates/order-shipped-email";
export { InvoiceIssuedEmail, type InvoiceIssuedEmailProps } from "./templates/invoice-issued-email";
export {
  AccountWelcomeEmail,
  type AccountWelcomeEmailProps,
} from "./templates/account-welcome-email";
export { PasswordResetEmail, type PasswordResetEmailProps } from "./templates/password-reset-email";
export {
  emailTemplates,
  isEmailType,
  isPayloadEmailType,
  renderEmailTemplate,
  type EmailTemplateDefinition,
  type EmailType,
  type RenderEmailTemplateResult,
  type RenderedTemplateEmail,
} from "./registry";
