"use client";


import Image from "next/image";
import StudyArt, { type StudyArtName } from "@/components/dashboard/StudyArt";
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Settings from "kubai-icons-react/icons/settings";
import Menu from "kubai-icons-react/icons/menu";
import Search from "kubai-icons-react/icons/search";
import X from "kubai-icons-react/icons/circle-x";
import type { AssistantChatSession } from "@/lib/assistant/types";
import BookOpen from "kubai-icons-react/icons/book-open";
import NotebookPen from "kubai-icons-react/icons/notebook-pen";
import Network from "kubai-icons-react/icons/network";
import ListChecks from "kubai-icons-react/icons/list-checks";
import Layers from "kubai-icons-react/icons/layers";
import FolderOpen from "kubai-icons-react/icons/folder-open";
import MessageCircle from "kubai-icons-react/icons/message-circle";
import Headphones from "kubai-icons-react/icons/headphones";
import StickyNote from "kubai-icons-react/icons/sticky-note";
import GraduationCap from "kubai-icons-react/icons/graduation-cap";
import CalendarDays from "kubai-icons-react/icons/calendar-days";
import Trophy from "kubai-icons-react/icons/trophy";
import Grid from "kubai-icons-react/icons/grid";
import Flame from "kubai-icons-react/icons/flame";
import Crown from "kubai-icons-react/icons/crown";
import User from "kubai-icons-react/icons/user";
import { usePremium } from "@/lib/usePremium";

const BASE = "/dashboard-v2";
const navigation = [
  { group: "Akun", label: "Pengaturan", href: BASE + "/pengaturan", icon: Settings },
  { group: "Belajar", label: "Teman belajar", href: BASE + "/teman", icon: User },
  { group: "Utama", label: "Beranda", href: BASE, icon: Grid, color: "#e9b13b" },
  { group: "Utama", label: "Catatan", href: BASE + "/catatan", icon: NotebookPen },
  { group: "Utama", label: "Tanya Momo", href: BASE + "/tanya-momo", icon: MessageCircle, color: "#f18d5c" },
  { group: "Belajar", label: "Mata Pelajaran", href: BASE + "/mata-pelajaran", icon: BookOpen },
  { group: "Belajar", label: "Perpustakaan", href: BASE + "/perpustakaan", icon: BookOpen, color: "#e9b13b", premium: true },
  { group: "Belajar", label: "Kursus", href: BASE + "/kursus", icon: GraduationCap },
  { group: "Belajar", label: "Jadwal", href: BASE + "/jadwal", icon: CalendarDays, color: "#e9b13b" },
  { group: "Belajar", label: "Misi", href: BASE + "/misi", icon: Trophy },
  { group: "Progres", label: "Aktivitas", href: BASE + "/aktivitas", icon: ListChecks },
  { group: "Progres", label: "Arah Belajar", href: BASE + "/arah-belajar", icon: Network, premium: true },
  { group: "Akun", label: "Profil", href: BASE + "/profil", icon: User },
  { group: "Akun", label: "Paket Pro", href: BASE + "/pricing", icon: Crown },
];
const studyNavigationArt: Partial<Record<string, StudyArtName>> = {
  [BASE + "/misi"]: "map",
  [BASE + "/teman"]: "friends",
  [BASE + "/pengaturan"]: "gear",
};
const navigationGroups = ["Utama", "Belajar", "Progres", "Akun"];

export function V2MenuArt({ index }: { index: number }) {
  const Icon = [BookOpen, NotebookPen, Network, ListChecks, Layers, FolderOpen, MessageCircle, Headphones, StickyNote, Flame, User, Crown][index] ?? BookOpen;
  return <span className="v2-menu-art" aria-hidden="true"><Icon size="100%" trigger="none" color={index === 0 || index === 8 ? "#e9b13b" : index === 6 ? "#f18d5c" : "#8253d4"} /></span>;
}

function notifyDrawerState(isOpen: boolean) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("v2-drawer-open", isOpen);
  window.dispatchEvent(new CustomEvent("eureka:dialog-change", { detail: { open: isOpen } }));
}

