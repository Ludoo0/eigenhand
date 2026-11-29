import { MARK_DARK_PNG_BASE64, MARK_LIGHT_PNG_BASE64 } from "./mark-png.ts";
import { LOGO_CID_DARK, LOGO_CID_LIGHT } from "./render.ts";

export interface MailAttachment {
  filename: string;
  content: Buffer;
  cid: string;
  contentType: string;
  contentDisposition: "inline";
}

/** Das „e“-Zeichen (68×68 px für 34 px, hell und dunkel) als eingebettete CID-Bilder. */
export const logoAttachments = (): MailAttachment[] => [
  {
    filename: "eigenhand-mark.png",
    content: Buffer.from(MARK_LIGHT_PNG_BASE64, "base64"),
    cid: LOGO_CID_LIGHT,
    contentType: "image/png",
    contentDisposition: "inline",
  },
  {
    filename: "eigenhand-mark-dark.png",
    content: Buffer.from(MARK_DARK_PNG_BASE64, "base64"),
    cid: LOGO_CID_DARK,
    contentType: "image/png",
    contentDisposition: "inline",
  },
];
