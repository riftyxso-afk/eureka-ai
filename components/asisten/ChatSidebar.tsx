"use client";


import Image from "next/image";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isDashboardV2 } from "@/lib/v2Navigation";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import MessageSquarePlus from "kubai-icons-react/icons/message-square-plus";
import PanelLeftClose from "kubai-icons-react/icons/sidebar";
import PanelLeftOpen from "kubai-icons-react/icons/sidebar";
import Pencil from "kubai-icons-react/icons/pencil";
import Trash2 from "kubai-icons-react/icons/trash";
import Search from "kubai-icons-react/icons/search";
import Plus from "kubai-icons-react/icons/circle-plus";
import { House } from "lucide-react";
import type { AssistantChatSession } from "@/lib/assistant/types";

interface ChatSidebarProps {
  sessions: AssistantChatSession[];
  activeId: string | null;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/** Sidebar riwayat sesi chat asisten (versi clay). */
export default function ChatSidebar({
  sessions,
  activeId,
  onNew,
  onSelect,
  onRename,
  onDelete,
}: ChatSidebarProps) {
  const pathname = usePathname();
  const inV2 = isDashboardV2(pathname);
  const homePath = inV2 ? "/dashboard-v2" : "/dashboard";
  const chatPath = inV2 ? "/dashboard-v2/tanya-momo" : "/chat";
  const [collapsed, setCollapsed] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const editRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((session) => (session.title || "Percakapan baru").toLowerCase().includes(q));
  }, [sessions, query]);
  useEffect(() => { if (searchOpen) searchRef.current?.focus(); }, [searchOpen]);

  // Baca preferensi collapsed dari localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("eureka_chat_sidebar_collapsed_v2");
      if (saved !== null) setCollapsed(saved === "true");
    } catch {}
  }, []);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("eureka_chat_sidebar_collapsed_v2", String(next));
    } catch {}
  };

  useEffect(() => {
    setEditingId(null);
  }, [pathname]);

  useEffect(() => {
    if (editingId) editRef.current?.focus();
  }, [editingId]);

  const commitRename = async (id: string) => {
    const title = editValue.trim();
    setEditingId(null);
    if (!title) return;
    try {
      await onRename(id, title);
    } catch {
      // gagal rename — biarkan UI tetap
    }
  };

  if (collapsed) {
    return (
      <div className="momo-sidebar-reopen hidden lg:flex">
        <button type="button" onClick={toggleCollapsed} title="Buka sidebar"
          aria-label="Buka sidebar" aria-expanded={false}>
          <PanelLeftOpen trigger="none" size={20} />
        </button>
      </div>
    );
  }

  return (
    <div className="momo-sidebar hidden h-full w-[260px] shrink-0 flex-col gap-2 border-r border-clay-borderLight/60 bg-clay-cream p-3 lg:flex">
      <div className="momo-sidebar-top"><Link href={homePath} className="momo-sidebar-brand" aria-label="Eureka dashboard"><Image src="/icons/momo-192.png" alt="" width={32} height={32} className="eureka-brand-mark" />eureka<span>!</span></Link><button type="button" className="momo-sidebar-collapse" onClick={toggleCollapsed} aria-label="Tutup sidebar" title="Tutup sidebar"><PanelLeftClose trigger="none" size={18} /></button></div>
      <button type="button" onClick={onNew} className="momo-sidebar-new" data-testid="momo-sidebar-new"><Plus trigger="none" size={17} /> Chat baru</button>
      <Link href={homePath} className="momo-sidebar-nav-link"><House size={17} /> Dashboard</Link>
      {/* Header + tombol chat baru & collapse */}
      <div className="momo-sidebar-history-head">
        {searchOpen ? <input ref={searchRef} className="momo-sidebar-search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setSearchOpen(false); setQuery(""); } }} placeholder="Cari percakapan" aria-label="Cari percakapan" /> : <span>Riwayat</span>}
        <div className="flex items-center gap-1">
          <button type="button" className="momo-sidebar-search-button" aria-label={searchOpen ? "Tutup pencarian" : "Cari percakapan"} aria-expanded={searchOpen} onClick={() => { setSearchOpen(!searchOpen); setQuery(""); }}><Search trigger="none" size={16} /></button>
          <button
            onClick={onNew}
            title="Chat baru"
            className="inline-flex !min-h-[34px] items-center gap-1 rounded-clay-full bg-[rgb(var(--accent-coral))] px-2.5 py-1.5 text-xs font-extrabold text-white shadow-[0_2px_8px_rgb(249_115_98/0.3)] transition-[transform,opacity] duration-150 hover:-translate-y-px active:translate-y-0 active:scale-[0.97]"
            aria-label="Chat baru"
            data-testid="asisten-new-chat"
          >
            <Plus trigger="none" size={15} /> <span className="hidden xl:inline">Baru</span>
          </button>
        </div>
      </div>

      {/* Daftar sesi */}
      <nav className="flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1">
        {sessions.length === 0 && (
          <p className="px-2 py-6 text-center text-xs font-bold text-clay-muted">
            Belum ada percakapan.
            <br />
            Mulai dengan mengetik pertanyaanmu!
          </p>
        )}

        {query && filteredSessions.length === 0 && <p className="momo-sidebar-empty-search">Tidak ada percakapan yang cocok.</p>}
        {filteredSessions.map((s) => {
          const active = s.id === activeId;
          if (editingId === s.id) {
            return (
              <div key={s.id} className="flex items-center gap-1 rounded-clay-md bg-clay-beige p-1.5 shadow-clay-inset">
                <input
                  ref={editRef}
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={() => commitRename(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename(s.id);
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  className="min-w-0 flex-1 bg-transparent px-2 text-sm font-bold text-clay-dark outline-none"
                  maxLength={120}
                />
                <button
                  className="rounded-full bg-clay-primary px-2.5 py-1 text-xs font-extrabold text-white"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitRename(s.id);
                  }}
                >
                  OK
                </button>
              </div>
            );
          }

          return (
            <div
              key={s.id}
              className={`group flex items-center gap-1 rounded-clay-md pr-1.5 transition-colors duration-100 ${
                active
                  ? "bg-[rgb(var(--accent-coral))]/12 shadow-[inset_4px_0_0_rgb(var(--accent-coral))]"
                  : "hover:bg-clay-beige"
              }`}
            >
              <Link
                href={`${chatPath}/${s.id}`}
                onClick={() => onSelect(s.id)}
                className="min-w-0 flex-1 truncate py-2 pl-3 text-[13.5px] font-extrabold text-clay-dark"
                data-testid={`asisten-session-${s.id}`}
              >
                {s.title || "Percakapan baru"}
              </Link>
              <button
                onClick={() => {
                  setEditingId(s.id);
                  setEditValue(s.title);
                }}
                className="shrink-0 rounded-full p-1.5 text-clay-muted opacity-0 transition-opacity hover:bg-white hover:text-clay-primary group-hover:opacity-100"
                aria-label="Ubah judul"
              >
                <Pencil trigger="none" size={13} />
              </button>
              <button
                onClick={async () => {
                  if (!window.confirm("Hapus percakapan ini?")) return;
                  await onDelete(s.id);
                }}
                className="shrink-0 rounded-full p-1.5 text-clay-muted opacity-0 transition-opacity hover:bg-white hover:text-red-500 group-hover:opacity-100"
                aria-label="Hapus"
              >
                <Trash2 trigger="none" size={13} />
              </button>
            </div>
          );
        })}
      </nav>

      {/* Tombol buka dashboard (selalu ada) — jadi target tutorial juga */}
      <Link
        href={homePath}
        data-tutorial-id="dashboard-nav"
        className="border-t border-clay-borderLight/60 pt-2 text-center text-xs font-extrabold text-clay-muted hover:text-clay-primary"
      >
        ← Kembali ke Dashboard
      </Link>
    </div>
  );
}

