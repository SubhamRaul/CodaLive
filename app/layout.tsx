import "@fontsource-variable/inter";
import "./style.css";
export const metadata = { title: "CodaLive | Interview room" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
