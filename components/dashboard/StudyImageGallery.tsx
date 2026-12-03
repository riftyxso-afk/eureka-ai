"use client";

import { useState } from "react";
import { ExternalLink, Maximize2, X } from "lucide-react";
import type { StudyVisualImage } from "@/lib/study-images";

export default function StudyImageGallery({ images }: { images: StudyVisualImage[] }) {
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const [zoomed, setZoomed] = useState<StudyVisualImage | null>(null);

  const visible = images.filter((img) => img.url && !broken.has(img.url));
  if (!visible.length) return null;

  return (
    <section className="study-visual-gallery" aria-label="Ilustrasi dan gambar materi">
      <div className={`study-visual-grid${visible.length === 1 ? " is-single" : ""}`}>
        {visible.map((img) => (
          <figure key={img.url} className="study-visual-card">
            <button
              type="button"
              className={`study-visual-frame${loaded.has(img.url) ? " is-loaded" : ""}`}
              aria-label={`Perbesar gambar ${img.title}`}
              onClick={() => setZoomed(img)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={img.url}
                alt={img.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onLoad={() =>
                  setLoaded((prev) => {
                    if (prev.has(img.url)) return prev;
                    const next = new Set(prev);
                    next.add(img.url);
                    return next;
                  })
                }
                onError={() =>
                  setBroken((prev) => {
                    const next = new Set(prev);
                    next.add(img.url);
                    return next;
                  })
                }
              />
              <span className="study-visual-zoom-badge" aria-hidden="true">
                <Maximize2 size={13} />
              </span>
            </button>
            <figcaption className="study-visual-meta">
              <div className="study-visual-head">
                <strong>{img.title}</strong>
                {img.sourceUrl && (
                  <a
                    href={img.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`Buka sumber di ${img.credit || "Wikipedia"}`}
                  >
                    {img.credit || "Sumber"}
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                )}
              </div>
              {img.caption && <p>{img.caption}</p>}
            </figcaption>
          </figure>
        ))}
      </div>

      {zoomed && (
        <div
          className="study-visual-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={zoomed.title}
          onClick={() => setZoomed(null)}
        >
          <div className="study-visual-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <header>
              <strong>{zoomed.title}</strong>
              <button type="button" aria-label="Tutup gambar" onClick={() => setZoomed(null)}>
                <X size={18} />
              </button>
            </header>
            <div className="study-visual-lightbox-stage">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={zoomed.url} alt={zoomed.title} referrerPolicy="no-referrer" />
            </div>
            {(zoomed.caption || zoomed.sourceUrl) && (
              <footer>
                {zoomed.caption && <p>{zoomed.caption}</p>}
                {zoomed.sourceUrl && (
                  <a href={zoomed.sourceUrl} target="_blank" rel="noopener noreferrer">
                    Sumber: {zoomed.credit || "Wikipedia"} <ExternalLink size={12} aria-hidden="true" />
                  </a>
                )}
              </footer>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
