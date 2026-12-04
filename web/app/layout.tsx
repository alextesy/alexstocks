import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AlexStocks | Market intelligence",
  description: "Explore market attention, sentiment and evidence across sources.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
