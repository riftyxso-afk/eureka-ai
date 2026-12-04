"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Minus, Plus, X } from "lucide-react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { apiFetch } from "@/lib/apiClient";
import { STUDY_PDF, type StudyFile } from "@/lib/study-file-types";
import LoadingStatus from "@/components/ui/LoadingStatus";

async function fetchFile(sessionId: string, file: StudyFile, signal: AbortSignal, preview = false) {
  const response = await apiFetch("/api/study-files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, fileId: file.id, preview }),
    signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "File belum bisa dimuat. Coba lagi.");
  }
  return response;
}

type PageLink = { url: string; left: number; top: number; width: number; height: number };

export default function StudyDocumentPreview({ sessionId, files, title, onClose }: {
  sessionId: string;
  files: StudyFile[];
  title: string;
  onClose: () => void;
}) {
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [loadAttempt, retry] = useState(0);
  const [rendered, setRendered] = useState(0);
  const [pageInfo, setPageInfo] = useState<{ text: string; links: PageLink[] }>({ text: "", links: [] });
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const downloadController = useRef<AbortController | null>(null);
  const preview = files.find(file => file.mime === STUDY_PDF) ?? files[0];

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      downloadController.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!preview || (preview.mime !== STUDY_PDF && !preview.previewId)) return;
    const controller = new AbortController();
    let loadingTask: PDFDocumentLoadingTask | undefined;
    void (async () => {
      try {
        const response = await fetchFile(sessionId, preview, controller.signal, true);
        const data = new Uint8Array(await response.arrayBuffer());
        const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (controller.signal.aborted) return;
        GlobalWorkerOptions.workerSrc ||= new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
        loadingTask = getDocument({ data, useSystemFonts: true, enableXfa: false });
        const document = await loadingTask.promise;
        if (!controller.signal.aborted) setPdf(document);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Pratinjau belum dapat dibuka.");
      }
    })();
    return () => {
      controller.abort();
      void loadingTask?.destroy().catch(() => {});
    };
  }, [preview, sessionId, loadAttempt]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const target = canvas.current;
    let cancelled = false;
    let task: RenderTask | undefined;
    void (async () => {
      try {
        const current = await pdf.getPage(page);
        if (cancelled) return;
        const sheet = current.getViewport({ scale: 2.4 });
        target.width = Math.ceil(sheet.width);
        target.height = Math.ceil(sheet.height);
        task = current.render({ canvas: target, viewport: sheet, annotationMode: 0 });
        await task.promise;
        if (cancelled) return;
        setRendered(page);
        const [content, annotations] = await Promise.all([current.getTextContent(), current.getAnnotations()]);
        if (cancelled) return;
        const matrix = new DOMMatrix(sheet.transform);
        const links: PageLink[] = annotations.flatMap(annotation => {
          const rect = annotation.rect;
          if (typeof annotation.url !== "string" || !/^https?:\/\//i.test(annotation.url) ||
            !Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite)) return [];
          const first = matrix.transformPoint({ x: rect[0], y: rect[1] });
          const last = matrix.transformPoint({ x: rect[2], y: rect[3] });
          const { x: x1, y: y1 } = first;
          const { x: x2, y: y2 } = last;
          return [{ url: annotation.url, left: Math.min(x1, x2) / sheet.width * 100, top: Math.min(y1, y2) / sheet.height * 100,
            width: Math.abs(x2 - x1) / sheet.width * 100, height: Math.abs(y2 - y1) / sheet.height * 100 }];
        });
        setPageInfo({ text: content.items.map(item => "str" in item ? item.str : "").join(" "), links });
      } catch {
        if (!cancelled) setError("Halaman belum bisa ditampilkan.");
      }
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [page, pdf]);

  async function download(file: StudyFile) {
    if (downloadController.current) return;
    const controller = new AbortController();
    downloadController.current = controller;
    setDownloading(true);
    setDownloadError("");
    try {
      const response = await fetchFile(sessionId, file, controller.signal);
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch {
      if (!controller.signal.aborted) setDownloadError("Unduhan gagal. Coba lagi.");
    } finally {
      downloadController.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  }

  function goTo(number: number) {
    setPageInfo({ text: "", links: [] });
    setPage(number);
    viewport.current?.scrollTo({ top: 0, left: 0 });
  }

  const available = preview && (preview.mime === STUDY_PDF || Boolean(preview.previewId));
  return <dialog ref={dialog} className="study-artifact-dialog study-document-preview"
    aria-labelledby={headingId} onCancel={event => { event.preventDefault(); onClose(); }}>
    <header>
      <div><small>ARTEFAK DOKUMEN</small><h2 id={headingId} title={title}>{title}</h2></div>
      <button type="button" aria-label="Tutup artefak" onClick={onClose}><X size={20} /></button>
    </header>
    <div className="study-document-toolbar">
      {files.map(file => <button key={file.id} type="button" disabled={downloading} onClick={() => void download(file)}>
        <Download size={16} aria-hidden="true" /> Unduh {file.mime === STUDY_PDF ? "PDF" : "Word"}
      </button>)}
      {pdf && <div className="study-document-pagination" aria-label="Navigasi halaman">
        <button type="button" disabled={page <= 1} aria-label="Halaman sebelumnya" onClick={() => goTo(page - 1)}><ChevronLeft size={18} /></button>
        <span aria-live="polite">{page} / {pdf.numPages}</span>
        <button type="button" disabled={page >= pdf.numPages} aria-label="Halaman berikutnya" onClick={() => goTo(page + 1)}><ChevronRight size={18} /></button>
        <button type="button" disabled={zoom <= 100} aria-label="Perkecil halaman" onClick={() => setZoom(value => value - 25)}><Minus size={16} /></button>
        <button type="button" disabled={zoom >= 200} aria-label="Perbesar halaman" onClick={() => setZoom(value => value + 25)}><Plus size={16} /></button>
      </div>}
    </div>
    {downloadError && <p className="study-chat-error" role="alert">{downloadError}</p>}
    <div className="study-document-viewport" ref={viewport} aria-busy={!!available && !error && rendered !== page}>
      {!available && <p className="study-document-state">Pratinjau belum tersedia untuk file ini. Kamu bisa mengunduh dokumennya.</p>}
      {error && <div className="study-document-state" role="alert">
        <p>{error}</p>
        <button type="button" onClick={() => { setPdf(null); goTo(1); setRendered(0); setError(""); retry(value => value + 1); }}>Coba lagi</button>
      </div>}
      {available && !error && rendered !== page && <LoadingStatus compact stage="reading" detail="Memuat halaman dokumen…" />}
      {pdf && !error && <div className="study-document-sheet" style={{ width: zoom + "%", maxWidth: 760 * zoom / 100 }}
        hidden={rendered !== page}>
        <canvas ref={canvas} aria-hidden="true" />
        <p className="sr-only">{pageInfo.text}</p>
        {pageInfo.links.map((link, index) => <a key={index} href={link.url} target="_blank" rel="noopener noreferrer"
          aria-label={"Buka sumber " + new URL(link.url).hostname}
          style={{ left: link.left + "%", top: link.top + "%", width: link.width + "%", height: link.height + "%" }} />)}
      </div>}
    </div>
  </dialog>;
}
