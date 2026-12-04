"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, NotebookPen, MessageCircle, GraduationCap } from "lucide-react";

const base = "/dashboard-v2";
const tabs = [
  { href: base, label: "Beranda", icon: House },
  { href: base + "/catatan", label: "Catatan", icon: NotebookPen },
  { href: base + "/tanya-momo", label: "Tanya Momo", icon: MessageCircle },
  { href: base + "/kursus", label: "Kursus", icon: GraduationCap },
];

export default function MobileDock() {
  const path = usePathname().replace(/^\/(id|en)(?=\/)/, "").replace(/\/$/, "");
  // Give the composer, tutor, reader and full-screen stories the bottom edge.
  if (/^\/dashboard-v2\/(wrapped|tanya-momo|meet|note)(\/|$)/.test(path)) return null;
  return <div className="eureka-dock-space"><nav className="eureka-dock" aria-label="Navigasi utama mobile">
    {tabs.map(({ href, label, icon: Icon }) => {
      const active = path === href || (href !== base && path.startsWith(href + "/"));
      return <Link key={href} href={href} aria-current={active ? "page" : undefined}>
        <Icon size={20} strokeWidth={active ? 2.5 : 2} aria-hidden="true" />
        <span>{label}</span>
      </Link>;
    })}
  </nav></div>;
}
