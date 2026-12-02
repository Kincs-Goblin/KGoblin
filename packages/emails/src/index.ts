export { resolveEmailBrand, type EmailBrand } from "./brand/email-brand";
export { contrastRatio, cssColorToHex } from "./brand/color";
export { EmailLayout, type EmailLayoutProps } from "./layout/email-layout";
export { EmailButton, EmailHeading, EmailText } from "./layout/elements";
export { renderEmail, type RenderedEmail } from "./render";
export { NoticeEmail, type NoticeEmailProps } from "./templates/notice-email";
export {
  emailTemplates,
  isEmailType,
  renderEmailTemplate,
  type EmailTemplateDefinition,
  type EmailType,
  type RenderEmailTemplateResult,
  type RenderedTemplateEmail,
} from "./registry";
