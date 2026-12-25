import nodemailer from "nodemailer";

export type CodeSender = (email: string, code: string) => Promise<void>;

export function createCodeSender(): CodeSender {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } =
    process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    return async (email, code) => {
      if (process.env.NODE_ENV === "production") {
        throw new Error("Email delivery is not configured");
      }
      console.info("Development verification code", { email, code });
    };
  }

  const port = Number(SMTP_PORT);
  const auth =
    SMTP_USER && SMTP_PASSWORD
      ? { user: SMTP_USER, pass: SMTP_PASSWORD }
      : undefined;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth,
  });
  return async (email, code) => {
    await transport.sendMail({
      from: SMTP_FROM,
      to: email,
      subject: "Your CodaLive verification code",
      text: `Your CodaLive verification code is ${code}. It expires in 10 minutes.`,
    });
  };
}
