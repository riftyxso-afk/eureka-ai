import type * as React from "react";

export type AuraClashTheme = "paper" | "dark";
export type AuraClashMotion = "smooth" | "twos";
export type AuraClashElement = "arcane" | "thunder" | "solar";

export interface AuraMeterElement extends HTMLElement {
  value: number;
  readonly level: number;
  set: (fraction: number) => void;
  replay: () => void;
}

export interface AuraClashRuntime {
  setTheme: (theme: AuraClashTheme) => void;
  setMotion: (motion: AuraClashMotion) => void;
  setElement: (element: AuraClashElement) => void;
  sounds: (basePath: string) => void;
  field?: (enabled: boolean) => void;
  on?: (listener: (state: unknown) => void) => () => void;
  muted: boolean;
}

declare global {
  interface Window {
    AuraClash?: AuraClashRuntime;
  }
}

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "aura-meter": React.DetailedHTMLProps<
        React.HTMLAttributes<AuraMeterElement>,
        AuraMeterElement
      > & {
        value?: string | number;
        label?: string;
        demo?: boolean;
        status?: boolean;
        featured?: boolean;
      };
    }
  }
}
