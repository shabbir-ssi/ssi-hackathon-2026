import { SpeedInsights } from "@vercel/speed-insights/next";
import type { Metadata, Viewport } from "next";
import { Archivo, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { MotionProvider } from "@/components/shell/MotionProvider";
import { SiteHeader } from "@/components/shell/SiteHeader";
import { THEME_SCRIPT } from "@/components/shell/theme";
import { PRODUCT, retentionText } from "@/lib/product";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], weight: ["600", "700", "800"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: { default: PRODUCT.name, template: `%s · ${PRODUCT.short}` },
  description: PRODUCT.tagline,
};

export const viewport: Viewport = {
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The pre-paint script may set data-theme before React hydrates; the DOM wins.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${archivo.variable} ${inter.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-surface px-3 py-2 text-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Skip to content
        </a>
        <MotionProvider>
          <SiteHeader />
          <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:py-12">
            {children}
          </main>
        </MotionProvider>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-2xl">
              Files are parsed in your browser and deleted from the server after {retentionText}. Every number
              is computed by code, never by a model.
            </p>
            <p className="font-mono">{PRODUCT.short}</p>
          </div>
        </footer>
        {/* Vercel Speed Insights: real-user performance metrics; a no-op outside Vercel (spec §9 #32). */}
        <SpeedInsights />
      </body>
    </html>
  );
}
