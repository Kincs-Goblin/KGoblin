import { checkoutTexts } from "../config/texts";

export function SimplePayNotice() {
  return (
    <div className="space-y-2 rounded-lg border border-border/70 bg-muted/30 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-semibold">{checkoutTexts.simplepayNoticeTitle}</p>
        <a
          href={checkoutTexts.simplepayInfoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2"
        >
          <svg
            role="img"
            aria-label={checkoutTexts.simplepayLogoAlt}
            viewBox="0 0 148 36"
            className="h-8 w-auto shrink-0"
          >
            <rect width="148" height="36" rx="6" fill="#00703C" />
            <text
              x="74"
              y="23"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="13"
              fontWeight="700"
              fontFamily="system-ui, sans-serif"
            >
              OTP SimplePay
            </text>
          </svg>
        </a>
      </div>
      <p className="text-muted-foreground">{checkoutTexts.simplepayNoticeBody}</p>
      <a
        href={checkoutTexts.simplepayInfoUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-block underline"
      >
        {checkoutTexts.simplepayInfoLabel}
      </a>
    </div>
  );
}
