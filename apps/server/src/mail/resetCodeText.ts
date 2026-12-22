import type { Language } from "@kc/shared";
import { LIMITS } from "../config/limits";

export interface MailContent {
  subject: string;
  text: string;
  html: string;
}

const MINUTES = LIMITS.passwordResetCodeTtlMs / 60_000;

const TEXTS: Record<Language, { subject: string; intro: string; notes: readonly string[] }> = {
  en: {
    subject: "Your Kitchen Chaos password reset code",
    intro: "Type this code on the Kitchen Chaos page to choose a new password:",
    notes: [
      `The code works once, for ${MINUTES} minutes. Asking for a new code cancels this one.`,
      "If you did not ask for it, ignore this mail: your password stays the same. Never share the code.",
    ],
  },
  vi: {
    subject: "Mã đặt lại mật khẩu Kitchen Chaos của bạn",
    intro: "Nhập mã này trên trang Kitchen Chaos để đặt mật khẩu mới:",
    notes: [
      `Mã dùng được một lần, trong ${MINUTES} phút. Nếu bạn xin mã mới thì mã này hết hiệu lực.`,
      "Nếu bạn không yêu cầu, hãy bỏ qua thư này: mật khẩu vẫn giữ nguyên. Đừng đưa mã cho ai khác.",
    ],
  },
};

/**
 * The mail with a reset code, as plain text and simple HTML: no image, no link. Only the code goes
 * into it (digits), so nothing a user typed can reach the markup.
 */
export function resetCodeContent(code: string, language: Language): MailContent {
  if (!/^[0-9]+$/.test(code)) throw new TypeError("resetCodeContent: the code must be digits");
  const { subject, intro, notes } = TEXTS[language];
  const paragraph = (content: string): string => `<p>${content}</p>`;
  return {
    subject,
    text: [intro, code, ...notes].join("\n\n") + "\n",
    html:
      `<!doctype html><html lang="${language}"><body style="font-family:sans-serif">` +
      paragraph(intro) +
      `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p>` +
      notes.map(paragraph).join("") +
      "</body></html>",
  };
}
