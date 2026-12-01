import type { Metadata } from "next";
import "./globals.css";
import { inter, jetbrainsMono, newsreader } from "./fonts";
import { NavBar } from "./components/NavBar";

export const metadata: Metadata = {
  title: "No Wick — the margin call Jupiter Perps doesn't send",
  description: "Replay how a Jupiter Perps liquidation really happened, watch your open positions for the next one, and add collateral in one tap before it fires.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} ${newsreader.variable}`}>
      <body>
        <NavBar />
        {children}
        <footer className="footer">No Wick never holds your funds. You sign every transaction yourself. Not financial advice.</footer>
      </body>
    </html>
  );
}
