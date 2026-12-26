import nodemailer from "nodemailer";
import { languageLabels, type EditorLanguage } from "../../shared/sessions";

export type CodeSender = (email: string, code: string) => Promise<void>;

type InterviewEmail = {
  recipient: string;
  title: string;
  durationMinutes: number;
  language: EditorLanguage | null;
  link: string;
};
export type InvitationSender = (info: InterviewEmail) => Promise<void>;

function createMailSender() {
  const {
    RESEND_API_KEY,
    RESEND_FROM,
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASSWORD,
    SMTP_FROM,
  } = process.env;

  // HTTPS delivery works on hosts that block outgoing SMTP connections.
  if (RESEND_API_KEY && RESEND_FROM) {
    return async function sendViaResend(
      to: string,
      subject: string,
      text: string,
    ) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + RESEND_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: RESEND_FROM, to: [to], subject, text }),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error("Email provider rejected the message");
    };
  }

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    return async () => {
      throw new Error("Email delivery is not configured");
    };
  }
  const port = Number(SMTP_PORT);
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth:
      SMTP_USER && SMTP_PASSWORD
        ? { user: SMTP_USER, pass: SMTP_PASSWORD }
        : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  return async function sendViaSmtp(to: string, subject: string, text: string) {
    await transport.sendMail({ from: SMTP_FROM, to, subject, text });
  };
}

export function createEmailService() {
  const sendMail = createMailSender();

  async function sendCode(email: string, code: string) {
    await sendMail(
      email,
      "Your CodaLive verification code",
      "Your CodaLive verification code is " +
        code +
        ". It expires in 10 minutes.",
    );
  }

  async function sendInvitation(info: InterviewEmail) {
    const lines = [
      "You are invited to a CodaLive interview.",
      "",
      "Interview: " + info.title,
      "Duration: " + info.durationMinutes + " minutes",
    ];
    if (info.language) lines.push("Language: " + languageLabels[info.language]);
    lines.push(
      "",
      "Open your interview:",
      info.link,
      "",
      "This link is for you only. Please do not forward it.",
    );
    await sendMail(
      info.recipient,
      "Your CodaLive interview invitation",
      lines.join("\n"),
    );
  }
  return { sendCode, sendInvitation };
}