export function MobileSessionButton({
  sessions,
  onSelect,
}: {
  sessions: AssistantChatSession[];
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Ukur posisi tombol tepat saat membuka → panel selalu menempel di bawah
  // tombol (aman dari beda tinggi topbar / address bar browser / header
  // auto-hide). useLayoutEffect: posisi sudah final sebelum layar digambar.
  useLayoutEffect(() => {
    if (!open) return;
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const panelW = 256; // w-64
    const left = Math.max(
      12,
      Math.min(r.left, window.innerWidth - panelW - 12)
    );
    setPos({ left, top: r.bottom + 8 });
  }, [open]);

  return (
    <div className="relative z-10 lg:hidden">
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-11 items-center justify-center rounded-clay-md bg-clay-cream text-clay-primary shadow-clay-sm [touch-action:manipulation]"
        aria-label="Riwayat chat"
        aria-expanded={open}
      >
        <MessageSquarePlus trigger="none" size={18} />
      </button>
      {/* Dropdown di-render via portal ke body: topbar chat punya
          overflow-hidden (animasi header) & main overflow-hidden yang
          memotong dropdown absolute — fixed di body bebas dari clipping.
          Catatan: TIDAK pakai AnimatePresence — AnimatePresence tidak
          merender child berupa createPortal (dropdown tak pernah muncul). */}
      {open &&
        createPortal(
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-black/30 lg:hidden"
            />
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.15 }}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-50 w-64 max-w-[calc(100vw-1.5rem)] max-h-[50dvh] overflow-y-auto overscroll-contain rounded-clay-md border-2 border-clay-borderLight bg-clay-cream p-2 shadow-clay-lg"
              style={
                pos ? { left: pos.left, top: pos.top } : { left: 12, top: 64 }
              }
            >
              {sessions.length === 0 && (
                <p className="px-2 py-6 text-center text-xs font-bold text-clay-muted">
                  Belum ada percakapan.
                </p>
              )}
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    onSelect(s.id);
                    setOpen(false);
                  }}
                  className="block w-full truncate rounded-clay-md px-3 py-3 text-left text-[13.5px] font-extrabold text-clay-dark hover:bg-clay-beige [touch-action:manipulation]"
                >
                  {s.title || "Percakapan baru"}
                </button>
              ))}
            </motion.div>
          </>,
          document.body
        )}
    </div>
  );
}
