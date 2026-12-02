import type { ReactNode } from "react";
import type { Viewport } from "next";
import ChatViewport from "@/components/asisten/ChatViewport";
import "@/app/chat/chat-redesign.css";

export const viewport: Viewport = {
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#191919" },
  ],
};

export default function Layout({ children }: { children: ReactNode }) {
  return <div className="v2-chat"><ChatViewport />{children}</div>;
}
