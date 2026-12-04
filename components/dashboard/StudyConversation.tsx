"use client";

import ConnectorCalls from "@/components/asisten/ConnectorCalls";
import { connectorForPrompt, isCanvaFollowUp } from "@/lib/connectors/intent";
import WebSources from "@/components/asisten/WebSources";
import StudyResponseTools from "./StudyResponseTools";
import StudyQuizSetup from "./StudyQuizSetup";
import StudyArtifactDialog from "./StudyArtifactDialog";
import StudyDocumentPreview from "./StudyDocumentPreview";
import StudyDocumentSetup from "./StudyDocumentSetup";
import { requestedStudyDocument, type StudyDocumentOptions } from "@/lib/study-document-options";
import { studyDocumentFiles, type StudyFile } from "@/lib/study-file-types";
import TrainingContribution from "./TrainingContribution";
import { toast } from "@/lib/toast";
import { isHierarchyRequest, parseStudyPracticeCommand, type StudyActivity } from "@/lib/study-intent";
import "./study-production.css";
import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BookOpen from "kubai-icons-react/icons/book-open";
import ChevronDown from "kubai-icons-react/icons/chevron-down";
import Download from "kubai-icons-react/icons/download";
import FolderOpen from "kubai-icons-react/icons/folder-open";
import Monitor from "kubai-icons-react/icons/monitor";
import Plus from "kubai-icons-react/icons/circle-plus";
import Globe from "kubai-icons-react/icons/globe";

import V2MobileSidebar from "@/components/dashboard/V2MobileSidebar";
import PageTutorial from "@/components/tutorial/PageTutorial";
import MessageBubble from "@/components/asisten/MessageBubble";
import ChatSidebar from "@/components/asisten/ChatSidebar";
import ImageGenerationOverlay from "@/components/note/ImageGenerationOverlay";
import { detectImageIntent } from "@/lib/assistant/imageIntent";
import ChatSkeleton from "@/components/asisten/ChatSkeleton";
import PromptBar from "@/components/asisten/reactbits/PromptBar";
import SpeechInput from "@/components/asisten/SpeechInput";
import ResearchStudio from "@/components/dashboard/ResearchStudio";
import "@/app/dashboard-v2/study-flows.css";
import "./research-studio.css";
import StudyActivities from "@/components/dashboard/StudyActivities";
import StudyVideoCards from "@/components/dashboard/StudyVideoCards";
import { useStudyAgent } from "@/components/dashboard/StudyAgentResult";
import { apiFetch } from "@/lib/apiClient";
import { getUserId } from "@/lib/identity";
import { Film, Layers, ListChecks, Paperclip, X } from "lucide-react";
import DocumentLogo from "@/components/ui/DocumentLogo";
import AiDisclaimer from "@/components/ui/AiDisclaimer";
import {
  clearStudyPending,
  readStudyPending,
  type StudyChatPending,
} from "@/lib/study-chat-pending";
import {
  defaultStudyPromptForAttachment,
  prepareStudyAttachment,
  STUDY_ACCEPT_ALL,
  type StudyAttachment,
  type StudyFocusMode,
} from "@/lib/assistant/prepareStudyAttachment";
import type { AssistantChatSession, AssistantChatMessage } from "@/lib/assistant/types";
import type { StudySource } from "@/lib/study-sources-types";
import type { SavedStudyResponse } from "@/lib/study-interaction";
import "./study-conversation.css";
import StudyBrowserPanel from "./StudyBrowserPanel";
import StudyFileCards from "./StudyFileCards";
import StudyBotAvatar from "./StudyBotAvatar";
import StudyMindmap from "./StudyMindmap";
import StudyImageGallery from "./StudyImageGallery";
import Network from "kubai-icons-react/icons/network";

import AiCallModal from "@/components/assistant/AiCallModal";
import { buildStudyCallContext, type StudyCallContext } from "@/lib/audio/studyCallContext";
import { studySourceVideos, type StudyVideo } from "@/lib/study-video";

