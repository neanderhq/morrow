import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./globals.css";
import "./motion.css";
import "./loader.css";
import { PageLoads } from "@/components/page-loads";
import { themeScript } from "@/components/theme";
import "./touch-targets.css";
import "./family-controls.css";
import "./actions-and-data.css";
import "./standard.css";
import type { ReactNode } from "react";
export const metadata = {
  title: { default: "Neander Recruiting", template: "%s · Neander Recruiting" },
  icons: {
    icon: [
      { url: "/recruiting.svg", type: "image/svg+xml", sizes: "any" },
      ...[16, 32, 48].map(size => ({ url: `/recruiting-${size}.png`, type: "image/png", sizes: `${size}x${size}` })),
    ],
    apple: { url: "/recruiting-180.png", type: "image/png", sizes: "180x180" },
  },
  description: "A private workspace for your recruiting team.",
};
export const dynamic = "force-dynamic";
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body className="min-h-screen bg-background text-foreground"><PageLoads>{children}</PageLoads></body></html>;
}
