import type { Metadata, Viewport } from "next";
import { Inter, Newsreader, Archivo_Narrow } from "next/font/google";
import { Analytics } from "@vercel/analytics/react";
import "./globals.css";
import Navigation from "@/components/Navigation";
import { getLatestUpdateDate } from "@/lib/data";
import { createSupabaseServer } from "@/lib/supabase-server";
import { getActiveDraftYear, setActiveDraftYear } from "@/lib/draft-year";

// Inter stays for the admin area, which keeps its old look for now.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

// Site type: Newsreader (serif, for text and numbers) and Archivo Narrow (labels).
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
});

const archivoNarrow = Archivo_Narrow({
  variable: "--font-archivo-narrow",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#F3EFE6",
};

export async function generateMetadata(): Promise<Metadata> {
  const year = await getActiveDraftYear();
  return {
    title: `${year} NFL Draft Board`,
    description: `Comprehensive ${year} NFL Draft Board — rankings, player profiles, mock drafts, and scouting reports.`,
    manifest: "/manifest.json",
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "Draft Board",
    },
    // The tab icon is src/app/favicon.ico (16, 32 and 48 px drawn for small sizes);
    // Next.js links it automatically.
    icons: {
      apple: "/icons/apple-icon.png",
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const isAdmin = !!user && user.email === process.env.ADMIN_EMAIL;

  // Check if there's a recent update (within last 24h) for the nav dot
  const latestUpdate = await getLatestUpdateDate();
  const hasRecentUpdate = !!latestUpdate && (Date.now() - new Date(latestUpdate).getTime()) < 24 * 60 * 60 * 1000;

  const activeDraftYear = await getActiveDraftYear();

  return (
    // Font variables go on <html> so the theme's font names (defined on :root) can use them.
    <html lang="en" className={`${inter.variable} ${newsreader.variable} ${archivoNarrow.variable}`}>
      <body className="antialiased bg-paper text-ink">
        <Navigation userEmail={user?.email ?? null} isAdmin={isAdmin} hasRecentUpdate={hasRecentUpdate} activeDraftYear={activeDraftYear} setActiveDraftYear={setActiveDraftYear} />
        <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
          {children}
        </main>
        <Analytics />
      </body>
    </html>
  );
}