export default function V2MobileSidebar({ sections = [], sessions, desktop = false }: {
  desktop?: boolean;
  sections?: readonly { id: string; label: string; active: boolean; select: () => void }[];
  sessions?: readonly AssistantChatSession[];
}) {
  const id = useId();
  const { isPremium, loading: planLoading } = usePremium();
  const pathname = usePathname().replace(/^\/(id|en)(?=\/)/, "");
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const normalizedQuery = query.trim().toLowerCase();
  const groupedLinks = useMemo(() => {
    const match = (label: string) => !normalizedQuery || label.toLowerCase().includes(normalizedQuery);
    const links = navigation.filter(item => match(item.label));
    return navigationGroups
      .map(label => ({ label, items: links.filter(item => item.group === label) }))
      .filter(group => group.items.length > 0);
  }, [normalizedQuery]);
  const tabs = useMemo(
    () => sections.filter(item => !normalizedQuery || item.label.toLowerCase().includes(normalizedQuery)),
    [sections, normalizedQuery]
  );
  const history = useMemo(
    () => sessions?.filter(session => !normalizedQuery || (session.title || "Percakapan baru").toLowerCase().includes(normalizedQuery)),
    [sessions, normalizedQuery]
  );
  const showNewChat = sessions !== undefined && (!normalizedQuery || "chat baru".includes(normalizedQuery));

  useEffect(() => {
    if (desktop) return;
    const mobile = window.matchMedia("(max-width: 700px)");
    const handleResize = () => { if (!mobile.matches) dialog.current?.close(); };
    mobile.addEventListener("change", handleResize);
    return () => mobile.removeEventListener("change", handleResize);
  }, [desktop]);

  useEffect(() => {
    notifyDrawerState(open);
    return () => { if (open) notifyDrawerState(false); };
  }, [open]);

  useEffect(() => {
    // Passive-only touch gesture detection: never attach non-passive touchmove on document
    // so native compositor-threaded scrolling stays 60-120fps everywhere.
    let gesture: { x: number; y: number; opening: boolean } | null = null;
    const start = (event: TouchEvent) => {
      if (!window.matchMedia("(max-width: 700px)").matches || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=slider]")) return;
      if (window.getSelection()?.toString()) return;
      const opening = !dialog.current?.open;
      if (opening && (touch.clientX > 28 || document.querySelector("dialog[open], [aria-modal=true]"))) return;
      if (!opening && !dialog.current?.contains(target)) return;
      gesture = { x: touch.clientX, y: touch.clientY, opening };
    };
    const end = (event: TouchEvent) => {
      if (!gesture) return;
      const { x, y, opening } = gesture; gesture = null;
      const touch = event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - x;
      const dy = Math.abs(touch.clientY - y);
      if (dy > 50 || Math.abs(dx) < dy * 1.5) return;
      if (opening && dx >= 64) {
        dialog.current?.showModal(); setOpen(true);
      } else if (!opening && dx <= -64) close();
    };
    const cancel = () => { gesture = null; };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", cancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", cancel);
    };
  }, []);

  function show() {
    dialog.current?.showModal();
    setOpen(true);
  }
  function close() {
    const drawer = dialog.current;
    if (!drawer?.open || drawer.classList.contains("is-closing")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { drawer.close(); return; }
    drawer.classList.add("is-closing");
  }
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (!event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) close();
  }

  return <div className={`v2-mobile-navigation${desktop ? " is-desktop-enabled" : ""}`}>
    <button type="button" className="v2-mobile-menu-toggle" aria-label="Buka sidebar"
      aria-haspopup="dialog" aria-controls={id} aria-expanded={open} onClick={show}><Menu size={21} trigger="none" /></button>
    <dialog ref={dialog} id={id} className="v2-mobile-drawer" aria-labelledby={id + "-title"}
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && event.animationName === "v2-drawer-out") {
          event.currentTarget.classList.remove("is-closing"); event.currentTarget.close();
        }
      }}
      onCancel={event => { event.preventDefault(); close(); }}
      onClose={() => { dialog.current?.classList.remove("is-closing"); setOpen(false); setQuery(""); }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const { right } = event.currentTarget.getBoundingClientRect();
        if (event.clientX >= right) close();
      }}>
      {open && <>
      <header className="v2-drawer-heading">
        <div className="v2-drawer-brand"><strong id={id + "-title"}><Image src="/icons/momo-192.png" alt="" width={32} height={32} className="eureka-brand-mark" />eureka!</strong><span>Ruang belajarmu</span></div>
        <button type="button" aria-label="Tutup sidebar" onClick={close} autoFocus><X size={20} trigger="none" /></button>
      </header>
      <label className="v2-drawer-search"><Search size={17} trigger="none" aria-hidden="true" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={sessions ? "Cari menu atau percakapan…" : "Cari menu…"} aria-label="Cari menu atau chat" />
      </label>
      <nav aria-label="Navigasi Eureka">
        {tabs.length > 0 && <><p className="v2-drawer-label">DALAM CATATAN INI</p>
          <div className="v2-drawer-branch">{tabs.map(item => <button type="button" key={item.id} data-study-tool={item.id} aria-pressed={item.active} onClick={() => { close(); item.select(); }}>{item.label}</button>)}</div>
        </>}

        {groupedLinks.map(group =>
          <section className="v2-drawer-group" key={group.label} aria-label={group.label}>
            <p className="v2-drawer-label">{group.label}</p>
            {group.items.map(item => {
              const locked = item.premium && !planLoading && !isPremium;
              const Icon = item.icon;
              const studyArt = studyNavigationArt[item.href];
              const active = item.href === BASE ? pathname === BASE
                : !item.href.includes("#") && (pathname === item.href || pathname.startsWith(item.href + "/"));
              return <Link key={item.href} data-dock-link={!normalizedQuery && [BASE, BASE + "/catatan", BASE + "/tanya-momo", BASE + "/kursus"].includes(item.href) || undefined} href={item.href} onClick={follow} aria-current={active ? "page" : undefined}>
                <span className="v2-menu-art" aria-hidden="true">{studyArt ? <StudyArt name={studyArt} /> : <Icon size="100%" trigger="none" color={item.color ?? "#8253d4"} />}</span><span>{item.label}</span>
                {studyArt && <span className="v2-drawer-pro v2-drawer-beta">Beta</span>}
                {locked && <span className="v2-drawer-pro">Pro</span>}
                {active && <span className="v2-drawer-active-dot" aria-hidden="true" />}
              </Link>;
            })}
          </section>
        )}
        {(showNewChat || !!history?.length) && <><p className="v2-drawer-label">PERCAKAPAN</p>
          {showNewChat && <Link href={BASE + "/tanya-momo"} onClick={follow}>+ Chat baru</Link>}
          <div className="v2-drawer-branch">{history?.map(session => {
            const href = BASE + "/tanya-momo/" + encodeURIComponent(session.id);
            return <Link key={session.id} href={href} onClick={follow} aria-current={pathname === href ? "page" : undefined}>{session.title || "Percakapan baru"}</Link>;
          })}</div>
        </>}
        {!groupedLinks.length && !tabs.length && !history?.length && !showNewChat && query.trim() && <p className="v2-drawer-label" role="status">Tidak ada hasil.</p>}
      </nav>
      </>}
    </dialog>
  </div>;
}
