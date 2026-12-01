// Zero-long-task, 240Hz/60fps Motion śloka slider & spoken-mantra deck.
// Performance guarantees:
//   • Instant in-place sliding within the 8-frame / 20-item LRU window (updates URL quietly via
//     history.replaceState — zero full-page ReaderBody re-renders, zero scrollIntoView fighting).
//   • Zero React setState on pointermove: drag, wheel, and 3D sphere tilt drive GPU-composited
//     MotionValues / CSS variables directly.
//   • Non-interfering input priority:
//       - Keyboard ArrowLeft / ArrowRight works immediately anywhere on the page (outside text inputs).
//       - Mouse wheel captures horizontal swipes OR vertical wheel strictly over the .vm-rail bar
//         so normal vertical page scrolling never fights the slider.
//   • Deterministic O(1) color morphing (`shlokaColorSignature`) based on static (locus, speaker, unit)
//     so slow or fast scrubbing glides deterministically across speakers and consecutive verses.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { MotionConfig, motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { FIGURES, Medallion, type FigureName } from "../../components/Asset";
import { LocusBadge } from "../../components/Bits";
import type { EnglishBy } from "../../lib/attribution";
import { readRoute } from "../../lib/data";
import { fold } from "../../lib/format";
import { href, navigate, replaceQuietly } from "../../lib/router";
import type { ResolvedScene } from "../../lib/sceneRegistry";
import { buildDharmaScenePrompt, getCachedSceneImage } from "../../lib/scenePrompt";
import { shlokaColorSignature, type ShlokaSlot } from "../../lib/shlokaWindow";
import type { GlossSection, PackIndexEntry, Passage } from "../../lib/types";
import { verseLines } from "./common";
import { ChantPlayer } from "./ChantPlayer";
import "./mantraPlate.css";

const SPEAKER_DEVA: Record<string, string> = {
  krsna: "श्रीकृष्ण",
  krishna: "श्रीकृष्ण",
  srikrishna: "श्रीकृष्ण",
  bhagavan: "श्रीभगवान्",
  sribhagavan: "श्रीभगवान्",
  arjuna: "अर्जुन",
  sanjaya: "सञ्जय",
  dhrtarastra: "धृतराष्ट्र",
  dhritarashtra: "धृतराष्ट्र",
  kaikeyi: "कैकेयी",
  manthara: "मन्थरा",
  rama: "श्रीराम",
  sita: "सीता",
  laksmana: "लक्ष्मण",
  lakshmana: "लक्ष्मण",
  bharata: "भरत",
  dasaratha: "दशरथ",
  dasharatha: "दशरथ",
  hanuman: "हनुमान्",
  hanumat: "हनुमान्",
  valmiki: "वाल्मीकि",
  vyasa: "व्यास",
  bhisma: "भीष्म",
  bhishma: "भीष्म",
  draupadi: "द्रौपदी",
  yudhisthira: "युधिष्ठिर",
  karna: "कर्ण",
  vidura: "विदुर",
  kunti: "कुन्ती",
  narada: "नारद",
  janaka: "जनक",
  astavakra: "अष्टावक्र",
  ashtavakra: "अष्टावक्र",
  yama: "यम",
  naciketas: "नचिकेताः",
  nachiketa: "नचिकेताः",
  yajnavalkya: "याज्ञवल्क्य",
  maitreyi: "मैत्रेयी",
  gargi: "गार्गी",
  uddalaka: "उद्दालक",
  svetaketu: "श्वेतकेतु",
  abhinavagupta: "अभिनवगुप्त",
  siva: "शिव",
  shiva: "शिव",
  bhairava: "भैरव",
  devi: "देवी",
  parvati: "पार्वती",
  markandeya: "मार्कण्डेय",
  medhas: "मेधस्",
  suta: "सूत",
  vaisampayana: "वैशम्पायन",
  vaishampayana: "वैशम्पायन",
  patanjali: "पतञ्जलि",
  rsi: "ऋषिः",
  acarya: "आचार्यः",
  ravana: "रावण",
  vibhisana: "विभीषण",
  sugriva: "सुग्रीव",
  trijata: "त्रिजटा",
};

