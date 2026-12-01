// The opening of Viśvarūpa (route #/): a cinematic obsidian stage in both themes.
// विश्वरूप is the dominant Devanāgarī headline, with "The Cosmic Form of Knowledge" smaller on the next row
// as the only romanized text on the hero. All Devanāgarī copy is isolated in ./devaCopy.json.
// CTA buttons show both Sanskrit and English translation on hover/focus via interestfor + popover="hint",
// and clicking the primary CTA explodes into the 3D Cosmos at 60fps via the Web Animations API.
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { Art, Emblem } from "../../components/Asset";
import { explodeIntoCosmos, preloadCosmos } from "../../lib/cosmosTransition";
import { loadIndex } from "../../lib/data";
import { fmt, halfLines } from "../../lib/format";
import { wireInterestHints } from "../../lib/hints";
import { Reveal, useCountUp, useInView, useParallax } from "../../lib/motion";
import { href } from "../../lib/router";
import type { SiteIndex } from "../../lib/types";
import copy from "./devaCopy.json";
import "./home.css";
import MiniCosmos from "./MiniCosmos";
import { total } from "./words";

export { halfLines }; // moved to lib/format (shared with the 404 page); Voices imports it from here

const DEVA_DIGITS = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];
const toDeva = (s: string) => s.replace(/[0-9]/g, (d) => DEVA_DIGITS[Number(d)]);

function citeLocusDeva(idx: SiteIndex, locus: string): string {
  const [corpus, path = ""] = locus.split(":");
  const pack = idx.packs.find((p) => p.corpora.some((c) => c.id === corpus));
  return `${pack?.title.sa ?? corpus} ${toDeva(path)}`;
}

