"use client";

import { useEffect, useRef, useState } from "react";
import type { AuraMeterElement } from "@/types/aura-clash";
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

export interface AuraMeterProps {
  /** Progres 0–100. Saat berubah, <aura-meter> mengisi dengan efek LV.1 → LV.2 → LV.3 MAX. */
  value: number;
  /** Label screen-reader (default: "Progres pembuatan catatan"). */
  label?: string;
  /** Dipanggil setelah mencapai 100% dan efek LV.3 MAX sempat tampil. */
  onDone?: () => void;
  className?: string;
}

export default function AuraMeter({
  value,
  label = "Progres pembuatan catatan",
  onDone,
  className = "",
}: AuraMeterProps) {
  const meterRef = useRef<AuraMeterElement | null>(null);
  const doneCalledRef = useRef(false);
  const [ready, setReady] = useState(false);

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
        runtime.setElement("arcane");
        runtime.setMotion(
          window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "twos" : "smooth"
        );
      }
      setReady(true);
    });

    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      alive = false;
      obs.disconnect();
    };
  }, []);

  // Update properti .value pada custom element <aura-meter> secara halus di frame berikutnya
  useEffect(() => {
    const el = meterRef.current;
    if (!el || !ready) return;
    const raf = window.requestAnimationFrame(() => {
      try {
        el.value = clamped;
      } catch {
        el.setAttribute("value", String(clamped));
      }
    });
    return () => window.cancelAnimationFrame(raf);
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
    </div>
  );
}
