import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

// Public online-ordering page (restaurant website button / Telegram bot menu
// button). Independent of the staff dashboard: no auth, no sidebar. The token
// in the URL is the branch's kiosk token, so the page stays out of search
// indexes and never leaks the URL through the Referer header.
export const metadata: Metadata = {
  title: "Buyurtma berish",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#D7261E",
};

export default function OnlineOrderLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-background text-foreground">{children}</div>;
}
