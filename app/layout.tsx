import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "No Wick",
  description: "The margin call Jupiter Perps doesn't send.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <footer className="footer">No Wick never holds your funds. You sign every transaction yourself. Not financial advice.</footer>
      </body>
    </html>
  );
}
