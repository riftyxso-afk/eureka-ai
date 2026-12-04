"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import "./lala-avatar.css";

export default function LalaAvatar({ speakerLevel }: { speakerLevel?: () => number }) {
  const mouth = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const element = mouth.current;
    if (!element || !speakerLevel) return;
    const readSpeakerLevel = speakerLevel;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let openness = 0;
    let lastTime = 0;

    function closeMouth() {
      cancelAnimationFrame(frame);
      element?.style.removeProperty("transform");
      element?.style.removeProperty("opacity");
      openness = 0;
      lastTime = 0;
    }

    function animate(now: number) {
      const elapsed = lastTime ? Math.min(now - lastTime, 48) : 16;
      lastTime = now;
      const target = Math.min(1, Math.max(0, (readSpeakerLevel() - .025) * 3));
      const responseTime = target > openness ? 32 : 78;
      openness += (target - openness) * (1 - Math.exp(-elapsed / responseTime));
      if (element) {
        element.style.opacity = String(Math.min(1, openness * 2.7));
        element.style.transform = `translateX(-50%) scale(${1 - openness * .15}, ${.06 + openness * .94})`;
      }
      frame = requestAnimationFrame(animate);
    }

    function syncMotion() {
      closeMouth();
      if (!motion.matches) frame = requestAnimationFrame(animate);
    }

    syncMotion();
    motion.addEventListener("change", syncMotion);
    return () => {
      motion.removeEventListener("change", syncMotion);
      closeMouth();
    };
  }, [speakerLevel]);

  return <span className="lala-avatar" aria-hidden="true">
    <Image src="/brand/lala-avatar.webp" alt="" width={52} height={52} unoptimized draggable={false} />
    <span className="lala-avatar-mouth" ref={mouth} />
  </span>;
}
