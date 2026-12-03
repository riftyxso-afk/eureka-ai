"use client";

import ConnectorCalls from "@/components/asisten/ConnectorCalls";
import { connectorForPrompt, isCanvaFollowUp } from "@/lib/connectors/intent";
import WebSources from "@/components/asisten/WebSources";
import StudyResponseTools from "./StudyResponseTools";
import StudyArtifactDialog from "./StudyArtifactDialog";
import TrainingContribution from "./TrainingContribution";
import { toast } from "@/lib/toast";
import { isHierarchyRequest, type StudyActivity } from "@/lib/study-intent";
import "./study-production.css";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  CornerDownRight,
  Download,
  FileText,
  Film,
  FolderOpen,
  Globe,
  Headphones,
  History,
  Layers,
  ListChecks,
  Monitor,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pin,
  Plus,
  Presentation,
  Sparkles,
  Trash2,
  Video,
  X,
} from "lucide-react";

import V2MobileSidebar from "@/components/dashboard/V2MobileSidebar";
import PageTutorial from "@/components/tutorial/PageTutorial";
import MessageBubble from "@/components/asisten/MessageBubble";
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
import type { StudyVisualImage } from "@/lib/study-images";
import "./study-conversation.css";
import StudyBrowserPanel from "./StudyBrowserPanel";
import StudyFileCards from "./StudyFileCards";
import StudyMindmap from "./StudyMindmap";
import StudyImageGallery from "./StudyImageGallery";

import AiCallModal from "@/components/assistant/AiCallModal";
import { buildStudyCallContext, type StudyCallContext } from "@/lib/audio/studyCallContext";
import { studySourceVideos, type StudyVideo } from "@/lib/study-video";

type Turn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources: StudySource[];
  study?: SavedStudyResponse;
  video?: StudyVideo;
  images?: StudyVisualImage[];
  attachmentName?: string | null;
};

type StudioOutputItem = {
  id: string;
  turnId: string;
  kind: "mindmap" | "artifact" | "quiz" | "file" | "video";
  title: string;
  meta: string;
  artifactId?: string;
};

function safeHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function fromMessage(message: AssistantChatMessage): Turn {
  return {
    id: message.id,
    role: message.role,
    content: message.content,
    study: message.study,
    images: message.study?.images,
    sources: (message.webResults ?? []).map((item) => ({
      title: item.title,
      url: item.url,
      excerpt: item.description,
      byline: item.domain,
      kind: "web",
    })),
  };
}

