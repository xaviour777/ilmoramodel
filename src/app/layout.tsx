import type { Metadata } from "next";
import { Nunito } from "next/font/google";
import "./globals.css";
import { getSchoolBranding, shade } from "@/lib/branding";
import { Pwa } from "@/components/pwa";

const nunito = Nunito({ subsets: ["latin"], weight: ["600", "700", "800", "900"], variable: "--font-nunito", display: "swap" });

// The tab title and icon follow the school whose domain was opened, or the signed-in person's school.
export async function generateMetadata(): Promise<Metadata> {
  const brand = await getSchoolBranding();
  return {
    title: brand?.name ?? "Prinqo AI",
    description: brand ? `${brand.name} · school app` : "School management for Pakistani schools",
    icons: { icon: brand?.logo_url ?? "/icon-192.png", apple: "/icon-192.png" },
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const brand = await getSchoolBranding();
  const c = brand?.primary_color;
  // the school's colour replaces Prinqo green on buttons, logo tiles and links
  const theme = c ? { ["--brand" as string]: c, ["--brand-lip" as string]: shade(c) } : undefined;
  return (
    <html lang="en" className={nunito.variable} style={theme}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu:wght@500&display=swap"
        />
      </head>
      <body className={`${nunito.className} antialiased`}>{children}<Pwa /></body>
    </html>
  );
}
