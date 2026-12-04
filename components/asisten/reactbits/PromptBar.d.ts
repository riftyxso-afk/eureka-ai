import type { ReactNode, Dispatch, SetStateAction } from "react";
export interface PromptSource { key: string; name: string; description?: string; icon: ReactNode; attach?: boolean; action?: () => void; }
export interface PromptModel { key: string; name: string; tag?: string; logo?: string; disabled?: boolean; description?: string; group?: string; }
export interface PromptCommand { key: string; name: string; label?: string; description?: string; aliases?: string[]; icon?: ReactNode; }
export interface PromptBarProps {
  placeholder?: string; value?: string; onDraftChange?: Dispatch<SetStateAction<string>>; disabled?: boolean;
  leadingSlot?: ReactNode; voiceSlot?: ReactNode; onSourcesOpen?: () => void; onSourceSelect?: (source: PromptSource) => void;
  sources?: PromptSource[]; commands?: PromptCommand[]; slashAtStart?: boolean; models?: PromptModel[]; defaultModel?: string;
  onCommandSelect?: (command: PromptCommand) => boolean | void;
  modelCreditLabel?: string;
  efforts?: string[]; defaultEffort?: string; onEffortChange?: (effort: string) => void; busy?: boolean;
  clearOnSend?: boolean;
  hasExternalAttachment?: boolean;
  connectors?: boolean;
  onModelMenuHeightChange?: (height: number) => void;
  onSend?: (text: string, options: { attachments: string[]; model?: PromptModel; effort: string; connector?: string }) => void | false;
  onStop?: () => void; onAttach?: () => void | string | string[] | Promise<void | string | string[]>;
  background?: string; color?: string; menuBackground?: string; sparkColor?: string; width?: number; radius?: number; maxRows?: number; className?: string;
}
export default function PromptBar(props: PromptBarProps): ReactNode;
