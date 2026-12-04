"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";
import "./lala-avatar.css";

export default function LalaAvatar({ speakerLevel }: { speakerLevel?: () => number }) {
  const portrait = useRef<HTMLSpanElement>(null);
  const mouth = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!portrait.current || !mouth.current || !speakerLevel) return;
    const face = portrait.current;
    const lips = mouth.current;
    const readLevel = speakerLevel;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let openness = 0;
    let nod = 0;
    let lastTime = 0;

    function animate(now: number) {
      const elapsed = lastTime ? Math.min(now - lastTime, 48) : 16;
      lastTime = now;
      const target = Math.min(1, Math.max(0, (readLevel() - .025) * 2.6));
      openness += (target - openness) * (1 - Math.exp(-elapsed / (target > openness ? 46 : 92)));
      nod += (openness - nod) * (1 - Math.exp(-elapsed / 185));

      const sway = Math.sin(now / 430) * nod;
      face.style.transform = `translate3d(${sway * 1.05}%, ${nod * 1.25}%, 0) rotate(${sway * 3}deg) scale(1.045)`;
      lips.style.transform = `scale(${1 - openness * .08}, ${.08 + openness * .92})`;
      lips.style.opacity = String(Math.min(1, openness * 3.5));
      frame = requestAnimationFrame(animate);
    }

    function syncMotion() {
      cancelAnimationFrame(frame);
      face.style.removeProperty("transform");
      lips.style.removeProperty("transform");
      lips.style.removeProperty("opacity");
      openness = 0;
      nod = 0;
      lastTime = 0;
      if (!motion.matches) frame = requestAnimationFrame(animate);
    }

    syncMotion();
    motion.addEventListener("change", syncMotion);
    return () => {
      motion.removeEventListener("change", syncMotion);
      cancelAnimationFrame(frame);
      face.style.removeProperty("transform");
      lips.style.removeProperty("transform");
      lips.style.removeProperty("opacity");
    };
  }, [speakerLevel]);

  return <span className="lala-avatar" data-speaking={Boolean(speakerLevel)} aria-hidden="true">
    <span className="lala-avatar-face" ref={portrait}>
      <Image src="/brand/lala-avatar.webp" alt="" width={52} height={52} unoptimized draggable={false} />
      <span className="lala-avatar-mouth" ref={mouth} />
    </span>
  </span>;
}
