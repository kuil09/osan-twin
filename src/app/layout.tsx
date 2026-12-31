import type { Metadata, Viewport } from "next";
import { PublicTools } from "@/components/PublicTools";
import { AppShell } from "@/components/AppShell";
import "./theme.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "오산 트윈",
  description: "오산의 소식, 날씨, 동네, 지도를 한곳에서 봅니다.",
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
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" />
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css"
        />
      </head>
      <body>
        <AppShell>{children}</AppShell>
        <PublicTools />
      </body>
    </html>
  );
}
