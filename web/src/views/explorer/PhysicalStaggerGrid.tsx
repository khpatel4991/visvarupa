// Physical-distance staggered tile grid for "Ślokas linked in the graph" (Reader.tsx → section.ex-linked).
// Clicking or focusing any verse tile triggers a 60fps Web Animations API ripple whose delay is proportional
// to each tile's physical Euclidean distance from the origin tile. Compositor-only (transform + opacity)
// and respects prefers-reduced-motion.
import { useCallback, useEffect, useRef } from "react";
import { EntityChip, LocusBadge } from "../../components/Bits";
import type { EntityTable } from "../../lib/data";
import { reducedMotion } from "../../lib/motion";
import type { Passage } from "../../lib/types";
import type { Highlight } from "./common";
import "./physicalStagger.css";

interface PhysicalStaggerGridProps {
  slug: string;
  verses: [string, Passage][];
  table: EntityTable;
  active: string | null;
  pulse: string | null;
  hl: Highlight;
  heading: string;
  onSelect: (locus: string) => void;
}

const MS_PER_PX = 0.52;
const MAX_DELAY_MS = 420;

export function PhysicalStaggerGrid({
  slug,
  verses,
  table,
  active,
  pulse,
  hl,
  heading,
  onSelect,
}: PhysicalStaggerGridProps) {
  const tileRefs = useRef<Map<string, HTMLElement>>(new Map());
  const activeAnims = useRef<Animation[]>([]);
  const lastRipple = useRef<string | null>(null);

  const triggerPhysicalWave = useCallback((originLocus: string) => {
    if (reducedMotion() || typeof Element === "undefined" || typeof Element.prototype.animate !== "function") {
      return;
    }
    const originEl = tileRefs.current.get(originLocus);
    if (!originEl) return;

    // Cancel any in-flight wave so rapid clicks feel immediately responsive
    for (const anim of activeAnims.current) anim.cancel();
    activeAnims.current = [];

    const oRect = originEl.getBoundingClientRect();
    const ox = oRect.left + oRect.width / 2;
    const oy = oRect.top + oRect.height / 2;

    for (const [locus, el] of tileRefs.current.entries()) {
      const r = el.getBoundingClientRect();
      const tx = r.left + r.width / 2;
      const ty = r.top + r.height / 2;
      const dx = tx - ox;
      const dy = ty - oy;
      const dist = Math.hypot(dx, dy);

      if (locus === originLocus || dist < 1) {
        const a = el.animate(
          [
            { transform: "scale(1)" },
            { transform: "scale(1.06)", offset: 0.35 },
            { transform: "scale(0.985)", offset: 0.7 },
            { transform: "scale(1)" },
          ],
          {
            duration: 380,
            easing: "cubic-bezier(0.22, 1.2, 0.36, 1)",
          },
        );
        activeAnims.current.push(a);
        continue;
      }

      const ux = dx / dist;
      const uy = dy / dist;
      const push = Math.min(8, Math.max(3, 180 / (dist + 28)));
      const delay = Math.min(MAX_DELAY_MS, Math.round(dist * MS_PER_PX));

      const a = el.animate(
        [
          { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
          {
            transform: `translate3d(${(ux * push).toFixed(1)}px, ${(uy * push).toFixed(1)}px, 0) scale(0.93)`,
            opacity: 0.72,
            offset: 0.36,
          },
          { transform: "translate3d(0, 0, 0) scale(1.015)", opacity: 1, offset: 0.72 },
          { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
        ],
        {
          duration: 460,
          delay,
          easing: "cubic-bezier(0.22, 1.15, 0.36, 1)",
        },
      );
      activeAnims.current.push(a);
    }
  }, []);

  // Trigger a gentle physical wave when arriving on a focused ?v= verse
  useEffect(() => {
    if (!active || active === lastRipple.current) return;
    if (!tileRefs.current.has(active)) return;
    lastRipple.current = active;
    const id = requestAnimationFrame(() => triggerPhysicalWave(active));
    return () => cancelAnimationFrame(id);
  }, [active, triggerPhysicalWave]);

  useEffect(() => () => {
    for (const a of activeAnims.current) a.cancel();
  }, []);

  return (
    <section className="ex-linked ps-wrap" id="ex-linked">
      <div className="eyebrow ex-linked-hd">
        <span>{heading}</span>
        <span className="ps-hint">Click any śloka tile to ripple by physical distance</span>
      </div>
      <div className="ps-grid" role="list">
        {verses.map(([l, v]) => {
          const isOn = active === l;
          const isHl = hl.has(l);
          const shortNum = l.includes(":") ? l.split(":")[1] : l;
          const entities = (v.links ?? [])
            .map(([, idx]) => table.rows[idx])
            .filter((r): r is NonNullable<typeof r> => !!r)
            .filter((r, i, arr) => arr.findIndex((x) => x[0] === r[0]) === i)
            .slice(0, 3);

          return (
            <article
              key={l}
              id={`v-${l}`}
              role="listitem"
              ref={(el) => {
                if (el) tileRefs.current.set(l, el);
                else tileRefs.current.delete(l);
              }}
              className={`ps-tile${isOn ? " is-active" : ""}${pulse === l ? " ex-pulse" : ""}${isHl ? " is-hl" : ""}`}
              onClick={() => {
                lastRipple.current = l;
                triggerPhysicalWave(l);
                onSelect(l);
              }}
            >
              <div className="ps-tile-top">
                <LocusBadge locus={l} />
                <span className="ps-tile-n mono">{shortNum.split(".").pop()}</span>
              </div>
              {entities.length ? (
                <div className="ps-tile-ents" onClick={(e) => e.stopPropagation()}>
                  {entities.map((r) => (
                    <EntityChip key={r[0]} slug={slug} id={r[0]} label={r[1]} kind={r[2]} />
                  ))}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
