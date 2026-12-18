import type { Metadata } from "next";
import { Fraunces, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

// Body text: IBM Plex Sans. Page titles: Fraunces, a serif with character. Labels and stamps: IBM Plex Mono.
const plexSans = IBM_Plex_Sans({
  variable: "--font-body",
  weight: ["400", "500", "600"],
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-title",
  subsets: ["latin"],
  axes: ["SOFT", "opsz"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-code",
  weight: ["400", "500"],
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
      // The palette from globals.css: "dark" (default) or "light". Change it without touching components.
      data-theme={process.env.NEXT_PUBLIC_THEME ?? "dark"}
      className={`${plexSans.variable} ${plexMono.variable} ${fraunces.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
