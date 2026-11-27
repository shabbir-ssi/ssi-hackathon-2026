import type { Metadata, Viewport } from "next";
import { Archivo, Inter, JetBrains_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], weight: ["600", "700", "800"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: { default: "Two-Key", template: "%s · Two-Key" },
  description:
    "Audit any business file and ask it questions. Every number is computed twice and shown with its working.",
};

export const viewport: Viewport = {
  colorScheme: "light dark",
};

const NAV = [
  { href: "/", label: "Audit a file" },
  { href: "/features", label: "Features" },
  { href: "/trust", label: "Why trust this" },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${inter.variable} ${mono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
            <Link href="/" className="font-heading text-lg font-bold tracking-tight">
              Two-Key
            </Link>
            <nav aria-label="Main" className="flex gap-4 text-sm">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="text-muted hover:text-fg">
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-10">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted">
            Files are parsed in your browser and deleted from the server after 24 hours. Every number is
            computed by code, never by a model.
          </div>
        </footer>
      </body>
    </html>
  );
}
