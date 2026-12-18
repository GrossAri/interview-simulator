import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

// One clean sans for body text and titles: Geist. Geist Mono only for numbers and times.
const geist = Geist({
  variable: "--font-body",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-code",
  subsets: ["latin"],
});

// Every screen depends on the signed-in user, so pages render per request.
export const instant = false;

export const metadata: Metadata = {
  title: "AI Interview Simulator",
  description: "Practice a behavioral interview by voice.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      // The palette from globals.css: "glass" (default), "dark" or "light". Change it without touching components.
      data-theme={process.env.NEXT_PUBLIC_THEME || "glass"}
      className={`${geist.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
