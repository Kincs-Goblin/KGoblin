import { NoticeEmail, type NoticeEmailProps } from "../../src/templates/notice-email";
import { sampleNoticeProps } from "../../src/preview/sample-data";

/** `pnpm --filter @kg/emails preview`: a gamer brand mintaértesítése. */
export default function GamerNotice(props: NoticeEmailProps) {
  return <NoticeEmail {...props} />;
}

GamerNotice.PreviewProps = sampleNoticeProps("gamer");
