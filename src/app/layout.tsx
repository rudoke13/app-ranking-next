import type { Metadata } from "next"
import Script from "next/script"
import "./globals.css"

import { getAppBranding } from "@/lib/branding"
import { THEME_BAR_COLORS, THEME_BAR_META_ID } from "@/lib/ui/theme-colors"

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getAppBranding()
  const appName = branding.appName
  const iconUrl = branding.faviconUrl ?? branding.logoUrl ? "/favicon" : "/default-favicon.ico"
  const icons = {
    icon: [{ url: iconUrl }],
    shortcut: [{ url: iconUrl }],
    apple: [{ url: iconUrl }],
  }

  return {
    title: appName,
    description: "Plataforma de ranking e desafios do Tenis TCC.",
    manifest: "/manifest.webmanifest",
    icons,
  }
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const themeScript = `
    (function () {
      try {
        var stored = localStorage.getItem("theme");
        var theme = stored ? stored : "dark";
        if (theme === "dark") {
          document.documentElement.classList.add("dark");
        } else {
          document.documentElement.classList.remove("dark");
        }
        // Barra do navegador: tag do próprio app (ver setThemeBarMeta).
        var bar = document.getElementById("${THEME_BAR_META_ID}");
        if (!bar) {
          bar = document.createElement("meta");
          bar.id = "${THEME_BAR_META_ID}";
          bar.setAttribute("name", "theme-color");
          document.head.appendChild(bar);
        }
        bar.setAttribute("content", theme === "dark" ? "${THEME_BAR_COLORS.dark}" : "${THEME_BAR_COLORS.light}");
      } catch (e) {}
    })();
  `

  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <Script
          id="theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: themeScript }}
        />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-background text-foreground antialiased font-sans"
      >
        {children}
      </body>
    </html>
  );
}