// ───────────────────────────────────────────────────────────── armillary ring (pure SVG, transform-only spin)
const TICKS = Array.from({ length: 120 }, (_, i) => i);
function Armillary() {
  const rad = (d: number) => (d * Math.PI) / 180;
  return (
    <div className="vh-arm" aria-hidden>
      <svg viewBox="-200 -200 400 400" className="vh-arm-a">
        <circle r="197" />
        <circle r="189" />
        {TICKS.map((i) => {
          const a = rad(i * 3);
          const r0 = i % 10 === 0 ? 177 : i % 5 === 0 ? 182 : 185.5;
          return <line key={i} x1={r0 * Math.cos(a)} y1={r0 * Math.sin(a)} x2={189 * Math.cos(a)} y2={189 * Math.sin(a)} />;
        })}
        <circle r="150" className="vh-arm-dash" />
        {[0, 90, 180, 270].map((d) => (
          <path key={d} d="M0,-206 L4,-197 L0,-188 L-4,-197 Z" transform={`rotate(${d})`} className="vh-arm-orn" />
        ))}
      </svg>
      <svg viewBox="-200 -200 400 400" className="vh-arm-b">
        <ellipse rx="168" ry="58" transform="rotate(-23.4)" />
        <ellipse rx="168" ry="58" transform="rotate(66.6)" />
        <circle r="122" />
        <line x1="-168" y1="0" x2="168" y2="0" className="vh-arm-dash" />
      </svg>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── counters
function Counter({ n, label, start }: { n: number; label: string; start: boolean }) {
  const v = useCountUp(n, 1800, start);
  return (
    <li className="vh-count" lang="sa">
      <span className="num vh-num-deva" aria-hidden>{toDeva(fmt(v))}</span>
      <span className="vh-count-l" aria-hidden>{label}</span>
      <span className="sr-only">{toDeva(fmt(n))} {label}</span>
    </li>
  );
}

// ───────────────────────────────────────────────────────────── hero
export default function Hero({ onExplore }: { onExplore: () => void }) {
  const [idx, setIdx] = useState<SiteIndex | null>(null);
  const stage = useRef<HTMLElement>(null);
  const countsRef = useRef<HTMLUListElement>(null);
  const countsIn = useInView(countsRef);
  const cosmosHintId = useId();
  const textsHintId = useId();
  useParallax(stage, 16);

  useEffect(() => {
    let live = true;
    loadIndex().then((i) => live && setIdx(i)).catch(() => undefined);
    return () => { live = false; };
  }, []);

  useEffect(() => {
    wireInterestHints(stage.current ?? document);
  }, []);

  const e = idx?.epigraph ?? null;
  const counts = idx
    ? [idx.packs.length, total(idx.packs, "spine_verses"), total(idx.packs, "entities"), total(idx.packs, "edges")]
    : null;

  const onCosmosClick = (ev: MouseEvent<HTMLAnchorElement>) => {
    if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    ev.stopPropagation();
    explodeIntoCosmos(ev.currentTarget, { view: "observatory" });
  };

  return (
    <section className="vh obsidian" ref={stage} aria-labelledby="vh-title">
      <div className="vh-layer vh-centre" aria-hidden>
        <Art name="hero-visvarupa" priority sizes="100vw" engraving={false} className="vh-centre-img" />
      </div>
      <div className="vh-layer vh-arch" aria-hidden>
        <Art name="arch-torana-frame" priority sizes="100vw" engraving={false} className="vh-arch-img" />
      </div>
      <MiniCosmos idx={idx} variant="hero" className="vh-cosmos" anchor=".vh-seal" />

      <div className="vh-inner">
        <Reveal className="vh-seal" delay={0}>
          <Armillary />
          <Emblem size={120} className="on-obsidian vh-emblem" />
        </Reveal>

        <div className="vh-titles">
          <Reveal as="h1" id="vh-title" className="vh-title" lang="sa" delay={2}>{copy.title}</Reveal>
          <Reveal as="p" className="vh-sub" lang="en" delay={4}>{copy.subtitle}</Reveal>
        </div>

        <Reveal as="figure" className="vh-epi" delay={7} aria-busy={!idx} lang="sa">
          {e ? (
            <>
              <blockquote className="vh-verse">
                <p className="vh-dev" lang="sa">
                  {halfLines(e.dev, "dev").map((l, i) => <span key={i} className="vh-line">{l}</span>)}
                </p>
              </blockquote>
              <figcaption className="vh-attr">
                <span>{citeLocusDeva(idx!, e.locus)} · {citeLocusDeva(idx!, e.parallel)}</span>
              </figcaption>
            </>
          ) : idx ? null : (
            <div className="vh-epi-sk" aria-hidden><span /><span /><span /></div>
          )}
        </Reveal>

        <Reveal className="vh-counts-wrap" delay={10}>
          <ul className="vh-counts" ref={countsRef} aria-label={copy.countsAria}>
            {counts
              ? counts.map((n, i) => <Counter key={copy.counts[i]} n={n} label={copy.counts[i]} start={countsIn} />)
              : copy.counts.map((l) => (
                  <li key={l} className="vh-count" lang="sa">
                    <span className="num vh-count-sk" aria-hidden />
                    <span className="vh-count-l">{l}</span>
                  </li>
                ))}
          </ul>
        </Reveal>

        <Reveal className="vh-ctas" delay={13}>
          <a
            className="vh-cta sheen"
            href={href({ view: "observatory" })}
            lang="sa"
            onPointerEnter={preloadCosmos}
            onFocus={preloadCosmos}
            onClick={onCosmosClick}
            {...({ interestfor: cosmosHintId } as Record<string, string>)}
          >
            <span>{copy.ctaCosmos.sa}</span>
            <span className="vh-cta-arrow" aria-hidden>→</span>
          </a>
          <div id={cosmosHintId} className="vh-hint" {...({ popover: "hint" } as Record<string, string>)}>
            <span className="vh-hint-sa" lang="sa">{copy.ctaCosmos.sa}</span>
            <span className="vh-hint-en" lang="en">{copy.ctaCosmos.en}</span>
          </div>

          <button
            type="button"
            className="vh-cta-2"
            lang="sa"
            onClick={onExplore}
            {...({ interestfor: textsHintId } as Record<string, string>)}
          >
            <span>{copy.ctaTexts.sa}</span>
            <span aria-hidden>↓</span>
          </button>
          <div id={textsHintId} className="vh-hint" {...({ popover: "hint" } as Record<string, string>)}>
            <span className="vh-hint-sa" lang="sa">{copy.ctaTexts.sa}</span>
            <span className="vh-hint-en" lang="en">{copy.ctaTexts.en}</span>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
