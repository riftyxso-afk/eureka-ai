"use client";
import Link from "next/link";
import Image from "next/image";
import { Check, Circle, ChevronDown, LoaderCircle } from "lucide-react";
import { useSyncExternalStore } from "react";
import AuraMeter from "@/components/ui/AuraMeter";
import type { usePromptNoteJob } from "./usePromptNoteJob";
import styles from "./PromptNoteProgress.module.css";

const compactQuery = "(max-width: 640px), (prefers-reduced-motion: reduce)";
function subscribeCompact(callback: () => void) {
  const media = window.matchMedia(compactQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

export default function PromptNoteProgress({ generation }: { generation: ReturnType<typeof usePromptNoteJob> }) {
  const compact = useSyncExternalStore(subscribeCompact, () => window.matchMedia(compactQuery).matches, () => true);
  const { job, steps, connection, cancelling, cancel, dismiss } = generation;
  if (!job) return null;
  const running = job.status === "running";
  const failed = job.status === "error";
  const percent = job.status === "done" ? 100 : Math.min(99, Math.max(0, Math.round(job.percent)));
  const topic = job.prompt.replace(/^Buat catatan tentang\s+/i, "").trim() || job.prompt;

  return <section className={styles.panel} aria-label="Progres pembuatan catatan">
    <header className={styles.header}>
      <Image src="/icons/momo-192.png" alt="" width={36} height={36} />
      <div>
        <h2>{failed ? "Catatan belum berhasil dibuat" : running ? "Momo menyusun catatan" : "Catatan siap dibaca"}</h2>
        <p className={styles.topic} title={topic}>{topic}</p>
      </div>
    </header>
    {failed ? (
      <p role="alert" className={styles.error}>{job.error || "Coba buat catatan lagi."}</p>
    ) : (
      <div className={styles.status}>
        <div className={styles.line}>
          <span role="status">{job.message}</span>
          {job.jobId && <strong aria-hidden="true">{percent}%</strong>}
        </div>
        {compact ? <progress className={styles.compactMeter} max={100} value={job.jobId ? percent : undefined} aria-label="Progres pembuatan catatan" /> : <AuraMeter
          value={job.jobId ? percent : 0}
          label="Progres pembuatan catatan"
        />}
      </div>
    )}
    {steps.length > 0 && <details className={styles.details}>
      <summary><ChevronDown size={15} aria-hidden="true" />Rincian proses</summary>
      <ol>{steps.map(step => <li key={step.id} className={step.isSubStep ? styles.chapter : undefined}>
        {step.status === "done" || job.status === "done" ? <Check size={15} aria-label="Selesai" /> : running
          ? <LoaderCircle size={15} className={styles.spinner} aria-label="Sedang diproses" />
          : <Circle size={15} aria-label="Belum selesai" />}
        <div><b>{step.label}</b>{step.detail && <p>{step.detail}</p>}</div>
      </li>)}</ol>
    </details>}
    {connection && running && <p role="status">{connection}</p>}
    <footer className={styles.footer}>
      {running ? <><span>{job.jobId ? "Proses tetap berjalan jika halaman ditutup." : "Menunggu konfirmasi server."}</span>
        <button type="button" disabled={cancelling || !job.jobId} onClick={() => void cancel()}>{cancelling ? "Menghentikan…" : "Hentikan"}</button></>
        : <><button type="button" onClick={dismiss}>Kembali ke prompt</button>{job.noteId && <div className={styles.readyActions}>
          <Link href={`/dashboard-v2/note/${encodeURIComponent(job.noteId)}`}>Buka catatan</Link>
          <Link href={`/dashboard-v2/note/${encodeURIComponent(job.noteId)}/quiz`}>Buat kuis</Link>
        </div>}</>}
    </footer>
  </section>;
}
