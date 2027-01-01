// Design v1's shared parts (design/hybrid/v1/index.html). Each emits the
// page's markup, so control-v1.css styles it as the design draws it.
import { type ReactNode, type Ref, useEffect, useRef } from "react";

import sprite from "../../control/sprite.svg?raw";

import { isElectron } from "../../env";
import { bloom, type BloomKind } from "../../finish";
import { cn, isMacPlatform } from "../../lib/utils";
import type { CardState, CardStateView } from "./cardState";

/** The glyph sprite, inlined once at the app root so `<use href="#…">` resolves. */
export function ControlSprite() {
  return <div hidden aria-hidden dangerouslySetInnerHTML={{ __html: sprite }} />;
}

/** A sprite mark (`g-lock`, `g-spark`); every icon is lucide-react's (HANDOFF §20). */
export function Glyph(props: { readonly id: string; readonly className?: string }) {
  return (
    <svg className={props.className ? `gi ${props.className}` : "gi"} aria-hidden="true">
      <use href={`#${props.id}`} />
    </svg>
  );
}

/** `outside` is the open ring: a chat outside the sidebar's view, an asleep local model. */
export function Lamp(props: {
  readonly st: CardState | "outside";
  readonly ref?: Ref<HTMLSpanElement>;
}) {
  return (
    <span
      ref={props.ref}
      className={`lamp st-${props.st}`}
      data-st={props.st}
      role="img"
      aria-label={props.st}
    >
      <i />
    </span>
  );
}

/** What a card's change of state blooms as, if anything (finish.css): a turn ending, or needing you. */
export function cardBloom(before: CardState, now: CardState): BloomKind | null {
  if (before === now) return null;
  if (now === "needs") return "needs";
  if (before !== "working") return null;
  if (now === "failed") return "failed";
  // A chat on screen is read as it finishes, so it goes straight to idle.
  return now === "done" || now === "idle" ? "done" : null;
}

/** A sidebar card's lamp: it rings, and a wash crosses the card, when the chat finishes or needs you. */
export function CardLamp(props: { readonly card: CardStateView }) {
  const { st, lamp } = props.card;
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(st);
  useEffect(() => {
    const kind = cardBloom(shown.current, st);
    shown.current = st;
    if (kind === null) return;
    bloom({ ring: ref.current, wash: ref.current?.closest(".t3-card") ?? null, kind });
  }, [st]);
  return <Lamp ref={ref} st={lamp} />;
}

/** An icon button's glyph and the copy that glows behind it while it is on or hovered (finish.css). */
export function Neon(props: { readonly children: ReactNode }) {
  return (
    <>
      <i className="fx-ig" aria-hidden="true">
        {props.children}
      </i>
      {props.children}
    </>
  );
}

export function StateBar(props: { readonly st: CardState }) {
  return <span className="sbar compact" data-st={props.st} aria-hidden="true" />;
}

/** Five stacked bars lit from the bottom (§3). */
export function EffortMeter(props: { readonly level: number }) {
  return (
    <span className="d-eff" role="img" aria-label={`effort ${props.level} of 5`}>
      {[5, 4, 3, 2, 1].map((bar) => (
        <i key={bar} className={bar <= props.level ? "on" : undefined} />
      ))}
    </span>
  );
}

/**
 * Room for the window's traffic lights in a top row. On a Mac the app's window draws the real ones
 * there (trafficLightPosition 16, 20), which don't quite cover the design's, so those are left out.
 */
export function WindowLights() {
  const native = isElectron && isMacPlatform(navigator.platform);
  return (
    <span className={cn("lights", native && "invisible")} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** The stair logo (§3.1). */
export function StairLogo() {
  return (
    <svg
      className="d-logo"
      width="27"
      height="17"
      viewBox="0 0 19 12"
      role="img"
      aria-label="Control"
    >
      <polyline
        points="1,11 1,9 4,9 4,6 7,6 7,3 10,3 10,6 13,6 13,9 16,9 16,11"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(1 -1)"
      />
    </svg>
  );
}
