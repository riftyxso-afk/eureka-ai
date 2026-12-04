"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Gift, Snowflake } from "lucide-react";
import { christmasActive, christmasChanged, christmasDay, christmasPreview, christmasSnapshot, readChristmas, recordChristmasReturn, selectChristmasNote, updateChristmas } from "@/lib/christmas-mission";
import "./christmas-mission.css";

function subscribe(callback: () => void) {
  window.addEventListener(christmasChanged, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(christmasChanged, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useChristmas() {
  const data = useSyncExternalStore(subscribe, christmasSnapshot, () => "{}");
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const interval = setInterval(tick, 15_000);
    window.addEventListener("focus", tick);
    return () => { clearInterval(interval); window.removeEventListener("focus", tick); };
  }, []);
  const mission = readChristmas(data);
  return { active: now > 0 && christmasActive(now), visible: now > 0 && christmasActive(now) && !mission.hidden, mission, now };
}

export function SantaMomo() {
  return <div className="christmas-momo" role="img" aria-label="Momo dengan topi Santa dan syal violet">
    <Image src="/icons/momo-192.png" alt="" width={86} height={86} priority />
    <span className="christmas-hat" aria-hidden="true"><i /><b /></span>
    <span className="christmas-scarf" aria-hidden="true" />
  </div>;
}

export function ChristmasSnow({ paused }: { paused: boolean }) {
  return <span className="christmas-snow" data-paused={paused} aria-hidden="true">
    {[0, 1, 2, 3, 4, 5].map(index => <i key={index} />)}
  </span>;
}

export function ChristmasSettings() {
  const { active, mission } = useChristmas();
  if (!active && !mission.completed) return null;
  return <div className="christmas-settings">
    {active && <label><input type="checkbox" checked={!mission.hidden} onChange={event => updateChristmas({ hidden: !event.target.checked })} /> Tampilkan tema Natal</label>}
    {mission.completed && <p><Gift size={16} aria-hidden="true" /> Badge Teman Belajar Momo Santa</p>}
  </div>;
}

export default function ChristmasMission({ notes, onCreate }: {
  notes: { id: string; title?: string }[];
  onCreate: () => void;
}) {
  const { visible, mission, now } = useChristmas();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [includeTopic, setIncludeTopic] = useState(false);
  const [message, setMessage] = useState("");
  const heading = useId();
  if (!visible) return null;
  const expanded = open || !mission.dismissed;
  const waiting = !christmasPreview && Boolean(mission.quizDay && mission.quizDay === christmasDay(new Date(now)));
  const notePath = mission.noteId ? "/dashboard-v2/note/" + encodeURIComponent(mission.noteId) : "";
  const selected = notes.find(note => note.id === selection);

  async function shareCard() {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const art = canvas.getContext("2d");
    if (!art) return;
    art.fillStyle = "#27183f";
    art.fillRect(0, 0, 1080, 1350);
    art.fillStyle = "#e9d6ff";
    art.font = "600 48px system-ui";
    art.fillText("eureka!  ·  Natal 2026", 86, 160);
    const momo = new window.Image();
    momo.src = "/icons/momo-512.png";
    try {
      await momo.decode();
      art.drawImage(momo, 85, 224, 216, 216);
      art.fillStyle = "#d74964";
      art.beginPath();
      art.ellipse(188, 253, 108, 48, -.16, Math.PI, 2 * Math.PI);
      art.fill();
      art.fillStyle = "#fffaf8";
      art.fillRect(85, 246, 206, 17);
    } catch { /* The typography still makes a complete share card. */ }
    art.fillStyle = "#fff";
    art.font = "bold 82px system-ui";
    art.fillText("Teman Belajar", 86, 570);
    art.fillText("Momo Santa", 86, 680);
    art.font = "48px system-ui";
    art.fillText("Catatan · Kuis · Flashcard", 86, 860);
    if (includeTopic && mission.title) {
      art.font = "36px system-ui";
      art.fillText(mission.title.slice(0, 100), 86, 955, 900);
    }
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) { setMessage("Kartu belum bisa dibuat."); return; }
    const file = new File([blob], "natal-eureka.png", { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "Misi Natal Eureka" }); return; }
      catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Kartu siap diunduh.");
  }

  if (!expanded) return <button className="christmas-open" type="button" onClick={() => setOpen(true)}><Gift size={17} /> Misi Natal</button>;
  return <section className="christmas-card" aria-labelledby={heading}>
    <div className="christmas-heading">
      <span className="christmas-emblem"><Snowflake size={21} aria-hidden="true" /></span>
      <div><h2 id={heading}>Belajar bareng Momo Santa</h2>
        <p>{mission.completed ? "Badge Teman Belajar Momo Santa sudah kamu raih." : mission.noteId ? mission.title || "Lanjutkan dengan catatan pilihanmu." : "Pilih satu topik, lalu kuasai lewat catatan, kuis, dan flashcard."}</p></div>
      <button type="button" className="christmas-dismiss" onClick={() => { updateChristmas({ dismissed: true }); setOpen(false); }}>
        {mission.noteId ? "Tutup" : "Nanti saja"}
      </button>
    </div>
    <ol>{["Siapkan catatan", "Kerjakan kuis", "Ulangi dengan flashcard"].map((label, index) => {
      const done = [Boolean(mission.noteId), Boolean(mission.quizDay), Boolean(mission.completed)][index];
      return <li key={label} data-done={done}><span aria-label={done ? "Selesai" : undefined}>{done ? <Check size={14} /> : index + 1}</span>{label}</li>;
    })}</ol>
    {!mission.noteId ? <div className="christmas-actions">
      <button type="button" className="christmas-primary" onClick={onCreate}>Buat catatan</button>
      {!!notes.length && <><select aria-label="Pilih catatan tersimpan" value={selection} onChange={event => setSelection(event.target.value)}>
        <option value="">Pakai catatan tersimpan…</option>{notes.map(note => <option key={note.id} value={note.id}>{note.title || "Tanpa judul"}</option>)}
      </select><button type="button" disabled={!selected} onClick={() => selected && selectChristmasNote(selected.id, selected.title)}>Pakai catatan</button></>}
    </div> : mission.completed ? <div className="christmas-actions">
      <button type="button" className="christmas-primary" aria-expanded={shareOpen} onClick={() => setShareOpen(!shareOpen)}>Bagikan rekap</button>
      {shareOpen && <><label><input type="checkbox" checked={includeTopic} onChange={event => setIncludeTopic(event.target.checked)} /> Sertakan topik</label><button type="button" onClick={() => void shareCard()}>Bagikan atau unduh gambar</button></>}
      {message && <small role="status">{message}</small>}
    </div> : <div className="christmas-actions">
      {!mission.quizDay ? <Link className="christmas-primary" href={notePath + "/quiz"}>Lanjut ke kuis</Link>
        : waiting ? <p role="status">Kembali besok untuk membuka sesi flashcard.</p>
        : <Link className="christmas-primary" href={notePath + "/flashcards"} onClick={recordChristmasReturn}>Ulangi dengan flashcard</Link>}
    </div>}
  </section>;
}
