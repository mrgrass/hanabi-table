import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Hanabi Table",
  description: "Hanabi simulator and observer",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <header className="topbar">
          <div className="in">
            <Link href="/" className="brand"><span className="logo">✺</span> Hanabi Table</Link>
            <nav><Link href="/">Tables</Link><Link href="/stats">Statistics</Link></nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
