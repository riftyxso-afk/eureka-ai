"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Volume2, VolumeX } from "lucide-react";
import type { AuraClashElement, AuraMeterElement } from "@/types/aura-clash";
import "./aura-meter.css";

const MODULE_SRC = "/aura-clash-ui/meter/meter.js";
const SOUNDS_DIR = "/aura-clash-ui/sounds/";

let loaderPromise: Promise<void> | null = null;

function ensureAuraMeterLoaded(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (customElements.get("aura-meter")) return Promise.resolve();
  if (loaderPromise) return loaderPromise;

  loaderPromise = new Promise<void>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[type="module"][src="${MODULE_SRC}"]`
    );
    const waitDefined = () => {
      void customElements.whenDefined("aura-meter").then(() => resolve());
    };
    if (existing) {
      waitDefined();
      return;
    }
    const script = document.createElement("script");
    script.type = "module";
    script.src = MODULE_SRC;
    script.async = true;
    script.onload = waitDefined;
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });

  return loaderPromise;
}

const ELEMENTS: { id: AuraClashElement; label: string; dot: string }[] = [
  { id: "arcane", label: "Arcane", dot: "#9333ea" },
  { id: "thunder", label: "Thunder", dot: "#06b6d4" },
  { id: "solar", label: "Solar", dot: "#f43f5e" },
];

export interface AuraMeterProps {
  /** Progres 0–100. Saat berubah, <aura-meter> mengisi dengan efek LV.1 → LV.2 → LV.3 MAX. */
  value: number;
  /** Label screen-reader (default: "Progres pembuatan catatan"). */
  label?: string;
  /** Tampilkan kontrol elemen (Arcane / Thunder / Solar) & mute suara. */
  showControls?: boolean;
  /** Dipanggil setelah mencapai 100% dan efek LV.3 MAX sempat tampil. */
  onDone?: () => void;
  className?: string;
}

export default function AuraMeter({
  value,
  label = "Progres pembuatan catatan",
  showControls = true,
  onDone,
  className = "",
}: AuraMeterProps) {
  const meterRef = useRef<AuraMeterElement | null>(null);
  const doneCalledRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [element, setElement] = useState<AuraClashElement>("arcane");
  const [muted, setMuted] = useState(false);

  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));

  // Muat /aura-clash-ui/meter/meter.js via <script type="module"> dan sinkronkan tema + audio
  useEffect(() => {
    let alive = true;
    const syncTheme = () => {
      const isDark = document.documentElement.classList.contains("dark");
      window.AuraClash?.setTheme(isDark ? "dark" : "paper");
    };

    void ensureAuraMeterLoaded().then(() => {
      if (!alive) return;
      const runtime = window.AuraClash;
      if (runtime) {
        runtime.sounds(SOUNDS_DIR);
        syncTheme();
        runtime.setElement(element);
        runtime.setMotion(
          window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "twos" : "smooth"
        );
        runtime.muted = muted;
      }
      setReady(true);
    });

    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      alive = false;
      obs.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sinkronkan pilihan element & mute secara realtime
  useEffect(() => {
    if (!ready || !window.AuraClash) return;
    window.AuraClash.setElement(element);
  }, [ready, element]);

  useEffect(() => {
    if (!ready || !window.AuraClash) return;
    window.AuraClash.muted = muted;
  }, [ready, muted]);

  // Update properti .value pada custom element <aura-meter>
  useEffect(() => {
    const el = meterRef.current;
    if (!el || !ready) return;
    try {
      el.value = clamped;
    } catch {
      el.setAttribute("value", String(clamped));
    }
  }, [clamped, ready]);

  // Panggil onDone setelah mencapai 100% (beri jeda singkat agar efek LV.3 MAX terlihat)
  useEffect(() => {
    if (clamped < 100) {
      doneCalledRef.current = false;
      return;
    }
    if (!onDone || doneCalledRef.current) return;
    doneCalledRef.current = true;
    const timer = window.setTimeout(() => onDone(), 950);
    return () => window.clearTimeout(timer);
  }, [clamped, onDone]);

  const powerLevel = clamped >= 100 ? 3 : clamped >= 67 ? 2 : clamped >= 34 ? 1 : 0;

  return (
    <div className={`aura-meter-host${className ? ` ${className}` : ""}`}>
      <div className="aura-meter-stage">
        <aura-meter
          ref={meterRef}
          value="0"
          label={label}
          className="aura-meter-el"
        />
      </div>

      {showControls && (
        <div className="aura-meter-meta">
          <span className={`aura-meter-lvl is-lv-${powerLevel}`}>
            {powerLevel === 3
              ? "LV.3 MAX"
              : powerLevel === 2
                ? "LV.2 OVERCLOCK"
                : powerLevel === 1
                  ? "LV.1 IGNITE"
                  : "CHARGING"}
          </span>
          <div className="aura-meter-controls" role="group" aria-label="Efek Aura Clash">
            {ELEMENTS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="aura-meter-el-btn"
                aria-pressed={element === item.id}
                title={`Elemen ${item.label}`}
                onClick={() => setElement(item.id)}
              >
                <span style={{ backgroundColor: item.dot }} aria-hidden="true" />
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className="aura-meter-icon-btn"
              aria-pressed={muted}
              aria-label={muted ? "Aktifkan suara efek" : "Bisukan suara efek"}
              title={muted ? "Aktifkan suara efek" : "Bisukan suara efek"}
              onClick={() => setMuted((m) => !m)}
            >
              {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
            <button
              type="button"
              className="aura-meter-icon-btn"
              aria-label="Putar ulang efek aura"
              title="Putar ulang animasi efek"
              onClick={() => {
                try {
                  meterRef.current?.replay?.();
                } catch {
                  // abaikan
                }
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