function cleanSpeakerName(raw: string): string {
  if (!raw.includes("/")) return raw;
  const tail = raw.split("/").pop() ?? raw;
  return tail.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function speakerToDeva(name: string): string {
  const clean = cleanSpeakerName(name);
  const key = fold(clean);
  if (SPEAKER_DEVA[key]) return SPEAKER_DEVA[key];
  for (const [k, v] of Object.entries(SPEAKER_DEVA)) {
    if (k.length >= 4 && key.includes(k)) return v;
  }
  return clean;
}

const DEVA_DIGITS = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];
export const toDevaNum = (s: string) => s.replace(/[0-9]/g, (d) => DEVA_DIGITS[Number(d)]);

function padaLine(dev: string): string {
  const words = dev
    .replace(/[।॥|]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.length ? `${words.join(" · ")} ॥` : dev;
}

function matchMedallion(name: string): FigureName | null {
  const key = fold(name);
  for (const f of FIGURES) {
    const fk = fold(f.label);
    if (key === fk || key.includes(fk) || key.includes(f.name)) return f.name;
  }
  return null;
}

export interface MantraPlateProps {
  pack: PackIndexEntry;
  target: string;
  unitWords: string;
  scene: ResolvedScene;
  narrator?: string | null;
  passage?: Passage & { anvaya?: string | null };
  by: EnglishBy | null;
  fallbackQuote?: string | null;
  windowSlots?: ShlokaSlot[];
  centerIdx?: number;
  cachedCount?: number;
  glossList?: GlossSection[];
  onSlideLocal?: (locus: string) => void;
  shareSlot: ReactNode;
  navSlot: ReactNode;
}

export function MantraPlate({
  pack,
  target,
  unitWords,
  scene,
  narrator,
  passage,
  by,
  fallbackQuote,
  windowSlots = [],
  centerIdx = 0,
  cachedCount = 0,
  glossList = [],
  onSlideLocal,
  shareSlot,
  navSlot,
}: MantraPlateProps) {
  const [expanded, setExpanded] = useState(false);
  const [bufSize, setBufSize] = useState<5 | 7 | 9>(() =>
    typeof window !== "undefined" && window.innerWidth <= 720 ? 5 : 7,
  );
  const [streaming, setStreaming] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [portraitPromptOpen, setPortraitPromptOpen] = useState(false);
  const [copiedPortrait, setCopiedPortrait] = useState(false);
  // Instant local active locus so within-window slides never stall on full-page router transitions
  const [localLocus, setLocalLocus] = useState(target);
  const railRef = useRef<HTMLElement>(null);
  const sphereRef = useRef<HTMLDivElement>(null);
  const wheelAccumRef = useRef(0);
  const lastStepTsRef = useRef(0);

  // Sync local locus whenever the route target changes externally
  useEffect(() => {
    setLocalLocus(target);
  }, [target]);

  // Unified GPU-composited spring offset shared by scene image mask, slider rail, and śloka card
  const dragRaw = useMotionValue(0);
  const dragX = useSpring(dragRaw, { stiffness: 420, damping: 36, mass: 0.75 });
  const sceneShiftX = useTransform(dragX, (v) => v * 0.55);

  // Resolve current slot from windowSlots in O(1) (at most 8 items)
  const localIdx = useMemo(() => {
    const i = windowSlots.findIndex((s) => s.locus === localLocus);
    return i >= 0 ? i : centerIdx;
  }, [windowSlots, localLocus, centerIdx]);

  const activeSlot = windowSlots[localIdx];
  const activeLocus = activeSlot?.locus ?? localLocus;
  const activePassage: (Passage & { anvaya?: string | null }) | undefined =
    activeLocus === target ? passage : (activeSlot?.passage ?? passage);

  const activeSpeaker = cleanSpeakerName(activePassage?.speaker ?? scene.speaker);
  const activeAddressee = scene.addressee && fold(scene.addressee) !== fold(activeSpeaker) ? scene.addressee : null;
  const activeUnit = activeSlot?.unit ?? (activeLocus.split(":")[1]?.split(".").slice(0, -1).join(".") || "");
  const verseNum = activeLocus.includes(":") ? activeLocus.split(":")[1] : activeLocus;
  const spDeva = speakerToDeva(activeSpeaker);
  const medallion = matchMedallion(activeSpeaker);
  const resolvedSceneImg = scene.image ?? getCachedSceneImage(pack.slug, activeLocus, activeUnit);
  // Only show a real stored portrait or speaker medallion — NEVER fall back to random/generic cover art
  const portraitSrc = scene.portrait ?? null;
  const hasStoredPortrait = !!(portraitSrc || medallion);
  const hasDev = !!activePassage?.dev;
  const anvayaText = activePassage?.anvaya ?? (activeLocus === target ? scene.anvaya : null) ?? (hasDev ? padaLine(activePassage!.dev!) : null);

  // Nano Banana portrait prompt grounded directly in this śloka page's contents when speaker portrait is missing
  const speakerPortraitPrompt = useMemo(() => {
    if (hasStoredPortrait) return null;
    const excerpt = activePassage?.en?.slice(0, 220) ?? glossList[0]?.text?.replace(/\s+/g, " ").trim().slice(0, 220) ?? "";
    return [
      `Generate a crisp 1:1 square head-and-shoulders portrait of ${activeSpeaker} (${spDeva}) from ${pack.title.en ?? pack.slug} (${unitWords}, ${activeLocus}).`,
      activePassage?.dev ? `Śloka context: ${activePassage.dev}` : "",
      excerpt ? `Meaning / scene context: "${excerpt}"` : "",
      `Style: crisp late-1990s Yugo Sako hand-painted cel-animation portrait facing slightly left in three-quarter view against a deep obsidian background (#090807) with warm golden rim lighting, authentic classical Indian attire and iconography, razor-sharp facial features, centered for a circular crop, NO text or borders.`,
    ]
      .filter(Boolean)
      .join("\n");
  }, [hasStoredPortrait, activeSpeaker, spDeva, pack.title.en, pack.slug, unitWords, activeLocus, activePassage, glossList]);

  const onGeneratePortraitClick = () => {
    if (!speakerPortraitPrompt) return;
    setPortraitPromptOpen((v) => !v);
    void navigator.clipboard?.writeText(speakerPortraitPrompt).then(() => {
      setCopiedPortrait(true);
      window.setTimeout(() => setCopiedPortrait(false), 2400);
    });
  };

  // Synthesize ±2 context + Public-Domain English Dharma scene prompt when no dedicated CDN illustration exists yet
  const dharmaPrompt = useMemo(
    () =>
      resolvedSceneImg
        ? null
        : buildDharmaScenePrompt({
            pack,
            unit: activeUnit,
            locus: activeLocus,
            unitWords,
            speaker: activeSpeaker,
            addressee: scene.addressee,
            windowSlots,
            activeIdx: localIdx,
            activePassage,
            glossList,
          }),
    [resolvedSceneImg, pack, activeUnit, activeLocus, unitWords, activeSpeaker, scene.addressee, windowSlots, localIdx, activePassage, glossList],
  );

  const onCopyPrompt = () => {
    if (!dharmaPrompt) return;
    void navigator.clipboard?.writeText(dharmaPrompt.prompt).then(() => {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    });
  };

  // O(1) deterministic color-morph signature for smooth slow/fast scrubbing
  const colorSig = useMemo(
    () => shlokaColorSignature(activeLocus, activeSpeaker, activeUnit),
    [activeLocus, activeSpeaker, activeUnit],
  );

  // Preload scene & portrait masks once
  useEffect(() => {
    if (scene.image) {
      const img = new Image();
      img.src = scene.image;
    }
    if (scene.portrait) {
      const pImg = new Image();
      pImg.src = scene.portrait;
    }
  }, [scene.image, scene.portrait]);

  // Fixed-size centered rolling buffer row: ALWAYS exactly `bufSize` slots (padded with null at corpus edges)
  // so the active śloka stays locked in the dead-center column and tiles NEVER resize or jump near start/end.
  const visibleSlots = useMemo<(ShlokaSlot | null)[]>(() => {
    const half = Math.floor(bufSize / 2);
    const out: (ShlokaSlot | null)[] = [];
    for (let d = -half; d <= half; d++) {
      out.push(windowSlots[localIdx + d] ?? null);
    }
    return out;
  }, [windowSlots, localIdx, bufSize]);

  const nudge = useCallback(
    (dir: number) => {
      dragRaw.set(dir > 0 ? -16 : 16);
      requestAnimationFrame(() => dragRaw.set(0));
    },
    [dragRaw],
  );

  const selectSlot = useCallback(
    (slot: ShlokaSlot, dir: number, quiet = false) => {
      if (slot.locus === activeLocus) return;
      if (!quiet) nudge(dir);
      if (slot.isCurrentUnit) {
        // Instant O(1) in-place update + quiet URL sync + shift the O(1) window anchor
        setLocalLocus(slot.locus);
        onSlideLocal?.(slot.locus);
        replaceQuietly(readRoute(pack.slug, slot.locus));
      } else {
        // Crossing into another chapter (e.g. 2.3.1 → 2.2.54): route cleanly
        navigate(readRoute(pack.slug, slot.locus));
      }
    },
    [activeLocus, nudge, pack.slug, onSlideLocal],
  );

  const stepBy = useCallback(
    (delta: number, quiet = false) => {
      const next = windowSlots[localIdx + delta];
      if (!next) return;
      selectSlot(next, delta > 0 ? 1 : -1, quiet);
    },
    [windowSlots, localIdx, selectSlot],
  );

  // Always-fresh ref so long-press & Shift+drag stream intervals never read stale closures
  const stepByRef = useRef(stepBy);
  stepByRef.current = stepBy;

  const streamHoldTimeoutRef = useRef<number>(0);
  const streamIntervalRef = useRef<number>(0);
  const suppressClickRef = useRef(false);

  const stopStream = useCallback(() => {
    if (streamHoldTimeoutRef.current) {
      window.clearTimeout(streamHoldTimeoutRef.current);
      streamHoldTimeoutRef.current = 0;
    }
    if (streamIntervalRef.current) {
      window.clearInterval(streamIntervalRef.current);
      streamIntervalRef.current = 0;
    }
    setStreaming(false);
  }, []);

  useEffect(() => stopStream, [stopStream]);

  // Global non-interfering Left/Right keyboard stepping (works immediately, supports smooth key-repeat)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((document.activeElement as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      stepBy(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stepBy]);

  // Non-interfering wheel: attached ONCE (uses stepByRef so it never tears down mid-scroll),
  // settles cleanly back to 0 after idle, and never fights nudge() or leaks horizontal swipe to browser history.
  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    let settleTimer = 0;
    const STEP_PX = 52;
    const COOLDOWN_MS = 80;

    const onWheel = (e: WheelEvent) => {
      const primary = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(primary) < 0.5) return;
      e.preventDefault();

      const now = performance.now();
      // If user reversed scroll direction, reset leftover accumulator immediately
      if (wheelAccumRef.current !== 0 && Math.sign(primary) !== Math.sign(wheelAccumRef.current)) {
        wheelAccumRef.current = 0;
      }
      wheelAccumRef.current += primary;
      dragRaw.set(Math.max(-18, Math.min(18, -wheelAccumRef.current * 0.28)));

      if (Math.abs(wheelAccumRef.current) >= STEP_PX && now - lastStepTsRef.current >= COOLDOWN_MS) {
        const dir = wheelAccumRef.current > 0 ? 1 : -1;
        wheelAccumRef.current = 0;
        lastStepTsRef.current = now;
        dragRaw.set(0);
        stepByRef.current(dir, true);
      }

      if (settleTimer) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        wheelAccumRef.current = 0;
        dragRaw.set(0);
        settleTimer = 0;
      }, 130);
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (settleTimer) window.clearTimeout(settleTimer);
    };
  }, [dragRaw]);

  // Zero-render pointer drag + mouse long-click hold-stream + Shift+mousedown-until-mouseup scrub stream
  const swipeRef = useRef<{
    x: number;
    y: number;
    active: boolean;
    shiftScrub: boolean;
    scrubAnchorX: number;
    stepped: boolean;
  }>({ x: 0, y: 0, active: false, shiftScrub: false, scrubAnchorX: 0, stepped: false });

  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement)?.closest("button")) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const isRail = !!(e.target as HTMLElement)?.closest(".vm-rail");
    const shiftScrub = isRail && e.shiftKey;
    swipeRef.current = {
      x: e.clientX,
      y: e.clientY,
      active: true,
      shiftScrub,
      scrubAnchorX: e.clientX,
      stepped: false,
    };

    if (shiftScrub) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      setStreaming(true);
      return;
    }

    // Long-click hold on left/right half of the top slider rail streams through the rolling buffer until mouseup
    if (isRail && railRef.current) {
      const rect = railRef.current.getBoundingClientRect();
      const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
      // Deadzone in the very center (active card); left side streams -1, right side streams +1
      const dir = rel < 0.42 ? -1 : rel > 0.58 ? 1 : 0;
      if (dir !== 0) {
        stopStream();
        streamHoldTimeoutRef.current = window.setTimeout(() => {
          swipeRef.current.stepped = true;
          suppressClickRef.current = true;
          setStreaming(true);
          stepByRef.current(dir);
          streamIntervalRef.current = window.setInterval(() => {
            stepByRef.current(dir);
          }, 135);
        }, 220);
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const s = swipeRef.current;
    if (!s.active) return;

    // Continuous Shift+drag stream over the rolling fixed-size buffer until mouseup
    if (s.shiftScrub) {
      const stepPx = 28;
      const deltaFromAnchor = e.clientX - s.scrubAnchorX;
      dragRaw.set(Math.max(-36, Math.min(36, deltaFromAnchor * 0.45)));
      if (Math.abs(deltaFromAnchor) >= stepPx) {
        const steps = Math.trunc(deltaFromAnchor / stepPx);
        s.scrubAnchorX += steps * stepPx;
        s.stepped = true;
        suppressClickRef.current = true;
        stepByRef.current(steps > 0 ? 1 : -1);
      }
      return;
    }

    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      // User started dragging; cancel pending long-click hold timer
      if (streamHoldTimeoutRef.current) {
        window.clearTimeout(streamHoldTimeoutRef.current);
        streamHoldTimeoutRef.current = 0;
      }
    }
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 4) {
      dragRaw.set(Math.max(-42, Math.min(42, dx * 0.36)));
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const s = swipeRef.current;
    stopStream();
    if (!s.active) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    s.active = false;
    dragRaw.set(0);

    if (s.stepped || s.shiftScrub) {
      if (s.stepped) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      return;
    }
    if (Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      suppressClickRef.current = true;
      stepBy(dx < 0 ? 1 : -1);
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  };

  // Zero-render 3D sphere tilt via direct CSS custom property mutation (no React setState!)
  const onSphereMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = sphereRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-ny * 15).toFixed(1)}deg`);
    el.style.setProperty("--ry", `${(nx * 15).toFixed(1)}deg`);
  };
  const onSphereLeave = () => {
    const el = sphereRef.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
  };

  const morphStyle = {
    "--vm-accent": colorSig.accent,
    "--vm-glow": colorSig.glow,
  } as CSSProperties;

  return (
    <MotionConfig reducedMotion="user">
      <div
        id="verse-mantra-plate"
        className="vm-shell"
        style={morphStyle}
        aria-label="Interactive śloka deck — use Left/Right arrow keys, drag, or scroll the śloka rail"
      >
        {/* 1. Key Interactive Rolling Fixed-Size Buffer Śloka Slider (5 / 7 / 9 slots; always pinned at top so crossing chapters never jumps) */}
        {windowSlots.length > 1 ? (
          <div className="vm-slider-wrap" style={{ "--vm-cols": bufSize } as CSSProperties}>
            <motion.nav
              ref={railRef}
              className={`vm-rail${streaming ? " is-streaming" : ""}`}
              aria-label="Continuous rolling-buffer śloka slider"
              style={{ x: dragX }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {visibleSlots.map((slot, slotIdx) => {
                if (!slot) {
                  return (
                    <span key={`empty-${slotIdx}`} className="vm-rail-item is-empty" aria-hidden="true">
                      <span className="vm-rail-num">·</span>
                    </span>
                  );
                }
                const isActive = slot.locus === activeLocus;
                const slotSp = slot.passage?.speaker ? speakerToDeva(slot.passage.speaker) : spDeva;
                const slotSig = shlokaColorSignature(slot.locus, slot.passage?.speaker ?? activeSpeaker, slot.unit);
                return (
                  <a
                    key={slot.locus}
                    href={href(readRoute(pack.slug, slot.locus))}
                    className={`vm-rail-item${isActive ? " is-active" : ""}${!slot.isCurrentUnit ? " is-cross" : ""}`}
                    style={{ "--slot-accent": slotSig.accent } as CSSProperties}
                    aria-current={isActive ? "page" : undefined}
                    onClick={(e) => {
                      if (suppressClickRef.current) {
                        e.preventDefault();
                        return;
                      }
                      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                      e.preventDefault();
                      selectSlot(slot, activeSlot && slot.seq < activeSlot.seq ? -1 : 1);
                    }}
                  >
                    <span className="vm-rail-num">
                      <span className="vm-rail-dot" aria-hidden="true" />
                      {slot.label}
                    </span>
                    <span className="vm-rail-sp" lang="sa">{slotSp}</span>
                  </a>
                );
              })}
            </motion.nav>
            <div className="vm-rail-meta">
              <span className="vm-rail-buf">
                <span>{bufSize} rolling · {Math.max(cachedCount, windowSlots.length)}/20 LRU</span>
                <span className="vm-buf-sizes" role="group" aria-label="Rolling buffer row size">
                  {([5, 7, 9] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`vm-buf-btn${bufSize === n ? " is-on" : ""}`}
                      onClick={() => setBufSize(n)}
                      aria-pressed={bufSize === n}
                      title={`Show ${n} ślokas in the rolling buffer row`}
                    >
                      {n}
                    </button>
                  ))}
                </span>
              </span>
              <span>Hold edge · Shift+drag stream · Wheel · ← →</span>
            </div>
          </div>
        ) : null}

        {/* 2. Synchronized Spoken-Mantra Landscape Plate (rock-solid position; zero DOM teardown on slide) */}
        <div
          className="vm-plate obsidian"
          aria-label={`${pack.title.en ?? pack.slug} ${verseNum} spoken mantra plate`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="vm-watermark" aria-hidden="true">
            <span className="vm-watermark-deva" lang="sa">{spDeva} उवाच</span>
            <span className="vm-watermark-num">{verseNum}</span>
          </div>

          <div className="vm-top">
            <div className="vm-speaker-pill">
              <span className="vm-speaker-dot" aria-hidden="true" />
              <span className="vm-speaker-deva" lang="sa">{spDeva} उवाच</span>
              <span className="vm-speaker-en">
                · {activeSpeaker}{activeAddressee ? ` → ${activeAddressee}` : ""}
              </span>
            </div>
            <div className="vm-top-right">
              <LocusBadge locus={activeLocus} />
              <ChantPlayer locus={activeLocus} devanagari={activePassage?.dev} />
              <span className="vm-share">{shareSlot}</span>
              {navSlot}
            </div>
          </div>

          <div className="vm-stage">
            <div className="vm-cloud">
              <span className="vm-cloud-tag">
                <span lang="sa">वाक्-मेघ · श्लोकः {toDevaNum(verseNum)}</span>
                <span>({verseNum})</span>
              </span>

              {hasDev ? (
                <blockquote className="vm-deva" lang="sa">{verseLines(activePassage!.dev!)}</blockquote>
              ) : (
                <blockquote className="vm-deva vm-deva-cue" lang="sa">
                  {spDeva} उवाच{scene.addressee ? ` — ${speakerToDeva(scene.addressee)}ं प्रति` : ""} ॥ {toDevaNum(verseNum)} ॥
                </blockquote>
              )}

              {anvayaText ? (
                <div className="vm-anvaya-inline" lang="sa">
                  <span className="vm-anvaya-tag">अन्वयक्रमः</span>
                  <p className="vm-anvaya-text">{anvayaText}</p>
                </div>
              ) : !hasDev && fallbackQuote ? (
                <p className="vm-iast" lang="sa-Latn">“{fallbackQuote}”</p>
              ) : !hasDev ? (
                <p className="vm-addr-note">
                  {activeSpeaker}{scene.addressee ? ` → ${scene.addressee}` : ""}
                  {narrator ? ` · within ${narrator}’s narration` : ""} · {scene.setting ?? unitWords} ({activeLocus}).
                </p>
              ) : null}
            </div>

            <figure className="vm-portrait">
              {hasStoredPortrait ? (
                <div
                  ref={sphereRef}
                  className="vm-portrait-ring"
                  onPointerMove={onSphereMove}
                  onPointerLeave={onSphereLeave}
                >
                  {portraitSrc ? (
                    <img src={portraitSrc} alt={activeSpeaker} className="vm-portrait-face" />
                  ) : medallion ? (
                    <Medallion name={medallion} size={140} alt={activeSpeaker} />
                  ) : null}
                  <span className="vm-sphere-gloss" aria-hidden="true" />
                </div>
              ) : (
                <button
                  type="button"
                  className="vm-portrait-ring vm-portrait-gen"
                  onClick={onGeneratePortraitClick}
                  title={`Generate ${activeSpeaker} portrait with Nano Banana from this śloka`}
                  aria-expanded={portraitPromptOpen}
                >
                  <span className="vm-gen-icon" aria-hidden="true">✦</span>
                  <span className="vm-gen-title" lang="sa">{spDeva}</span>
                  <span className="vm-gen-sub">{copiedPortrait ? "Prompt Copied ✓" : "Nano Banana"}</span>
                </button>
              )}
              <figcaption className="vm-portrait-cap" lang="sa">{spDeva} उवाच</figcaption>
            </figure>
          </div>

          {portraitPromptOpen && speakerPortraitPrompt ? (
            <div className="vm-gen-box">
              <div className="vm-gen-box-hd">
                <span>Nano Banana Portrait Prompt · {activeSpeaker}</span>
                <span className="vm-gen-copied">{copiedPortrait ? "Copied to clipboard ✓" : "Ready"}</span>
              </div>
              <pre className="vm-gen-pre">{speakerPortraitPrompt}</pre>
            </div>
          ) : null}

          {activePassage?.en ? (
            <div className="vm-tiles">
              <div className="vm-tile" lang="en">
                <div className="vm-tile-hd">
                  <span>English</span>
                  {by ? <span className="vm-tile-sub">{by.label}</span> : null}
                </div>
                <p className="vm-tile-en">{activePassage.en}</p>
              </div>
            </div>
          ) : null}

          <footer className="vm-footer">
            <span className="vm-grantha-corner">
              <span className="vm-grantha-dot" aria-hidden="true" />
              {pack.title.sa ? <span className="vm-grantha-sa" lang="sa">{pack.title.sa}</span> : null}
              <span>· {pack.title.en ?? pack.slug} · {unitWords}</span>
            </span>
            <span className="vm-brand-stamp">VIŚVARŪPA · <span lang="sa">विश्वरूप</span></span>
          </footer>
        </div>

        {/* 3. Scene Visual Stage below the śloka card: 16:9 illustration when present, or ±2 Dharma scene prompt — zero vertical jump across chapters */}
        {resolvedSceneImg ? (
          <figure className={`vm-scene${expanded ? " is-expanded" : ""}`} aria-label={scene.caption}>
            <motion.img
              src={resolvedSceneImg}
              alt={scene.caption}
              className="vm-scene-img"
              style={{ x: sceneShiftX }}
              loading="eager"
              decoding="async"
            />
            <div className="vm-scene-bar">
              <figcaption className="vm-scene-cap">{scene.caption}</figcaption>
              <button
                type="button"
                className="vm-scene-toggle"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
              >
                {expanded ? "Compact Scene" : "Expand Scene"}
              </button>
            </div>
          </figure>
        ) : dharmaPrompt ? (
          <section className="vm-scene-synth" aria-label={`Dharma scene prompt for ${activeLocus}`}>
            <div className="vm-synth-hd">
              <span className="vm-synth-badge" lang="sa">धर्म-दृश्य · ±२ श्लोक-प्रसङ्गः</span>
              <button type="button" className="vm-scene-toggle" onClick={onCopyPrompt}>
                {copiedPrompt ? "Copied ±2 Dharma Prompt ✓" : "Copy ±2 Scene Prompt"}
              </button>
            </div>
            <p className="vm-synth-dharma">{dharmaPrompt.dharmaFrame}</p>
            {dharmaPrompt.englishFeed ? (
              <blockquote className="vm-synth-feed">
                <span className="vm-synth-attr">{dharmaPrompt.scholarAttribution ?? "Public-Domain English"}</span>
                “{dharmaPrompt.englishFeed}”
              </blockquote>
            ) : null}
            {dharmaPrompt.contextWindow.length ? (
              <div className="vm-synth-ctx">
                {dharmaPrompt.contextWindow.map((line, i) => (
                  <span key={i} className={`vm-synth-chip${line.includes("[ACTIVE]") ? " is-on" : ""}`}>
                    {line.replace(" [ACTIVE]", "")}
                  </span>
                ))}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </MotionConfig>
  );
}