const STUDY_PROMPT_COMMANDS = [
  { key: "study-quiz", name: "/kuis", label: "Buat kuis", description: "/kuis", aliases: ["/quiz"], icon: <ListChecks size={16} /> },
  { key: "study-cards", name: "/flashcard", label: "Buat flashcard", description: "/flashcard", aliases: ["/card", "/kartu"], icon: <Layers size={16} /> },
  { key: "study-document", name: "/dokumen", label: "Buat PDF / Word", description: "/dokumen", icon: <Download size={16} /> },
];

type Turn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: StudySource[];
  study?: SavedStudyResponse;
  video?: StudyVideo;
  images?: import("@/lib/study-images").StudyVisualImage[];
  attachmentName?: string | null;
};

function fromMessage(message: AssistantChatMessage): Turn {
  return {
    id: message.id, role: message.role, content: message.content, study: message.study,
    images: message.study?.images,
    sources: (message.webResults ?? []).map(item => ({
      title: item.title, url: item.url, excerpt: item.description, byline: item.domain, kind: "web",
    })),
  };
}

export default function StudyConversation({ sessionId, initialMessages, initialTitle }: { sessionId: string; initialTitle?: string; initialMessages?: AssistantChatMessage[] }) {
  const agent = useStudyAgent();
  const router = useRouter();
  const [sessions, setSessions] = useState<AssistantChatSession[]>([]);
  const [speedMode, setSpeedMode] = useState<"fast" | "normal" | "deep">("normal");
  const [attachment, setAttachment] = useState<StudyAttachment | null>(null);
  const [preparingAttachment, setPreparingAttachment] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [micError, setMicError] = useState("");
  useEffect(() => {
    if (agent.busy) return;
    const controller = new AbortController();
    apiFetch("/api/assistant/sessions?userId=" + encodeURIComponent(getUserId()), { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!controller.signal.aborted && data?.sessions) setSessions(data.sessions); }).catch(() => {});
    return () => controller.abort();
  }, [sessionId, agent.busy]);
  async function changeSession(id: string, newTitle?: string) {
    const response = await apiFetch("/api/assistant/sessions/" + encodeURIComponent(id) + (newTitle === undefined ? "?userId=" + encodeURIComponent(getUserId()) : ""), {
      method: newTitle === undefined ? "DELETE" : "PATCH",
      ...(newTitle === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: getUserId(), title: newTitle }) }),
    });
    if (!response.ok) { setError("Percakapan belum bisa diubah. Coba lagi."); return; }
    setSessions(previous => newTitle === undefined ? previous.filter(session => session.id !== id) : previous.map(session => session.id === id ? { ...session, title: newTitle } : session));
    if (id === sessionId) {
      if (newTitle === undefined) router.replace("/dashboard-v2?workspace=study");
      else setTitle(newTitle);
    }
  }
  const [browserEnabled, setBrowserEnabled] = useState(false);
  const [browserSelected, setBrowserSelected] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch("/api/study-agent", { signal: controller.signal }).then(response => response.ok ? response.json() : null).then(data => {
      if (!controller.signal.aborted) setBrowserEnabled(data?.browserEnabled === true);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  const [turns, setTurns] = useState<Turn[]>(initialMessages?.map(fromMessage) ?? []);
  const [title, setTitle] = useState(initialTitle || "Belajar bersama Momo");
  const [draft, setDraft] = useState("");
  const [quizSetup, setQuizSetup] = useState(false);
  const [documentSetup, setDocumentSetup] = useState<{ prompt?: string; defaults?: StudyDocumentOptions } | null>(null);
  const [documentPreview, setDocumentPreview] = useState<{ title: string; files: StudyFile[] } | null>(null);
  const [loaded, setLoaded] = useState(!!initialMessages);
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pending, setPending] = useState<StudyChatPending | null>(null);
  const [lastPrompt, setLastPrompt] = useState("");
  const [liveTurnId, setLiveTurnId] = useState<string | null>(null);
  const [lastNote, setLastNote] = useState<string | undefined>();
  const [lastSourceText, setLastSourceText] = useState<string | undefined>();
  const [lastActivity, setLastActivity] = useState<StudyActivity | undefined>();
  const [lastArtifactId, setLastArtifactId] = useState<string | undefined>();
  const lastSendOptions = useRef<{ attachment: StudyAttachment | null; focus?: StudyFocusMode; document?: StudyDocumentOptions }>({ attachment: null });
  const [noteId, setNoteId] = useState<string | undefined>();
  const [researchOpen, setResearchOpen] = useState(false);

  const [call, setCall] = useState<{ context: StudyCallContext; video: boolean; board: boolean } | null>(null);
  const [artifact, setArtifact] = useState<{ id?: string } | null>(null);
  const notifiedLearning=useRef(false);
  const autoStarted = useRef(false);
  const sending = useRef(false);
  const transcript = useRef<HTMLDivElement>(null);
  const followBottom = useRef(true);
  const scrollFrame = useRef<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        let messages = initialMessages;
        if (!messages) {
          const response = await apiFetch("/api/assistant/sessions/" + encodeURIComponent(sessionId) + "?userId=" + encodeURIComponent(getUserId()), { signal: controller.signal });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Percakapan belum bisa dimuat.");
          if (controller.signal.aborted) return;
          messages = data.messages;
          setTurns((messages ?? []).map(fromMessage));
          setTitle(data.session.title);
        }
        const previous = [...(messages ?? [])].reverse().find(message => message.role === "assistant" && message.study);
        if (previous?.study?.computerUse !== undefined) setBrowserSelected(previous.study.computerUse);
        const contextKey = "eureka:study-chat-note:" + sessionId + ":" + getUserId();
        const context = localStorage.getItem(contextKey);
        if (context) setNoteId(context);
        const saved = readStudyPending(sessionId);
        if (saved?.sessionId === sessionId && typeof saved.prompt === "string" && saved.prompt.trim()) {
          if (!messages?.some(message => message.role === "assistant")) {
            setPending(saved);
          } else {
            clearStudyPending();
          }
          if (saved.noteId) {
            setNoteId(saved.noteId);
            localStorage.setItem(contextKey, saved.noteId);
          }
        }
        setLoaded(true);
      } catch (cause) {
        if (!controller.signal.aborted) { setLoaded(false); setError(cause instanceof Error ? cause.message : "Coba lagi."); }
      }
    }
    void load();
    return () => controller.abort();
  }, [sessionId, initialMessages, loadAttempt]);

  const [imagePrompt, setImagePrompt] = useState<string | null>(null);

  async function handleFileSelect(selected: FileList | null) {
    const file = selected?.[0];
    if (!file || agent.busy || preparingAttachment) return;
    setPreparingAttachment(true);
    setError("");
    try {
      const prepared = await prepareStudyAttachment(file);
      setAttachment(prepared);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Lampiran belum dapat dibaca.");
    } finally {
      setPreparingAttachment(false);
    }
  }

  async function send(
    prompt: string,
    selectedNote = noteId,
    sourceText?: string,
    activity?: StudyActivity,
    artifactId?: string,
    connector?: string,
    sendAttachment?: StudyAttachment | null,
    overrideFocus?: StudyFocusMode,
    documentOptions?: StudyDocumentOptions
  ) {
    const activeAttachment = sendAttachment !== undefined ? sendAttachment : attachment;
    const text =
      prompt.trim() ||
      (activeAttachment ? defaultStudyPromptForAttachment(activeAttachment, overrideFocus ?? "understand") : "");
    if (!text || !loaded || sending.current) return;
    if (text.length > 6000) { setError("Tulis pesan maksimal 6.000 karakter."); return; }
    const practiceCommand = parseStudyPracticeCommand(text);
    if (practiceCommand) connector = undefined;
    const latest = turns.slice(-2).reverse().find(turn => turn.role === "assistant");
    if (!documentOptions && !practiceCommand && !connector && (connectorForPrompt(text) === "canva" || isCanvaFollowUp(text, latest?.study?.toolCalls))) connector = "canva";
    if (!documentOptions && !practiceCommand && !connector && !activeAttachment && !isHierarchyRequest(text) && detectImageIntent(text).isImageRequest) {
      setTurns(previous => [...previous, { id: crypto.randomUUID(), role: "user", content: text, sources: [] }]);
      setImagePrompt(text);
      return;
    }
    sending.current = true;
    const replyId = crypto.randomUUID();
    setLiveTurnId(replyId);
    setError("");
    setLastPrompt(text);
    setLastNote(selectedNote);
    setLastSourceText(sourceText);
    setLastActivity(activity);
    setLastArtifactId(artifactId);
    lastSendOptions.current = { attachment: activeAttachment, focus: overrideFocus, document: documentOptions };
    setPending(null);
    setAttachment(null);
    clearStudyPending();
    followBottom.current = true;
    setTurns(previous => previous.at(-1)?.role === "user" && previous.at(-1)?.content === text ? previous : [
      ...previous, {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
        sources: [],
        attachmentName: activeAttachment?.filename ?? null,
      },
    ]);
    try {
      const response = await agent.run(text, {
        connector,
        sessionId,
        noteId: selectedNote,
        browser: !practiceCommand && !connector && browserSelected,
        speedMode,
        studyFocus: overrideFocus,
        sourceText,
        documentOptions,
        activity,
        artifactId,
        attachment: activeAttachment ?? null,
      });
      if (response) {
        if(response.learningUpdated&&!notifiedLearning.current){notifiedLearning.current=true;toast.success("Personalisasi gaya belajar diperbarui",{description:"Sesuai izin akunmu. Ini tidak melatih bobot model."});}
        setTitle(response.title);
        setTurns(previous => [...previous, {
          id: replyId, role: "assistant", content: response.text, sources: response.sources, video: response.video, images: response.images,
          study: { toolCalls: response.toolCalls, title: response.title, document: response.document, artifactId: response.artifactId, browser: response.browser, computerUse: response.computerUse, files: response.files, fileErrors: response.fileErrors, images: response.images, interaction: response.interaction ?? { steps: [], suggestions: [] } },
        }]);
        if (response.artifactId) setArtifact({ id: response.artifactId });
        const files = studyDocumentFiles(response.files);
        if (files.length) setDocumentPreview({ title: response.title, files });
      }
    } finally {
      sending.current = false;
    }
  }

  useEffect(() => {
    if (!loaded || !pending || autoStarted.current) return;
    autoStarted.current = true;
    void send(
      pending.prompt,
      pending.noteId,
      undefined,
      undefined,
      undefined,
      pending.connector,
      pending.attachment ?? null,
      pending.studyFocus,
      pending.documentOptions
    );
    // A pending handoff is consumed once per mounted conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, pending]);

  useEffect(() => {
    if (!followBottom.current || !transcript.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      const el = transcript.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => { if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current); };
  }, [turns, agent.text, agent.status, agent.browserActivity]);

  useEffect(() => {
    const element = transcript.current;
    const content = element?.firstElementChild;
    if (!element || !content) return;
    const observer = new ResizeObserver(() => {
      if (followBottom.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  function message(turn: Turn): AssistantChatMessage {
    return {
      ...turn,
      sessionId,
      mentions: [],
      sources: [],
      model: "eureka-study",
      createdAt: "",
      study: turn.study,
      attachmentName: turn.attachmentName ?? null,
    };
  }

  async function openStudyCall(turn: Turn, index: number, video: boolean, board = false) {
    const callTitle = turn.study?.title || title;
    const artifactId = turn.study?.artifactId;
    let callTurns = turns;
    if (artifactId) {
      try {
        const query = new URLSearchParams({ sessionId, artifactId });
        const response = await apiFetch("/api/study-artifacts?" + query);
        if (!response.ok) throw new Error();
        const data = await response.json();
        const saved = data.artifacts.find((item: { id: string }) => item.id === artifactId);
        if (saved) callTurns = turns.map((item, position) => position === index ? { ...item, content: saved.content } : item);
      } catch {
        setError("Artefak belum bisa dimuat untuk panggilan. Coba lagi.");
        return;
      }
    }
    const context = buildStudyCallContext(callTitle, callTurns, index);
    if (context) setCall({ context, video, board });
  }

  const hasPracticeMaterial = Boolean(noteId || attachment || turns.some(turn =>
    turn.content.trim() && !parseStudyPracticeCommand(turn.content)
  ));
  const displayedTurns: Turn[] = agent.busy && liveTurnId && turns.at(-1)?.id !== liveTurnId ? [...turns, {
    id: liveTurnId, role: "assistant", content: agent.text, sources: agent.sources, video: agent.video ?? undefined, images: agent.images,
  }] : turns;

  return <div className="momo-session study-session flex h-dvh overflow-hidden bg-clay-beige p-0">

    <ChatSidebar sessions={sessions} activeId={sessionId} onNew={() => router.push("/dashboard-v2?workspace=study")} onSelect={() => {}} onRename={async (id, newTitle) => { await changeSession(id, newTitle); }} onDelete={async id => { await changeSession(id); }} />
    {artifact && <StudyArtifactDialog sessionId={sessionId} artifactId={artifact.id} onClose={() => setArtifact(null)} />}
    {documentPreview && <StudyDocumentPreview key={documentPreview.files[0].id} sessionId={sessionId} {...documentPreview} onClose={() => setDocumentPreview(null)} />}
    <main className="study-conversation">
    <header className="study-chat-header chat-session-header">
      <V2MobileSidebar sessions={sessions} />
      <Link href="/dashboard-v2?workspace=study" className="study-chat-brand"><BookOpen size={19} aria-hidden="true" /><span>Belajar</span></Link>
      <span className="study-chat-title">{title}</span>
      <button className="study-chat-new" type="button" disabled={agent.busy} aria-label="Buka artefak belajar" onClick={() => setArtifact({})}><FolderOpen size={19}/></button>
      <PageTutorial guideId="study-conversation" />
      <Link className="study-chat-new" href="/dashboard-v2?workspace=study" aria-label="Percakapan belajar baru"><Plus size={16} /></Link>
    </header>
    <div className="study-chat-transcript chat-session-messages" ref={transcript} onScroll={event => {
      const el = event.currentTarget;
      followBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    }}>
      <div className="study-chat-width">
        {loaded && <details className="study-chat-research" open={researchOpen} onToggle={event => setResearchOpen(event.currentTarget.open)}>
          <summary><FolderOpen size={18} aria-hidden="true" />Proyek riset bersama teman<ChevronDown size={16} aria-hidden="true" /></summary>
          {researchOpen && <div className="study-flow"><ResearchStudio sourcesEnabled /></div>}
        </details>}

        {!loaded && !error && <ChatSkeleton label="Memuat percakapan belajar…" />}
        {loaded && !turns.length && !agent.busy && <div className="study-chat-empty"><h1>Mau belajar atau membuat apa?</h1><p>Tanya konsep, kirim tautan YouTube, atau cari sumber belajar.</p></div>}
        {displayedTurns.map((turn, index) => {
          const latestRun = turn.id === liveTurnId;
          const live = agent.busy && latestRun;
          const files = turn.study?.files || [];
          const documents = studyDocumentFiles(files);
          const documentTurn = Boolean(turn.study?.document);
          const videos = turn.role === "assistant" && !documentTurn ? studySourceVideos(turn.sources, turn.video) : [];
          const videoCards = <StudyVideoCards videos={videos} clipId={turn.video?.id} />;
          return <Fragment key={turn.id}>
            {latestRun && agent.browserActivity.length > 0 && <StudyBrowserPanel activities={agent.browserActivity} busy={live} />}
            <article className={live ? "study-chat-turn study-chat-live" : "study-chat-turn"} aria-busy={live || undefined}>
              {turn.role === "assistant" && <ConnectorCalls calls={live ? agent.toolCalls : turn.study?.toolCalls} streaming={live} stage={agent.status?.stage} detail={live ? agent.status?.label : undefined}
                onCanvaPrompt={!agent.busy && turn.id === turns.at(-1)?.id
                  ? prompt => void send(prompt, noteId, undefined, undefined, undefined, "canva") : undefined} />}
              {videos.length === 1 && <div className="study-chat-extras study-chat-video-lead">{videoCards}</div>}
              {turn.role === "assistant" && !!(turn.images?.length || turn.study?.images?.length) && (
                <div className="study-chat-extras">
                  <StudyImageGallery images={turn.images ?? turn.study?.images ?? []} />
                </div>
              )}
              {(!live || turn.content) && <MessageBubble hideActivity message={message(turn)} isStreaming={live} videoEnabled={false} />}
              {videos.length > 1 && <div className="study-chat-extras">{videoCards}</div>}
              {live && agent.mindmap !== null && <div className="study-chat-extras"><StudyMindmap nodes={agent.mindmap} busy onExplore={() => {}} /></div>}
              {!live && turn.role === "assistant" && <div className="study-chat-extras">
                <StudyFileCards sessionId={sessionId} files={files.filter(file => !documents.includes(file))} errors={turn.study?.fileErrors || []} />
                {documents.length > 0 && <button type="button" className="study-artifact-link"
                  onClick={() => setDocumentPreview({ title: turn.study?.title || documents[0].name, files: documents })}>
                  <FolderOpen size={16} aria-hidden="true" /> Buka artefak dokumen
                </button>}
                {turn.study?.artifactId && <button type="button" className="study-artifact-link" disabled={agent.busy} onClick={() => setArtifact({ id: turn.study?.artifactId })}>
                  <FolderOpen size={16} aria-hidden="true" /> Buka artefak
                </button>}
                {!!turn.study?.interaction.mindmap?.length && <StudyMindmap nodes={turn.study.interaction.mindmap} disabled={agent.busy} onExplore={prompt => void send(prompt)} />}
                {turn.study && <StudyActivities storageKey={"eureka:study-checklist:" + getUserId() + ":" + sessionId + ":" + turn.content.slice(0, 70)} data={turn.study.interaction} disabled={agent.busy} onSend={prompt => void send(prompt)} />}
                {!documentTurn && !!turn.sources.length&&<WebSources results={turn.sources.map(source=>({url:source.url,title:source.title,description:source.excerpt,domain:new URL(source.url).hostname}))}/>}
                {!documentTurn && <TrainingContribution sessionId={sessionId} answer={turn.content}/>}
                {!documentTurn && <StudyResponseTools
                  title={turn.study?.title || title}
                  content={turn.content}
                  disabled={agent.busy}
                  onSend={(prompt, activity) => void send(prompt, noteId, turn.content, activity, turn.study?.artifactId)}
                  onArtifact={turn.study?.artifactId ? undefined : () => void send("Kembangkan jawaban ini menjadi artefak belajar yang terstruktur.", noteId, turn.content.slice(0, 60000), "artifact")}
                  onVoice={() => void openStudyCall(turn, index, false)}
                  onBoard={() => void openStudyCall(turn, index, false, true)}
                  onVideo={() => void openStudyCall(turn, index, true)}
                />}

              </div>}
            </article>
          </Fragment>;
        })}
        {!agent.busy && agent.browserActivity.length > 0 && turns.at(-1)?.id !== liveTurnId && <StudyBrowserPanel activities={agent.browserActivity} busy={false} />}
        {(agent.error || error) && <div className="study-chat-error" role="alert"><p>{error || agent.error}</p>
          {error && !loaded && <button type="button" onClick={() => { setError(""); setLoadAttempt(n => n + 1); }}>Muat ulang percakapan</button>}
          {lastPrompt && !agent.busy && <button type="button" onClick={() => void send(lastPrompt, lastNote, lastSourceText, lastActivity, lastArtifactId, undefined,
              lastSendOptions.current.attachment, lastSendOptions.current.focus, lastSendOptions.current.document)}>Coba lagi</button>}
        </div>}

      <ImageGenerationOverlay showPrompt={false} open={Boolean(imagePrompt)} prompt={imagePrompt ?? ""} history={turns.map(turn => ({ role: turn.role, content: turn.content }))} onClose={() => setImagePrompt(null)} />
      </div>
    </div>
    <footer className="study-chat-footer momo-session-composer">
      {!agent.busy && <div className="study-avatar-companion"><StudyBotAvatar prompt={lastPrompt || draft} response={turns.filter(turn => turn.role === "assistant").at(-1)?.content} error={!!(agent.error || error || turns.at(-1)?.study?.fileErrors?.length)} /></div>}
      {browserSelected && <div className="study-computer-controls"><div className="study-computer-chip"><Monitor color="#8253d4" size={17} aria-hidden="true" /><span>Computer Use</span><button type="button" disabled={agent.busy} aria-label="Nonaktifkan Computer Use" onClick={() => setBrowserSelected(false)}>×</button></div><PageTutorial guideId="computer-use" /></div>}
      {micError && <p className="study-chat-error" role="alert">{micError}</p>}
      {attachment && (
        <div className="study-attach-chip-row" aria-label="Lampiran siap dikirim">
          <span className="study-attach-chip">
            {attachment.kind === "image" ? (
              <img src={attachment.dataUrl} alt="" className="study-attach-chip-thumb" />
            ) : attachment.kind === "video" || attachment.kind === "audio" ? (
              <Film size={15} aria-hidden="true" />
            ) : (
              <DocumentLogo name={attachment.filename} />
            )}
            <span className="truncate" title={attachment.filename}>{attachment.filename}</span>
            <button type="button" disabled={agent.busy} aria-label="Hapus lampiran" onClick={() => setAttachment(null)}>
              <X size={13} />
            </button>
          </span>
        </div>
      )}
      {preparingAttachment && <p className="study-attach-status" role="status">Menyiapkan lampiran…</p>}
      <input
        ref={fileInputRef}
        type="file"
        accept={STUDY_ACCEPT_ALL}
        className="sr-only"
        aria-label="Lampirkan file, foto, atau video"
        onChange={event => { void handleFileSelect(event.target.files); event.target.value = ""; }}
      />
      <div className="eureka-prompt-wrap study-chat-composer">
        <PromptBar
          value={draft}
          onDraftChange={setDraft}
          busy={agent.busy}
          disabled={!loaded || preparingAttachment}
          hasExternalAttachment={Boolean(attachment)}
          placeholder={attachment ? "Tanyakan sesuatu tentang lampiran ini…" : "Tanya Momo atau ketik / untuk alat belajar…"}
          onAttach={() => fileInputRef.current?.click()}
          sources={[
            {
              key: "attach-media",
              name: "Lampirkan Foto / PDF / Video",
              description: "Foto soal, dokumen PDF/Word/PPT, atau video pendek",
              icon: <Paperclip size={16} />,
              attach: true,
            },
            { key: "computer-use", name: "Computer Use", description: browserEnabled ? browserSelected ? "Aktif · klik untuk menonaktifkan" : "Lihat AI bekerja secara langsung" : "Belum tersedia untuk akun ini", icon: <Monitor color="#8253d4" size={20} />, action: () => {
              if (agent.busy) return;
              if (!browserEnabled) { setError("Computer Use belum diaktifkan untuk akun ini."); return; }
              setBrowserSelected(previous => !previous);
            } },
            { key: "research", name: "Proyek riset", icon: <FolderOpen size={16} />, action: () => setResearchOpen(true) },
            { key: "video", name: "Cari video", icon: <Globe size={16} />, action: () => setDraft("Carikan video pembelajaran tentang ") },
            { key: "document", name: "Buat PDF / Word", icon: <Download size={16} />, action: () => setDocumentSetup({ prompt: draft.trim() }) },
            { key: "mindmap", name: "Peta konsep", icon: <Network size={16} />, action: () => setDraft("Buatkan mindmap interaktif tentang ") },
          ]}
          background="transparent" color="rgb(var(--clay-dark))" menuBackground="rgb(var(--clay-cream))" sparkColor="transparent" width={760} radius={18} maxRows={5} commands={STUDY_PROMPT_COMMANDS} slashAtStart defaultEffort="Seimbang"
          models={[]} efforts={["Kilat", "Seimbang", "Mendalam"]} onEffortChange={effort => setSpeedMode(effort === "Kilat" ? "fast" : effort === "Mendalam" ? "deep" : "normal")}
          onCommandSelect={command => {
            if (command.name === "/dokumen") {
              setDocumentSetup({ prompt: draft.replace(/^\/dokumen\s*/i, "").replace(/^\/\w*$/, "") });
              return true;
            }
            if (command.name !== "/kuis") return false;
            setQuizSetup(true);
            return true;
          }}
          onSend={(prompt, options) => {
            const command = parseStudyPracticeCommand(prompt);
            const defaults = !options.connector && !connectorForPrompt(prompt) ? requestedStudyDocument(prompt) : null;
            if (defaults) {
              setDocumentSetup({ prompt: prompt.replace(/^\/dokumen\s*/i, ""), defaults });
              return false;
            }
            if (!command && /^\/[\w-]*$/.test(prompt)) {
              setError("Pilih /kuis, /flashcard, atau /dokumen dari menu alat.");
              return false;
            }
            if (/^\/(?:kuis|quiz)$/i.test(prompt.trim())) {
              setQuizSetup(true);
              return false;
            }
            if (command && !command.topic && !hasPracticeMaterial) {
              setError("Tulis topik setelah perintah, misalnya /kuis 3 gerhana Matahari.");
              return false;
            }
            void send(prompt, noteId, undefined, undefined, undefined, options.connector);
          }} onStop={agent.stop}
          voiceSlot={<SpeechInput userId={getUserId()} disabled={!loaded || agent.busy} onText={text => setDraft(previous => (previous + " " + text).trim())} onError={setMicError} />}
        />
        {documentSetup && <StudyDocumentSetup {...documentSetup} hasMaterial={hasPracticeMaterial} onClose={() => setDocumentSetup(null)}
          onSubmit={(prompt, options) => {
            setDocumentSetup(null);
            setDraft("");
            void send(prompt, noteId, undefined, undefined, undefined, undefined, undefined, undefined, options);
          }} />}
        {quizSetup && <StudyQuizSetup needsTopic={!hasPracticeMaterial} onClose={() => setQuizSetup(false)}
          onSubmit={(count, topic) => {
            setQuizSetup(false);
            setDraft("");
            void send(`/kuis ${count}${topic ? ` ${topic}` : ""}`);
          }} />}
        <AiDisclaimer />
      </div>
    </footer>
  </main><AiCallModal open={call !== null} onClose={() => setCall(null)} chat studyContext={call?.context} initialVideo={call?.video} initialBoard={call?.board} /></div>;
}
