import type { StudyBrowserContext, StudyInteraction } from "./study-interaction";
import type { StudySource } from "./study-sources-types";

import type { BrowserActivity } from "./study-browser";

import type { StudyFile } from "./study-file-types";
import type { StudyVisualImage } from "./study-images";

export type StudyAgentEvent =
  | { type: "video"; video: import("./study-video").StudyVideo }
  | { type: "images"; images: StudyVisualImage[] }
  | { type: "mindmap"; nodes: import("./study-mindmap").StudyMapNode[] }
  | { type: "browser"; activity: BrowserActivity }
  | { type: "status"; stage: "thinking" | "retrieving" | "reading" | "combining" | "synchronizing"; label: string }
  | { type: "sources"; sources: StudySource[] }
  | { type: "token"; text: string }
  | { type: "tool_call"; call: import("@/lib/connectors/events").ConnectorCall }
  | { type: "reset" }
  | { type: "done"; toolCalls?: import("@/lib/connectors/events").ConnectorCall[]; learningUpdated?:boolean; messageId?:string; title: string; document: boolean; artifactId?: string; interaction?: StudyInteraction; browser?: StudyBrowserContext; computerUse?: boolean; files?: StudyFile[]; fileErrors?: string[]; images?: StudyVisualImage[] }
  | { type: "error"; message: string };
