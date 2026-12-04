"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { loadWrapped, type Wrapped } from "@/lib/wrapped";
import WrappedStory from "@/components/dashboard/WrappedStory";
import "./wrapped.css";

export default function WrappedPage() {
  const [data,setData] = useState<Wrapped | null>(null);
  const [error,setError] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    loadWrapped(controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  },[attempt]);
  return data ? <WrappedStory data={data} /> : <main className="wr-shell"><section className="wr-status" role="status"><img alt="" width="100" src="/wrapped/read.webp"/><h1>{error ? "Wrapped belum bisa dimuat" : "Momo membuka catatan tahunmu…"}</h1>{error && <button onClick={()=>setAttempt(n=>n+1)}>Coba lagi</button>}<Link href="/dashboard-v2">Kembali ke Home</Link></section></main>;
}