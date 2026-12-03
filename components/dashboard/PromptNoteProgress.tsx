"use client";
import Link from "next/link";
import { Check, Circle, ChevronDown } from "lucide-react";
import AuraMeter from "@/components/ui/AuraMeter";
import type { usePromptNoteJob } from "./usePromptNoteJob";
import styles from "./PromptNoteProgress.module.css";

export default function PromptNoteProgress({ generation }: { generation: ReturnType<typeof usePromptNoteJob> }) {
  const { job, steps, connection, cancelling, cancel, dismiss } = generation;
  if (!job) return null;
  const running = job.status === "running";
  const failed = job.status === "error";
  const percent = job.status === "done" ? 100 : Math.min(99, Math.max(0, Math.round(job.percent)));
  const topic = job.prompt.replace(/^Buat catatan tentang\s+/i, "").trim() || job.prompt;

  return <section className={styles.panel} aria-label="Progres pembuatan catatan">
    <header className={styles.header}>
      <img src="/icons/momo-192.png" alt="" width={36} height={36} />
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
        <AuraMeter
          value={job.jobId ? percent : 6}
          label="Progres pembuatan catatan"
          showControls
        />
      </div>
    )}
    {steps.length > 0 && <details className={styles.details}>
      <summary><ChevronDown size={15} aria-hidden="true" />Rincian proses</summary>
      <ol>{steps.map(step => <li key={step.id} className={step.isSubStep ? styles.chapter : undefined}>
        {step.status === "done" ? <Check size={15} aria-label="Selesai" /> : <Circle size={12} aria-label="Tahap terakhir" />}
        <div><b>{step.label}</b>{step.detail && <p>{step.detail}</p>}</div>
      </li>)}</ol>
    </details>}
    {connection && running && <p role="status">{connection}</p>}
    <footer className={styles.footer}>
      {running ? <><span>{job.jobId ? "Proses tetap berjalan jika halaman ditutup." : "Menunggu konfirmasi server."}</span>
        <button type="button" disabled={cancelling || !job.jobId} onClick={() => void cancel()}>{cancelling ? "Menghentikan…" : "Hentikan"}</button></>
        : <><button type="button" onClick={dismiss}>Kembali ke prompt</button>{job.noteId && <Link href={`/dashboard-v2/note/${encodeURIComponent(job.noteId)}`}>Buka catatan</Link>}</>}
    </footer>
  </section>;
}
