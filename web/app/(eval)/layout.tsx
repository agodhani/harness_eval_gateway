import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import ProductTabs from "@/components/ProductTabs";
import SiteHeader from "@/components/SiteHeader";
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
  title: "harness_eval_gateway",
  description: "Comparative evaluation of AI coding-agent harnesses",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <ProductTabs active="eval" />
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
