import { appTitle,appDescription,socialMeta } from "@/lib/shared-page";
import type { Metadata, Viewport } from "next";
import { PublicTools } from "@/components/PublicTools";
import { AppShell } from "@/components/AppShell";
import "./theme.css";
import "./globals.css";

export const metadata: Metadata = {
  // URLs are absolute strings. Next 15 drops root search parameters when
  // resolving against metadataBase, merging unrelated place previews.
  ...socialMeta(appTitle,appDescription),
  icons: {
    apple: [{url:"/clay/osan-touch.png",sizes:"180x180",type:"image/png"}],
    icon: [{url:"/clay/osan-twin.png",sizes:"112x112",type:"image/png"}],
  },
  referrer: "strict-origin-when-cross-origin",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f1f8fa",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        <AppShell>{children}</AppShell>
        <PublicTools />
      </body>
    </html>
  );
}
