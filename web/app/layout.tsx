import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import "./globals.css";

export const metadata: Metadata = {title:"AlexStocks | Market intelligence",description:"Explore recently collected market events and source coverage.",icons:{icon:"/icon.png",apple:"/icon.png"}};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>) {
  return <html lang="en"><body><div className="shell"><header className="top"><Link href="/" className="brand"><Image src="/icon.png" width={56} height={56} alt="AlexStocks logo" priority/><div><strong>AlexStocks</strong><small>MARKET INTELLIGENCE</small></div></Link><nav aria-label="Main navigation"><Link href="/">Overview</Link><Link href="/browse">Browse</Link><Link href="/about">About</Link><Link href="/agent">Agent</Link><Link href="/settings">Settings</Link></nav></header>{children}<footer>AlexStocks · Research and education · <Link href="/privacy">Privacy</Link> · <Link href="/about">About</Link></footer></div></body></html>;
}
