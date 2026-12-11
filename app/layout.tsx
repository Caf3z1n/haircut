import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Haircut: what a Solana wallet is worth if it had to sell today",
  description: "Realizable value of long-tail Solana tokens, from CoinGecko onchain pool data, checked against executable Jupiter quotes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
