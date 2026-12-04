"use client";
import { connectorCallSchema } from "@/lib/connectors/events";

import { useEffect, useRef, useState } from "react";
import MarkdownView from "@/components/asisten/MarkdownView";
import LoadingStatus from "@/components/ui/LoadingStatus";
import { apiFetch } from "@/lib/apiClient";
import { readSseData } from "@/lib/assistant/sse";
import type { StudyAgentEvent } from "@/lib/study-agent-events";
import type { StudySource } from "@/lib/study-sources-types";

export function useStudyAgent() {
  const [toolCalls,setToolCalls] = useState<import("@/lib/connectors/events").ConnectorCall[]>([]);
  const [video, setVideo] = useState<import("@/lib/study-video").StudyVideo | null>(null);
  const [images, setImages] = useState<import("@/lib/study-images").StudyVisualImage[]>([]);
  const [mindmap, setMindmap] = useState<import("@/lib/study-mindmap").StudyMapNode[] | null>(null);
  const [browserActivity, setBrowserActivity] = useState<import("@/lib/study-browser").BrowserActivity[]>([]);
  const [text, setText] = useState("");
  const [sources, setSources] = useState<StudySource[]>([]);
  const [status, setStatus] = useState<Extract<StudyAgentEvent, { type: "status" }> | null>(null);
  const [result, setResult] = useState<Extract<StudyAgentEvent, { type: "done" }> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function run(
    prompt: string,
    context: {
      connector?: string;
      sessionId?: string;
      noteId?: string;
      artifactId?: string;
      browser?: boolean;
      speedMode?: "fast" | "normal" | "deep";
      studyFocus?: import("@/lib/assistant/prepareStudyAttachment").StudyFocusMode;
      sourceText?: string;
      documentOptions?: import("@/lib/study-document-options").StudyDocumentOptions;
      activity?: import("@/lib/study-intent").StudyActivity;
      attachment?: import("@/lib/assistant/prepareStudyAttachment").StudyAttachment | null;
    } = {}
  ) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    setError("");
    setText("");
    setResult(null);
    setSources([]);
    setBrowserActivity([]);
    setMindmap(null);
    setVideo(null);
    setImages([]);
    setToolCalls([]);
    setStatus({ type: "status", stage: "thinking", label: "Menyiapkan ruang belajar…" });
    try {
      const response = await apiFetch("/api/study-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ prompt, ...context }),
        signal: request.signal,
      });
      if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Mode Belajar belum bisa dimulai.");
      }

      let done = false;
      let answer = "";
      let references: StudySource[] = [];
      let visuals: import("@/lib/study-images").StudyVisualImage[] = [];
      let clip: import("@/lib/study-video").StudyVideo | undefined;
      let completed: Extract<StudyAgentEvent,{type:"done"}> | undefined;
      for await (const data of readSseData(response.body)) {
        const event = JSON.parse(data) as StudyAgentEvent;
        if(event.type==="video"){clip=event.video;setVideo(clip);}
        if(event.type==="images"){visuals=event.images;setImages(visuals);}
        if(event.type==="mindmap")setMindmap(event.nodes);
        if(event.type==="browser")setBrowserActivity(previous=>[...previous.slice(-19),event.activity]);
        if(event.type==="tool_call"){const parsed=connectorCallSchema.safeParse(event.call);if(parsed.success)setToolCalls(previous=>[...previous.filter(c=>c.id!==parsed.data.id),parsed.data]);}
        if(event.type==="status")setStatus(event);
        if(event.type==="sources"){references=event.sources;setSources(event.sources);}
        if(event.type==="token"){answer+=event.text;setText(answer);}
        if(event.type==="reset"){answer="";setText("");}
        if(event.type==="error")throw new Error(event.message);
        if(event.type==="done"){completed=event;if(event.images?.length){visuals=event.images;setImages(visuals);}setResult(event);done=true;break;}
      }
      if (!done && !request.signal.aborted) throw new Error("Aliran respons terputus. Coba lagi untuk hasil lengkap.");
      return completed ? { ...completed, text: answer, sources: references, video: clip, images: visuals } : undefined;
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "Coba lagi.");
    } finally {
      if (active.current === request) {
        active.current = null;
        setBusy(false);
        setStatus(null);
      }
    }
  }

  function stop() {
    active.current?.abort();
    setError("Penyusunan dihentikan.");
  }
  return { run, stop, toolCalls, browserActivity, mindmap, video, images, text, sources, status, result, error, busy };
}

export default function StudyAgentResult({ agent }: { agent: ReturnType<typeof useStudyAgent> }) {
  if (!agent.busy && !agent.text && !agent.error) return null;
  return (
    <section className="dv2-study-result" aria-label="Hasil pekerjaan Mode Belajar">
      <div className="dv2-study-result-heading">
        <h2>{agent.result?.title || "Hasil belajar"}</h2>
        {agent.busy && <button type="button" onClick={agent.stop}>Hentikan</button>}
        {agent.result && <button type="button" onClick={async () => {
          const { downloadStudyDocx } = await import("@/lib/study-docx");
          downloadStudyDocx(agent.result!.title, agent.text, agent.sources);
        }}>Unduh DOCX</button>}
      </div>
      {agent.status && <LoadingStatus compact stage={agent.status.stage} detail={agent.status.label} />}
      {agent.text && (agent.busy ? <p className="dv2-study-stream-text">{agent.text}</p> : <MarkdownView content={agent.text} />)}
      {agent.error && <p className="dv2-error" role="alert">{agent.error}</p>}
      {agent.sources.length > 0 && <details className="dv2-study-result-sources">
        <summary>Sumber · {agent.sources.length}</summary>
        <ol>{agent.sources.map(source => <li key={source.url}>
          <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
          <small>{source.kind === "paper" ? "Preprint · " : ""}{source.byline}</small>
        </li>)}</ol>
      </details>}
    </section>
  );
}