export default function StudyConversation({
  sessionId,
  initialMessages,
  initialTitle,
}: {
  sessionId: string;
  initialTitle?: string;
  initialMessages?: AssistantChatMessage[];
}) {
  const agent = useStudyAgent();
  const router = useRouter();
  const [sessions, setSessions] = useState<AssistantChatSession[]>([]);
  const [speedMode, setSpeedMode] = useState<"fast" | "normal" | "deep">("normal");
  const [attachment, setAttachment] = useState<StudyAttachment | null>(null);
  const [preparingAttachment, setPreparingAttachment] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [micError, setMicError] = useState("");

  // 3-pane Notebook Studio UI state
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"sources" | "chat" | "studio">("chat");
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  // Fast Research di panel Sumber kiri (ala NotebookLM)
  const [researchQuery, setResearchQuery] = useState("");
  const [researchKind, setResearchKind] = useState<"web" | "video" | "paper">("web");
  const [researchDepth, setResearchDepth] = useState<"fast" | "deep">("fast");
  const [researching, setResearching] = useState(false);
  const [manualSources, setManualSources] = useState<StudySource[]>([]);
  const [uncheckedUrls, setUncheckedUrls] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (agent.busy) return;
    const controller = new AbortController();
    apiFetch("/api/assistant/sessions?userId=" + encodeURIComponent(getUserId()), {
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && data?.sessions) setSessions(data.sessions);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [sessionId, agent.busy]);

  async function changeSession(id: string, newTitle?: string) {
    const response = await apiFetch(
      "/api/assistant/sessions/" +
        encodeURIComponent(id) +
        (newTitle === undefined ? "?userId=" + encodeURIComponent(getUserId()) : ""),
      {
        method: newTitle === undefined ? "DELETE" : "PATCH",
        ...(newTitle === undefined
          ? {}
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ userId: getUserId(), title: newTitle }),
            }),
      }
    );
    if (!response.ok) {
      setError("Percakapan belum bisa diubah. Coba lagi.");
      return;
    }
    setSessions((previous) =>
      newTitle === undefined
        ? previous.filter((session) => session.id !== id)
        : previous.map((session) =>
            session.id === id ? { ...session, title: newTitle } : session
          )
    );
    if (id === sessionId) {
      if (newTitle === undefined) router.replace("/dashboard-v2?workspace=study");
      else setTitle(newTitle);
    }
  }

  const [browserEnabled, setBrowserEnabled] = useState(false);
  const [browserSelected, setBrowserSelected] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch("/api/study-agent", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!controller.signal.aborted) setBrowserEnabled(data?.browserEnabled === true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const [turns, setTurns] = useState<Turn[]>(initialMessages?.map(fromMessage) ?? []);
  const [title, setTitle] = useState(initialTitle || "Notebook Belajar");
  const [draft, setDraft] = useState("");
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
  const [noteId, setNoteId] = useState<string | undefined>();
  const [researchOpen, setResearchOpen] = useState(false);

  const [call, setCall] = useState<{ context: StudyCallContext; video: boolean } | null>(null);
  const [artifact, setArtifact] = useState<{ id?: string } | null>(null);
  const notifiedLearning = useRef(false);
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
          const response = await apiFetch(
            "/api/assistant/sessions/" +
              encodeURIComponent(sessionId) +
              "?userId=" +
              encodeURIComponent(getUserId()),
            { signal: controller.signal }
          );
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Percakapan belum bisa dimuat.");
          if (controller.signal.aborted) return;
          messages = data.messages;
          setTurns((messages ?? []).map(fromMessage));
          setTitle(data.session.title || "Notebook Belajar");
        }
        const previous = [...(messages ?? [])]
          .reverse()
          .find((message) => message.role === "assistant" && message.study);
        if (previous?.study?.computerUse !== undefined)
          setBrowserSelected(previous.study.computerUse);
        const contextKey = "eureka:study-chat-note:" + sessionId + ":" + getUserId();
        const context = localStorage.getItem(contextKey);
        if (context) setNoteId(context);
        const saved = readStudyPending(sessionId);
        if (saved?.sessionId === sessionId && typeof saved.prompt === "string" && saved.prompt.trim()) {
          if (!messages?.some((message) => message.role === "assistant")) {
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
        if (!controller.signal.aborted) {
          setLoaded(false);
          setError(cause instanceof Error ? cause.message : "Coba lagi.");
        }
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
      setMobilePane("chat");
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
    overrideFocus?: StudyFocusMode
  ) {
    const activeAttachment = sendAttachment !== undefined ? sendAttachment : attachment;
    const text =
      prompt.trim() ||
      (activeAttachment
        ? defaultStudyPromptForAttachment(activeAttachment, overrideFocus ?? "understand")
        : "");
    if (!text || !loaded || sending.current) return;
    if (text.length > 6000) {
      setError("Tulis pesan maksimal 6.000 karakter.");
      return;
    }
    const latest = turns.slice(-2).reverse().find((turn) => turn.role === "assistant");
    if (
      !connector &&
      (connectorForPrompt(text) === "canva" ||
        isCanvaFollowUp(text, latest?.study?.toolCalls))
    )
      connector = "canva";
    if (
      !connector &&
      !activeAttachment &&
      !isHierarchyRequest(text) &&
      detectImageIntent(text).isImageRequest
    ) {
      setTurns((previous) => [
        ...previous,
        { id: crypto.randomUUID(), role: "user", content: text, sources: [] },
      ]);
      setImagePrompt(text);
      return;
    }
    setMobilePane("chat");
    sending.current = true;
    const replyId = crypto.randomUUID();
    setLiveTurnId(replyId);
    setError("");
    setLastPrompt(text);
    setLastNote(selectedNote);
    setLastSourceText(sourceText);
    setLastActivity(activity);
    setLastArtifactId(artifactId);
    setPending(null);
    setAttachment(null);
    clearStudyPending();
    followBottom.current = true;
    setTurns((previous) =>
      previous.at(-1)?.role === "user" && previous.at(-1)?.content === text
        ? previous
        : [
            ...previous,
            {
              id: crypto.randomUUID(),
              role: "user",
              content: text,
              sources: [],
              attachmentName: activeAttachment?.filename ?? null,
            },
          ]
    );
    try {
      const response = await agent.run(text, {
        connector,
        sessionId,
        noteId: selectedNote,
        browser: !connector && browserSelected,
        speedMode,
        studyFocus: overrideFocus,
        sourceText,
        activity,
        artifactId,
        attachment: activeAttachment ?? null,
      });
      if (response) {
        if (response.learningUpdated && !notifiedLearning.current) {
          notifiedLearning.current = true;
          toast.success("Personalisasi gaya belajar diperbarui", {
            description: "Sesuai izin akunmu. Ini tidak melatih bobot model.",
          });
        }
        setTitle(response.title);
        setTurns((previous) => [
          ...previous,
          {
            id: replyId,
            role: "assistant",
            content: response.text,
            sources: response.sources,
            video: response.video,
            images: response.images,
            study: {
              toolCalls: response.toolCalls,
              title: response.title,
              document: response.document,
              artifactId: response.artifactId,
              browser: response.browser,
              computerUse: response.computerUse,
              files: response.files,
              fileErrors: response.fileErrors,
              images: response.images,
              interaction: response.interaction ?? { steps: [], suggestions: [] },
            },
          },
        ]);
        if (response.artifactId) setArtifact({ id: response.artifactId });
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
      pending.studyFocus
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, pending]);

  useEffect(() => {
    if (!followBottom.current || !transcript.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      const el = transcript.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => {
      if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    };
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

  async function openStudyCall(turn: Turn, index: number, video: boolean) {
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
        if (saved)
          callTurns = turns.map((item, position) =>
            position === index ? { ...item, content: saved.content } : item
          );
      } catch {
        setError("Artefak belum bisa dimuat untuk panggilan. Coba lagi.");
        return;
      }
    }
    const context = buildStudyCallContext(callTitle, callTurns, index);
    if (context) setCall({ context, video });
  }

  const displayedTurns: Turn[] =
    agent.busy && liveTurnId && turns.at(-1)?.id !== liveTurnId
      ? [
          ...turns,
          {
            id: liveTurnId,
            role: "assistant",
            content: agent.text,
            sources: agent.sources,
            video: agent.video ?? undefined,
            images: agent.images,
          },
        ]
      : turns;

  // Kumpulkan semua sumber unik (manual Fast Research + web/video dari percakapan)
  const collectedSources = useMemo(() => {
    const seen = new Set<string>();
    const list: StudySource[] = [];
    for (const s of manualSources) {
      const key = s.url.split("#")[0].toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(s);
    }
    for (const t of displayedTurns) {
      for (const s of t.sources) {
        const key = s.url.split("#")[0].toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(s);
      }
    }
    return list;
  }, [manualSources, displayedTurns]);

  const selectedWebSources = useMemo(
    () => collectedSources.filter((s) => !uncheckedUrls.has(s.url)),
    [collectedSources, uncheckedUrls]
  );

  const attachedFilesInSession = useMemo(
    () =>
      turns
        .map((t) => t.attachmentName)
        .filter((name): name is string => Boolean(name)),
    [turns]
  );

  const totalSourceCount =
    selectedWebSources.length +
    attachedFilesInSession.length +
    (noteId ? 1 : 0);

  async function runFastResearch(event?: React.FormEvent) {
    event?.preventDefault();
    const q = researchQuery.trim();
    if (q.length < 2 || researching) return;
    setResearching(true);
    setError("");
    try {
      const res = await apiFetch("/api/study-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "research",
          query: q,
          kind: researchKind,
          depth: researchDepth,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Pencarian sumber belum berhasil.");
      const found: StudySource[] = Array.isArray(data?.sources) ? data.sources : [];
      if (!found.length) {
        toast.info("Belum menemukan sumber yang cocok. Coba kata kunci lebih spesifik.");
        return;
      }
      setManualSources((prev) => {
        const map = new Map<string, StudySource>();
        for (const s of [...found, ...prev]) map.set(s.url.split("#")[0].toLowerCase(), s);
        return [...map.values()].slice(0, 18);
      });
      toast.success(`${found.length} sumber ditambahkan ke notebook`);
      // Jika percakapan masih kosong, langsung susun ringkasan awal berbasis sumber seperti NotebookLM
      if (!turns.length && !agent.busy) {
        const digest = found
          .map((s, i) => `[${i + 1}] ${s.title} (${s.byline})\n${s.excerpt}`)
          .join("\n\n")
          .slice(0, 24000);
        void send(
          `Berdasarkan sumber-sumber yang baru ditemukan tentang "${q}", buat ringkasan menyeluruh yang terstruktur dan akurat beserta poin kuncinya.`,
          noteId,
          digest,
          undefined,
          undefined,
          undefined,
          null,
          "research"
        );
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Riset sumber gagal.");
    } finally {
      setResearching(false);
    }
  }

  function toggleSourceChecked(url: string) {
    setUncheckedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  }

  const allSourcesChecked =
    collectedSources.length > 0 && collectedSources.every((s) => !uncheckedUrls.has(s.url));

  function toggleAllSources() {
    if (allSourcesChecked) {
      setUncheckedUrls(new Set(collectedSources.map((s) => s.url)));
    } else {
      setUncheckedUrls(new Set());
    }
  }

  // Kumpulkan semua hasil Studio (Mind Map, Artefak, Kuis, Dokumen PDF/Word) untuk Right Studio Panel
  const studioOutputs = useMemo<StudioOutputItem[]>(() => {
    const items: StudioOutputItem[] = [];
    const srcLabel = totalSourceCount > 0 ? `${totalSourceCount} sumber` : "Sesi ini";
    for (let i = turns.length - 1; i >= 0; i--) {
      const t = turns[i];
      if (t.role !== "assistant" || !t.study) continue;
      const baseTitle = t.study.title || title;
      if (t.study.interaction.mindmap?.length) {
        items.push({
          id: `mm-${t.id}`,
          turnId: t.id,
          kind: "mindmap",
          title: `${baseTitle} · Mind Map`,
          meta: `${t.study.interaction.mindmap.length} konsep · ${srcLabel}`,
        });
      }
      if (t.study.artifactId) {
        items.push({
          id: `art-${t.id}`,
          turnId: t.id,
          kind: "artifact",
          title: baseTitle,
          meta: `Artefak siap edit · ${srcLabel}`,
          artifactId: t.study.artifactId,
        });
      }
      if ((t.study.interaction.questions?.length ?? 0) + (t.study.interaction.essays?.length ?? 0) > 0) {
        const qCount = t.study.interaction.questions?.length ?? 0;
        const eCount = t.study.interaction.essays?.length ?? 0;
        items.push({
          id: `quiz-${t.id}`,
          turnId: t.id,
          kind: "quiz",
          title: `Kuis · ${baseTitle}`,
          meta: [qCount ? `${qCount} PG` : "", eCount ? `${eCount} esai` : ""].filter(Boolean).join(" & "),
        });
      }
      if (t.study.files?.length) {
        for (const f of t.study.files) {
          const ext = f.name.split(".").pop()?.toUpperCase() || "FILE";
          items.push({
            id: `file-${t.id}-${f.id}`,
            turnId: t.id,
            kind: "file",
            title: f.name,
            meta: `${ext} siap unduh`,
          });
        }
      }
    }
    return items;
  }, [turns, title, totalSourceCount]);

  // Konteks terakhir untuk tombol Studio (1-klik langsung buat dari topik/jawaban aktif)
  const latestAssistantIdx = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      if (turns[i].role === "assistant" && turns[i].content.trim()) return i;
    }
    return -1;
  }, [turns]);
  const latestAssistant = latestAssistantIdx >= 0 ? turns[latestAssistantIdx] : null;
  const activeTopic =
    latestAssistant?.study?.title ||
    (title && title !== "Notebook Belajar" ? title : "") ||
    lastPrompt.slice(0, 90);

  function triggerStudioTool(
    kind: "audio" | "slides" | "video" | "mindmap" | "report" | "flashcards" | "quiz" | "infographic"
  ) {
    if (agent.busy) return;
    if (kind === "audio") {
      if (latestAssistant) {
        void openStudyCall(latestAssistant, latestAssistantIdx, false);
      } else {
        toast.info("Kirim satu topik terlebih dulu, lalu mulai Audio Overview.");
      }
      return;
    }
    if (kind === "video") {
      if (latestAssistant) {
        void openStudyCall(latestAssistant, latestAssistantIdx, true);
      } else {
        setDraft("Carikan video pembelajaran terbaik tentang ");
        setMobilePane("chat");
      }
      return;
    }
    if (!activeTopic) {
      const starters: Record<Exclude<typeof kind, "audio" | "video">, string> = {
        slides: "Buatkan Slide Deck presentasi tentang ",
        mindmap: "Buatkan mind map interaktif tentang ",
        report: "Buatkan laporan belajar format PDF tentang ",
        flashcards: "Buatkan 10 flashcards hafalan tentang ",
        quiz: "Buat 5 soal pilihan ganda dan 1 esai tentang ",
        infographic: "Buatkan infografis ringkasan terstruktur tentang ",
      };
      setDraft(starters[kind]);
      setMobilePane("chat");
      return;
    }

    const src = latestAssistant?.content?.slice(0, 50000);
    switch (kind) {
      case "mindmap":
        void send(`Buat mind map interaktif yang lengkap dari materi ${activeTopic}.`, noteId, src, "mindmap");
        break;
      case "slides":
        void send(
          `Buatkan Slide Deck presentasi terstruktur (8–10 slide lengkap dengan judul slide, poin inti, dan catatan pembicara) dari materi ${activeTopic}.`,
          noteId,
          src,
          "artifact"
        );
        break;
      case "report":
        void send(
          `Buat laporan belajar lengkap dan rapi dalam format PDF dari materi ${activeTopic}. Pertahankan fakta dan sumbernya.`,
          noteId,
          src
        );
        break;
      case "flashcards":
        void send(
          `Buatkan 10 kartu hafalan (Flashcards) berupa pasangan Pertanyaan/Istilah dan Jawaban ringkas yang akurat untuk menguasai ${activeTopic}.`,
          noteId,
          src,
          "artifact"
        );
        break;
      case "quiz":
        void send(`Buat 5 soal pilihan ganda dan 1 soal esai dari materi ${activeTopic}.`, noteId, src, "quiz");
        break;
      case "infographic":
        void send(
          `Buatkan infografis ringkasan terstruktur (ringkasan visual, perbandingan kunci dalam tabel, dan poin wajib ingat) dari materi ${activeTopic}.`,
          noteId,
          src,
          "artifact"
        );
        break;
    }
  }

  function jumpToTurn(turnId: string) {
    setMobilePane("chat");
    requestAnimationFrame(() => {
      document.getElementById(`study-turn-${turnId}`)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  function copyTurn(turn: Turn) {
    void navigator.clipboard?.writeText(turn.content).then(() => {
      setCopiedTurnId(turn.id);
      setTimeout(() => setCopiedTurnId((cur) => (cur === turn.id ? null : cur)), 1800);
    });
  }

  const studioTiles = [
    { id: "audio", label: "Audio Overview", icon: Headphones, tone: "indigo" },
    { id: "slides", label: "Slide Deck", icon: Presentation, tone: "rose" },
    { id: "video", label: "Video Overview", icon: Video, tone: "emerald" },
    { id: "mindmap", label: "Mind Map", icon: Network, tone: "violet" },
    { id: "report", label: "Laporan PDF", icon: FileText, tone: "pink", badge: "Baru" },
    { id: "flashcards", label: "Flashcards", icon: Layers, tone: "amber" },
    { id: "quiz", label: "Kuis Latihan", icon: ListChecks, tone: "sky" },
    { id: "infographic", label: "Infografis", icon: BarChart3, tone: "gold" },
  ] as const;

  return (
    <div
      className="study-notebook-shell"
      data-sources-open={sourcesOpen}
      data-studio-open={studioOpen}
      data-mobile-pane={mobilePane}
    >
      {artifact && (
        <StudyArtifactDialog
          sessionId={sessionId}
          artifactId={artifact.id}
          onClose={() => setArtifact(null)}
        />
      )}

      {/* Slide-over riwayat notebook (opsional, tidak memakan lebar layar) */}
      {historyOpen && (
        <div
          className="study-history-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Riwayat notebook belajar"
          onClick={() => setHistoryOpen(false)}
        >
          <aside className="study-history-drawer" onClick={(e) => e.stopPropagation()}>
            <header>
              <strong>Riwayat Belajar</strong>
              <button type="button" aria-label="Tutup riwayat" onClick={() => setHistoryOpen(false)}>
                <X size={16} />
              </button>
            </header>
            <Link
              href="/dashboard-v2?workspace=study"
              className="study-history-new"
              onClick={() => setHistoryOpen(false)}
            >
              <Plus size={15} /> Notebook baru
            </Link>
            <nav aria-label="Daftar percakapan belajar">
              {sessions.map((s) => (
                <div key={s.id} className={s.id === sessionId ? "is-active" : undefined}>
                  <Link
                    href={`/dashboard-v2/tanya-momo/${encodeURIComponent(s.id)}?mode=study`}
                    onClick={() => setHistoryOpen(false)}
                  >
                    {s.title || "Notebook Belajar"}
                  </Link>
                  <button
                    type="button"
                    aria-label="Hapus percakapan"
                    onClick={() => {
                      if (window.confirm("Hapus percakapan belajar ini?")) void changeSession(s.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Top Notebook Header */}
      <header className="study-nb-topbar">
        <div className="study-nb-top-left">
          <V2MobileSidebar desktop sessions={sessions} />
          <Link href="/dashboard-v2?workspace=study" className="study-nb-logo" aria-label="Kembali ke Mode Belajar">
            <Image src="/icons/momo-192.png" alt="" width={26} height={26} />
          </Link>
          <h1 className="study-nb-title" title={title}>{title}</h1>
        </div>

        <div className="study-nb-top-right">
          <Link href="/dashboard-v2?workspace=study" className="study-nb-pill-btn">
            <Plus size={15} aria-hidden="true" />
            <span>Buat notebook</span>
          </Link>
          <button
            type="button"
            className="study-nb-icon-btn"
            title="Riwayat belajar"
            aria-label="Buka riwayat belajar"
            onClick={() => setHistoryOpen(true)}
          >
            <History size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="study-nb-icon-btn"
            disabled={agent.busy}
            title="Artefak tersimpan"
            aria-label="Buka artefak belajar"
            onClick={() => setArtifact({})}
          >
            <FolderOpen size={17} aria-hidden="true" />
          </button>
          <PageTutorial guideId="study-conversation" />
        </div>
      </header>

      {/* Mobile / Tablet Pane Switcher */}
      <div className="study-nb-mobile-tabs" role="tablist" aria-label="Panel Mode Belajar">
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "sources"}
          onClick={() => setMobilePane("sources")}
        >
          Sumber {totalSourceCount > 0 ? `(${totalSourceCount})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "chat"}
          onClick={() => setMobilePane("chat")}
        >
          Chat
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobilePane === "studio"}
          onClick={() => setMobilePane("studio")}
        >
          Studio {studioOutputs.length > 0 ? `(${studioOutputs.length})` : ""}
        </button>
      </div>

      {/* 3-Pane Workspace Body */}
      <div className="study-nb-workspace">
        {/* LEFT: Sources Rail / Expanded Panel */}
        <aside className="study-nb-sources" aria-label="Sumber belajar">
          {!sourcesOpen ? (
            <div className="study-nb-sources-rail">
              <button
                type="button"
                className="study-nb-rail-btn"
                title="Buka panel Sumber"
                aria-label="Buka panel Sumber"
                onClick={() => setSourcesOpen(true)}
              >
                <PanelLeftOpen size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="study-nb-rail-btn"
                title="Tambah file, foto, atau video"
                aria-label="Tambah sumber belajar"
                disabled={agent.busy || preparingAttachment}
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={17} aria-hidden="true" />
              </button>
              <div className="study-nb-rail-list">
                {noteId && (
                  <button
                    type="button"
                    className="study-nb-rail-source"
                    title="Catatan tersimpan aktif"
                    onClick={() => setSourcesOpen(true)}
                  >
                    <BookOpen size={15} aria-hidden="true" />
                  </button>
                )}
                {attachedFilesInSession.slice(0, 3).map((name, i) => (
                  <button
                    key={`${name}-${i}`}
                    type="button"
                    className="study-nb-rail-source"
                    title={name}
                    onClick={() => setSourcesOpen(true)}
                  >
                    <FileText size={15} aria-hidden="true" />
                  </button>
                ))}
                {collectedSources.slice(0, 10).map((s) => {
                  const host = safeHost(s.url);
                  return (
                    <a
                      key={s.url}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="study-nb-rail-favicon"
                      title={`${s.title} (${host})`}
                    >
                      {host ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`}
                          alt=""
                          width={18}
                          height={18}
                          loading="lazy"
                        />
                      ) : (
                        <Globe size={14} aria-hidden="true" />
                      )}
                    </a>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="study-nb-sources-panel">
              <div className="study-nb-panel-head">
                <strong>Sumber</strong>
                <button
                  type="button"
                  className="study-nb-icon-btn"
                  aria-label="Ciutkan panel Sumber"
                  onClick={() => setSourcesOpen(false)}
                >
                  <PanelLeftClose size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="study-nb-source-btns">
                <button
                  type="button"
                  className="study-nb-add-source"
                  disabled={agent.busy || preparingAttachment}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Plus size={14} aria-hidden="true" />
                  Tambah sumber
                </button>
                <button
                  type="button"
                  className="study-nb-add-source"
                  onClick={() => {
                    setResearchOpen((o) => !o);
                    setMobilePane("chat");
                  }}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                  Riset grup
                </button>
              </div>

              {/* Kotak Riset Cepat langsung di panel Sumber (ala NotebookLM) */}
              <form className="study-nb-research-box" onSubmit={(e) => void runFastResearch(e)}>
                <input
                  type="text"
                  value={researchQuery}
                  disabled={researching}
                  maxLength={200}
                  onChange={(e) => setResearchQuery(e.target.value)}
                  placeholder="Cari topik di web / YouTube…"
                  aria-label="Cari sumber riset"
                />
                <div className="study-nb-research-controls">
                  <select
                    aria-label="Jenis sumber riset"
                    value={researchKind}
                    disabled={researching}
                    onChange={(e) => setResearchKind(e.target.value as "web" | "video" | "paper")}
                  >
                    <option value="web">Web</option>
                    <option value="video">YouTube</option>
                    <option value="paper">Paper</option>
                  </select>
                  <select
                    aria-label="Kedalaman riset"
                    value={researchDepth}
                    disabled={researching}
                    onChange={(e) => setResearchDepth(e.target.value as "fast" | "deep")}
                  >
                    <option value="fast">Riset Cepat</option>
                    <option value="deep">Mendalam</option>
                  </select>
                  <button
                    type="submit"
                    className="study-nb-research-go"
                    disabled={researching || researchQuery.trim().length < 2}
                    aria-label="Mulai riset sumber"
                    title="Cari & tambahkan sumber"
                  >
                    {researching ? <span className="study-nb-mini-spin" /> : <ArrowRight size={14} />}
                  </button>
                </div>
              </form>

              {collectedSources.length > 0 && (
                <div className="study-nb-select-all">
                  <span>{selectedWebSources.length}/{collectedSources.length} dipilih</span>
                  <label>
                    <span>Pilih semua</span>
                    <input
                      type="checkbox"
                      checked={allSourcesChecked}
                      onChange={toggleAllSources}
                    />
                  </label>
                </div>
              )}

              <div className="study-nb-source-list">
                {noteId && (
                  <div className="study-nb-source-item">
                    <span className="study-nb-source-ico"><BookOpen size={14} /></span>
                    <div>
                      <strong>Catatan tersimpan</strong>
                      <small>Terhubung ke notebook ini</small>
                    </div>
                  </div>
                )}
                {attachedFilesInSession.map((name, idx) => (
                  <div key={`${name}-${idx}`} className="study-nb-source-item">
                    <span className="study-nb-source-ico"><FileText size={14} /></span>
                    <div>
                      <strong title={name}>{name}</strong>
                      <small>Lampiran sesi</small>
                    </div>
                  </div>
                ))}
                {collectedSources.map((s) => {
                  const host = safeHost(s.url);
                  const checked = !uncheckedUrls.has(s.url);
                  return (
                    <div key={s.url} className="study-nb-source-item">
                      <span className="study-nb-source-ico">
                        {host ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`}
                            alt=""
                            width={16}
                            height={16}
                            loading="lazy"
                          />
                        ) : (
                          <Globe size={14} />
                        )}
                      </span>
                      <a href={s.url} target="_blank" rel="noopener noreferrer">
                        <strong title={s.title}>{s.title}</strong>
                        <small>{s.byline || host}</small>
                      </a>
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`Gunakan sumber ${s.title}`}
                        onChange={() => toggleSourceChecked(s.url)}
                      />
                    </div>
                  );
                })}
                {totalSourceCount === 0 && !collectedSources.length && (
                  <p className="study-nb-empty-hint">
                    Ketik topik di kotak <strong>Riset Cepat</strong> di atas atau unggah PDF/foto/video. Semua sumber akan tersusun rapi di sini.
                  </p>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* CENTER: Calm Chat & Reading Column */}
        <main className="study-conversation study-nb-center">
          <div
            className="study-chat-transcript chat-session-messages"
            ref={transcript}
            onScroll={(event) => {
              const el = event.currentTarget;
              const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
              followBottom.current = dist < 160;
              setShowScrollDown(dist > 260);
            }}
          >
            <div className="study-chat-width">
              {loaded && researchOpen && (
                <section className="study-chat-research-box" aria-label="Proyek riset bersama teman">
                  <div className="study-chat-research-head">
                    <strong><FolderOpen size={15} /> Proyek riset bersama teman</strong>
                    <button type="button" aria-label="Tutup proyek riset" onClick={() => setResearchOpen(false)}>
                      <X size={15} />
                    </button>
                  </div>
                  <div className="study-flow"><ResearchStudio sourcesEnabled /></div>
                </section>
              )}

              {!loaded && !error && <ChatSkeleton label="Memuat notebook belajar…" />}
              {loaded && !turns.length && !agent.busy && (
                <div className="study-chat-empty">
                  <h1>Mulai belajar di notebook ini</h1>
                  <p>
                    Tanya konsep, unggah PDF/foto/video di kiri, atau pilih alat <strong>Studio</strong> di kanan untuk membuat Mind Map, Kuis, Slide Deck, maupun Laporan.
                  </p>
                </div>
              )}

              {displayedTurns.map((turn, index) => {
                const latestRun = turn.id === liveTurnId;
                const live = agent.busy && latestRun;
                const videos = turn.role === "assistant" ? studySourceVideos(turn.sources, turn.video) : [];
                const videoCards = <StudyVideoCards videos={videos} clipId={turn.video?.id} />;
                return (
                  <Fragment key={turn.id}>
                    {latestRun && agent.browserActivity.length > 0 && (
                      <StudyBrowserPanel activities={agent.browserActivity} busy={live} />
                    )}
                    <article
                      id={`study-turn-${turn.id}`}
                      className={
                        turn.role === "user"
                          ? "study-chat-turn is-user"
                          : live
                            ? "study-chat-turn study-chat-live"
                            : "study-chat-turn is-assistant"
                      }
                      aria-busy={live || undefined}
                    >
                      {turn.role === "assistant" && (
                        <ConnectorCalls
                          calls={live ? agent.toolCalls : turn.study?.toolCalls}
                          streaming={live}
                          stage={agent.status?.stage}
                          detail={live ? agent.status?.label : undefined}
                          onCanvaPrompt={
                            !agent.busy && turn.id === turns.at(-1)?.id
                              ? (prompt) => void send(prompt, noteId, undefined, undefined, undefined, "canva")
                              : undefined
                          }
                        />
                      )}
                      {videos.length === 1 && (
                        <div className="study-chat-extras study-chat-video-lead">{videoCards}</div>
                      )}
                      {turn.role === "assistant" && !!(turn.images?.length || turn.study?.images?.length) && (
                        <div className="study-chat-extras">
                          <StudyImageGallery images={turn.images ?? turn.study?.images ?? []} />
                        </div>
                      )}
                      {(!live || turn.content) && (
                        <MessageBubble hideActivity message={message(turn)} isStreaming={live} videoEnabled={false} />
                      )}
                      {videos.length > 1 && <div className="study-chat-extras">{videoCards}</div>}
                      {live && agent.mindmap !== null && (
                        <div className="study-chat-extras">
                          <StudyMindmap nodes={agent.mindmap} busy onExplore={() => {}} />
                        </div>
                      )}
                      {!live && turn.role === "assistant" && (
                        <div className="study-chat-extras">
                          <StudyFileCards
                            sessionId={sessionId}
                            files={turn.study?.files || []}
                            errors={turn.study?.fileErrors || []}
                          />
                          {turn.study?.artifactId && (
                            <button
                              type="button"
                              className="study-artifact-link"
                              disabled={agent.busy}
                              onClick={() => setArtifact({ id: turn.study?.artifactId })}
                            >
                              <FolderOpen size={15} aria-hidden="true" /> Buka artefak
                            </button>
                          )}
                          {!!turn.study?.interaction.mindmap?.length && (
                            <StudyMindmap
                              nodes={turn.study.interaction.mindmap}
                              disabled={agent.busy}
                              onExplore={(prompt) => void send(prompt)}
                            />
                          )}
                          {turn.study && (
                            <StudyActivities
                              storageKey={
                                "eureka:study-checklist:" +
                                getUserId() +
                                ":" +
                                sessionId +
                                ":" +
                                turn.content.slice(0, 70)
                              }
                              data={turn.study.interaction}
                              disabled={agent.busy}
                              onSend={(prompt) => void send(prompt)}
                            />
                          )}
                          {!!turn.sources.length && (
                            <WebSources
                              results={turn.sources.map((source) => ({
                                url: source.url,
                                title: source.title,
                                description: source.excerpt,
                                domain: safeHost(source.url) || source.byline || "web",
                              }))}
                            />
                          )}

                          {/* Action bar bersih bergaya NotebookLM (Save to note | Copy | Voice | Video) */}
                          <div className="study-nb-msg-actions" role="toolbar" aria-label="Aksi jawaban">
                            {!turn.study?.artifactId && (
                              <button
                                type="button"
                                disabled={agent.busy}
                                onClick={() =>
                                  void send(
                                    "Kembangkan jawaban ini menjadi artefak belajar yang terstruktur.",
                                    noteId,
                                    turn.content.slice(0, 60000),
                                    "artifact"
                                  )
                                }
                              >
                                <Pin size={14} aria-hidden="true" />
                                Simpan ke artefak
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="Salin jawaban"
                              title="Salin jawaban"
                              onClick={() => copyTurn(turn)}
                            >
                              {copiedTurnId === turn.id ? <Check size={14} /> : <Copy size={14} />}
                            </button>
                            <button
                              type="button"
                              disabled={agent.busy}
                              title="Jelaskan lewat suara"
                              aria-label="Jelaskan lewat suara"
                              onClick={() => void openStudyCall(turn, index, false)}
                            >
                              <Headphones size={14} />
                            </button>
                            <button
                              type="button"
                              disabled={agent.busy}
                              title="Bahas lewat video"
                              aria-label="Bahas lewat video"
                              onClick={() => void openStudyCall(turn, index, true)}
                            >
                              <Video size={14} />
                            </button>
                          </div>

                          {/* 3 kartu saran lanjutan bergaya NotebookLM di bawah jawaban terakhir */}
                          {index === displayedTurns.length - 1 &&
                            (turn.study?.interaction.suggestions?.length ?? 0) > 0 && (
                              <div className="study-nb-followups" role="group" aria-label="Saran pertanyaan lanjutan">
                                {turn.study!.interaction.suggestions.slice(0, 3).map((q) => (
                                  <button
                                    key={q}
                                    type="button"
                                    disabled={agent.busy}
                                    onClick={() => void send(q)}
                                  >
                                    <span>{q}</span>
                                    <CornerDownRight size={14} aria-hidden="true" />
                                  </button>
                                ))}
                              </div>
                            )}

                          <TrainingContribution sessionId={sessionId} answer={turn.content} />
                          <StudyResponseTools
                            title={turn.study?.title || title}
                            content={turn.content}
                            disabled={agent.busy}
                            onSend={(prompt, activity) =>
                              void send(prompt, noteId, turn.content, activity, turn.study?.artifactId)
                            }
                            onArtifact={
                              turn.study?.artifactId
                                ? undefined
                                : () =>
                                    void send(
                                      "Kembangkan jawaban ini menjadi artefak belajar yang terstruktur.",
                                      noteId,
                                      turn.content.slice(0, 60000),
                                      "artifact"
                                    )
                            }
                            onVoice={() => void openStudyCall(turn, index, false)}
                            onVideo={() => void openStudyCall(turn, index, true)}
                          />
                        </div>
                      )}
                    </article>
                  </Fragment>
                );
              })}

              {!agent.busy && agent.browserActivity.length > 0 && turns.at(-1)?.id !== liveTurnId && (
                <StudyBrowserPanel activities={agent.browserActivity} busy={false} />
              )}

              {(agent.error || error) && (
                <div className="study-chat-error" role="alert">
                  <p>{error || agent.error}</p>
                  {error && !loaded && (
                    <button
                      type="button"
                      onClick={() => {
                        setError("");
                        setLoadAttempt((n) => n + 1);
                      }}
                    >
                      Muat ulang percakapan
                    </button>
                  )}
                  {lastPrompt && !agent.busy && (
                    <button
                      type="button"
                      onClick={() =>
                        void send(lastPrompt, lastNote, lastSourceText, lastActivity, lastArtifactId)
                      }
                    >
                      Coba lagi
                    </button>
                  )}
                </div>
              )}

              <ImageGenerationOverlay
                showPrompt={false}
                open={Boolean(imagePrompt)}
                prompt={imagePrompt ?? ""}
                history={turns.map((turn) => ({ role: turn.role, content: turn.content }))}
                onClose={() => setImagePrompt(null)}
              />
            </div>
          </div>

          {/* Bottom Centered Composer */}
          <footer className="study-chat-footer momo-session-composer">
            {showScrollDown && (
              <button
                type="button"
                className="study-nb-scroll-down"
                aria-label="Gulir ke pesan terbaru"
                onClick={() => {
                  followBottom.current = true;
                  transcript.current?.scrollTo({
                    top: transcript.current.scrollHeight,
                    behavior: "smooth",
                  });
                }}
              >
                <ChevronDown size={16} aria-hidden="true" />
              </button>
            )}

            {browserSelected && (
              <div className="study-computer-controls">
                <div className="study-computer-chip">
                  <Monitor color="#8253d4" size={16} aria-hidden="true" />
                  <span>Computer Use</span>
                  <button
                    type="button"
                    disabled={agent.busy}
                    aria-label="Nonaktifkan Computer Use"
                    onClick={() => setBrowserSelected(false)}
                  >
                    ×
                  </button>
                </div>
                <PageTutorial guideId="computer-use" />
              </div>
            )}

            {micError && (
              <p className="study-chat-error" role="alert">
                {micError}
              </p>
            )}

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
                  <span className="truncate" title={attachment.filename}>
                    {attachment.filename}
                  </span>
                  <button
                    type="button"
                    disabled={agent.busy}
                    aria-label="Hapus lampiran"
                    onClick={() => setAttachment(null)}
                  >
                    <X size={13} />
                  </button>
                </span>
              </div>
            )}

            {preparingAttachment && (
              <p className="study-attach-status" role="status">
                Menyiapkan lampiran…
              </p>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept={STUDY_ACCEPT_ALL}
              className="sr-only"
              aria-label="Lampirkan file, foto, atau video"
              onChange={(event) => {
                void handleFileSelect(event.target.files);
                event.target.value = "";
              }}
            />

            <div className="eureka-prompt-wrap study-chat-composer">
              <PromptBar
                value={draft}
                onDraftChange={setDraft}
                busy={agent.busy}
                disabled={!loaded || preparingAttachment}
                hasExternalAttachment={Boolean(attachment)}
                placeholder={
                  attachment
                    ? "Tanyakan sesuatu tentang lampiran ini…"
                    : "Tanyakan sesuatu atau minta Momo membuat materi…"
                }
                onAttach={() => fileInputRef.current?.click()}
                sources={[
                  {
                    key: "attach-media",
                    name: "Lampirkan Foto / PDF / Video",
                    description: "Foto soal, dokumen PDF/Word/PPT, atau video pendek",
                    icon: <Paperclip size={16} />,
                    attach: true,
                  },
                  {
                    key: "computer-use",
                    name: "Computer Use",
                    description: browserEnabled
                      ? browserSelected
                        ? "Aktif · klik untuk menonaktifkan"
                        : "Lihat AI bekerja secara langsung"
                      : "Belum tersedia untuk akun ini",
                    icon: <Monitor color="#8253d4" size={18} />,
                    action: () => {
                      if (agent.busy) return;
                      if (!browserEnabled) {
                        setError("Computer Use belum diaktifkan untuk akun ini.");
                        return;
                      }
                      setBrowserSelected((previous) => !previous);
                    },
                  },
                  {
                    key: "research",
                    name: "Proyek riset",
                    icon: <FolderOpen size={16} />,
                    action: () => setResearchOpen(true),
                  },
                  {
                    key: "video",
                    name: "Cari video",
                    icon: <Globe size={16} />,
                    action: () => setDraft("Carikan video pembelajaran tentang "),
                  },
                  {
                    key: "document",
                    name: browserSelected ? "Buat file di komputer" : "Buat PDF / Word",
                    icon: <Download size={16} />,
                    action: () => setDraft("Buatkan PDF yang rapi tentang "),
                  },
                  {
                    key: "mindmap",
                    name: "Mind Map",
                    icon: <Network size={16} />,
                    action: () => setDraft("Buatkan mind map interaktif tentang "),
                  },
                ]}
                background="transparent"
                color="rgb(var(--clay-dark))"
                menuBackground="rgb(var(--clay-cream))"
                sparkColor="transparent"
                width={760}
                radius={22}
                maxRows={5}
                commands={[]}
                defaultEffort="Seimbang"
                models={[]}
                efforts={["Kilat", "Seimbang", "Mendalam"]}
                onEffortChange={(effort) =>
                  setSpeedMode(
                    effort === "Kilat" ? "fast" : effort === "Mendalam" ? "deep" : "normal"
                  )
                }
                onSend={(prompt, options) => {
                  const selectedDigest =
                    manualSources.length && selectedWebSources.length
                      ? selectedWebSources
                          .slice(0, 10)
                          .map((s, i) => `[${i + 1}] ${s.title} (${s.url})\n${s.excerpt}`)
                          .join("\n\n")
                          .slice(0, 24000)
                      : undefined;
                  void send(prompt, noteId, selectedDigest, undefined, undefined, options.connector);
                }}
                onStop={agent.stop}
                voiceSlot={
                  <div className="study-nb-composer-right">
                    {totalSourceCount > 0 && (
                      <button
                        type="button"
                        className="study-nb-source-count"
                        onClick={() => setSourcesOpen((v) => !v)}
                        title="Lihat daftar sumber"
                      >
                        {totalSourceCount} sumber
                      </button>
                    )}
                    <SpeechInput
                      userId={getUserId()}
                      disabled={!loaded || agent.busy}
                      onText={(text) => setDraft((previous) => (previous + " " + text).trim())}
                      onError={setMicError}
                    />
                  </div>
                }
              />
              <AiDisclaimer />
            </div>
          </footer>
        </main>

        {/* RIGHT: Studio Panel (2x4 Output Tiles + Live Outputs Feed) */}
        <aside className="study-nb-studio" aria-label="Studio Belajar">
          {!studioOpen ? (
            <div className="study-nb-studio-rail">
              <button
                type="button"
                className="study-nb-rail-btn"
                title="Buka panel Studio"
                aria-label="Buka panel Studio"
                onClick={() => setStudioOpen(true)}
              >
                <PanelRightOpen size={17} aria-hidden="true" />
              </button>
              {studioTiles.slice(0, 6).map((tile) => (
                <button
                  key={tile.id}
                  type="button"
                  className={`study-nb-rail-tile is-${tile.tone}`}
                  title={tile.label}
                  aria-label={tile.label}
                  disabled={agent.busy}
                  onClick={() => triggerStudioTool(tile.id)}
                >
                  <tile.icon size={16} aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : (
            <div className="study-nb-studio-panel">
              <div className="study-nb-panel-head">
                <strong>Studio</strong>
                <button
                  type="button"
                  className="study-nb-icon-btn"
                  aria-label="Ciutkan panel Studio"
                  onClick={() => setStudioOpen(false)}
                >
                  <PanelRightClose size={16} aria-hidden="true" />
                </button>
              </div>

              <div className="study-nb-studio-grid" role="group" aria-label="Buat materi di Studio">
                {studioTiles.map((tile) => (
                  <button
                    key={tile.id}
                    type="button"
                    className={`study-nb-tile is-${tile.tone}`}
                    disabled={agent.busy}
                    onClick={() => triggerStudioTool(tile.id)}
                  >
                    <tile.icon size={16} aria-hidden="true" />
                    <span>{tile.label}</span>
                    {"badge" in tile && tile.badge && (
                      <em className="study-nb-tile-badge">{tile.badge}</em>
                    )}
                  </button>
                ))}
              </div>

              <div className="study-nb-studio-outputs">
                {agent.busy && (
                  <div className="study-nb-output-item is-loading" role="status">
                    <span className="study-nb-spinner" aria-hidden="true" />
                    <div>
                      <strong>{agent.status?.label || "Menyusun materi Studio…"}</strong>
                      <small>Sedang memproses di server…</small>
                    </div>
                  </div>
                )}

                {studioOutputs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="study-nb-output-item"
                    onClick={() => {
                      if (item.artifactId) setArtifact({ id: item.artifactId });
                      else jumpToTurn(item.turnId);
                    }}
                  >
                    <span className={`study-nb-output-ico is-${item.kind}`} aria-hidden="true">
                      {item.kind === "mindmap" ? (
                        <Network size={15} />
                      ) : item.kind === "artifact" ? (
                        <FileText size={15} />
                      ) : item.kind === "quiz" ? (
                        <ListChecks size={15} />
                      ) : (
                        <Download size={15} />
                      )}
                    </span>
                    <div>
                      <strong title={item.title}>{item.title}</strong>
                      <small>{item.meta}</small>
                    </div>
                  </button>
                ))}

                {!agent.busy && studioOutputs.length === 0 && (
                  <div className="study-nb-studio-empty">
                    <Sparkles size={18} aria-hidden="true" />
                    <p>
                      Hasil <strong>Mind Map</strong>, <strong>Slide Deck</strong>,{" "}
                      <strong>Kuis</strong>, dan <strong>Laporan PDF</strong> yang kamu buat akan tersimpan rapi di sini.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      <AiCallModal
        open={call !== null}
        onClose={() => setCall(null)}
        chat
        studyContext={call?.context}
        initialVideo={call?.video}
      />
    </div>
  );
}
