"use client";

import { useEffect, useId, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { STUDY_DOCUMENT_KINDS, studyDocumentKinds, type StudyDocumentOptions } from "@/lib/study-document-options";
import "./study-document.css";

export default function StudyDocumentSetup({ prompt, defaults, hasMaterial, onClose, onSubmit }: {
  prompt?: string;
  defaults?: StudyDocumentOptions;
  hasMaterial?: boolean;
  onClose: () => void;
  onSubmit: (prompt: string, options: StudyDocumentOptions) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [topic, setTopic] = useState(prompt ?? "");
  const [kind, setKind] = useState<StudyDocumentOptions["kind"]>(defaults?.kind === "bebas" ? "kajian" : defaults?.kind ?? "kajian");
  const [format, setFormat] = useState<StudyDocumentOptions["format"]>(defaults?.format || "pdf");
  const bareRequest = /^(?:tolong |mohon )?(?:(?:buat(?:kan)?|bikin(?:kan)?|susun(?:kan)?|mau|minta)\s+)?(?:(?:saya|aku|dokumen|file|format|dan|pdf|word|docx|kajian|makalah|laporan|ringkasan|modul|belajar)\b[\s/\-]*)+[.!?]*$/i;
  const instruction = bareRequest.test(topic.trim()) ? "" : topic.trim();
  const ready = Boolean(instruction || hasMaterial);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog className="study-document-setup" ref={dialog} aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <form onSubmit={event => {
      event.preventDefault();
      if (ready) onSubmit(instruction || "Buat dokumen dari materi yang sedang dibahas.", { kind, format });
    }}>
      <h2 id={headingId}><FileText size={20} aria-hidden="true" /> Buat dokumen</h2>
      <label>Topik atau arahan
        <textarea value={topic} onChange={event => setTopic(event.target.value)} maxLength={6000}
          placeholder={hasMaterial ? "Gunakan materi yang sedang dibahas" : "Misalnya, dampak energi surya di Indonesia"}
          rows={3} required={!hasMaterial} />
      </label>
      <label>Jenis dokumen
        <select value={kind} onChange={event => setKind(event.target.value as StudyDocumentOptions["kind"])}>
          {STUDY_DOCUMENT_KINDS.map(value => <option key={value} value={value}>{studyDocumentKinds[value].label}</option>)}
        </select>
      </label>
      <p className="study-document-kind-hint">{studyDocumentKinds[kind].description}</p>
      <label>Format file
        <select value={format} onChange={event => setFormat(event.target.value as StudyDocumentOptions["format"])}>
          <option value="pdf">PDF</option><option value="docx">Word (.docx)</option><option value="both">PDF dan Word</option>
        </select>
      </label>
      <footer>
        <button type="button" onClick={onClose}>Batal</button>
        <button type="submit" disabled={!ready}>Buat dokumen</button>
      </footer>
    </form>
  </dialog>;
}
