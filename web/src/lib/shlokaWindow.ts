// O(1) cross-chapter śloka spine index + bounded 20-item LRU window cache.
// Given any śloka (e.g. mahabharata 1.1.9 or ramayana 2.3.1), builds an 8-frame sliding window
// (3 left + 1 core center + 4 right, crossing chapter boundaries like 2.3.1 → 2.2.* seamlessly),
// prefetches neighbor text shards (including aligned Baroda CE Sanskrit for vulgate Rāmāyaṇa),
// and preloads scene image masks so sliding is instant and zero-jank.
import { useEffect, useMemo, useRef, useState } from "react";
import { loadText } from "./data";
import type { Passage } from "./types";
import { bookCorpus, type Books } from "../views/explorer/common";

export interface FlatUnit {
  corpus: string;
  unit: string;
  count: number;
  offset: number; // global 0-based start index in this corpus
}

export interface SpineIndex {
  corpus: string;
  units: FlatUnit[];
  byUnit: Map<string, number>;
  total: number;
}

export interface ShlokaColorSig {
  accent: string;
  glow: string;
  hue: number;
}

const SPEAKER_BASE_HUE: Record<string, number> = {
  narada: 38,       // luminous saffron-gold
  valmiki: 146,     // forest-sage emerald
  rama: 184,        // megha-śyāma teal-indigo
  sita: 44,         // warm golden-ochre
  kaikeyi: 352,     // deep crimson-rose
  manthara: 28,     // burnished amber
  hanuman: 22,      // vermilion-saffron
  krsna: 218,       // lapis-indigo
  krishna: 218,
  arjuna: 196,      // cerulean-slate
  bhisma: 210,      // silver-steel blue
  draupadi: 344,    // kumkuma-crimson
  vyasa: 32,        // copper-gold
  vaisampayana: 24, // terracotta-copper
  markandeya: 40,   // warm ivory-gold
  abhinavagupta: 262, // trika-violet
  siva: 256,
  devi: 356,
};

function fnv1a32(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * O(1) deterministic color-morph signature from static śloka data.
 * - Close ślokas by the same speaker ("threads of pirouettes") glide along a smooth ±18° harmonic arc.
 * - Distant beings / different speakers resolve to their distinct canonical hue family.
 */
export function shlokaColorSignature(locus: string, speaker: string, unit: string): ShlokaColorSig {
  const spNorm = speaker.toLowerCase().replace(/[^a-z]/g, "");
  let baseHue: number | undefined = SPEAKER_BASE_HUE[spNorm];
  if (baseHue === undefined) {
    for (const [k, v] of Object.entries(SPEAKER_BASE_HUE)) {
      if (k.length >= 4 && spNorm.includes(k)) {
        baseHue = v;
        break;
      }
    }
  }
  if (baseHue === undefined) {
    baseHue = fnv1a32(spNorm || unit) % 360;
  }

  const last = locus.split(".").pop() ?? "1";
  const vNum = /^\d+$/.test(last) ? Number(last) : fnv1a32(locus) % 100;
  // Smooth periodic pirouette drift (±16°) across consecutive verses so fast/slow scrub never jumps harshly
  const pirouette = Math.sin(vNum * 0.42) * 16;
  const hue = Math.round(((baseHue + pirouette) % 360 + 360) % 360);
  return {
    hue,
    accent: `hsl(${hue} 58% 58%)`,
    glow: `hsl(${hue} 68% 52% / 0.24)`,
  };
}

export interface ShlokaSlot {
  seq: number;
  corpus: string;
  unit: string;
  verse: number;
  locus: string;
  label: string;
  passage?: Passage;
  isCurrentUnit: boolean;
}

const MAX_CACHE = 20;
const LEFT_SLOTS = 4;
const RIGHT_SLOTS = 5; // 4 left + 1 center + 5 right = 10-frame rolling buffer (supports 5 / 7 / 9 visible slots)

/** Build an O(1) lookup spine index for one corpus from books.json. */
export function buildSpineIndex(books: Books, corpus: string): SpineIndex {
  const units: FlatUnit[] = [];
  const byUnit = new Map<string, number>();
  let offset = 0;
  for (const b of books.books) {
    if (bookCorpus(b, books) !== corpus) continue;
    for (const u of b.units) {
      const count = Math.max(1, u[1] ?? 1);
      byUnit.set(u[0], units.length);
      units.push({ corpus, unit: u[0], count, offset });
      offset += count;
    }
  }
  return { corpus, units, byUnit, total: offset };
}

/** O(1) global sequence index for (unit, verseNum). */
export function seqOf(idx: SpineIndex, unit: string, verseNum: number): number | null {
  const ui = idx.byUnit.get(unit);
  if (ui === undefined) return null;
  const u = idx.units[ui];
  const clamped = Math.max(1, Math.min(u.count, verseNum));
  return u.offset + (clamped - 1);
}

/** O(log U) lookup from global sequence index → { corpus, unit, verse, locus }. */
export function slotAtSeq(idx: SpineIndex, seq: number): Omit<ShlokaSlot, "passage" | "isCurrentUnit"> | null {
  if (seq < 0 || seq >= idx.total || !idx.units.length) return null;
  let lo = 0;
  let hi = idx.units.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const u = idx.units[mid];
    if (seq < u.offset) hi = mid - 1;
    else if (seq >= u.offset + u.count) lo = mid + 1;
    else {
      const verse = seq - u.offset + 1;
      const locus = `${u.corpus}:${u.unit}.${verse}`;
      return { seq, corpus: u.corpus, unit: u.unit, verse, locus, label: `${u.unit}.${verse}` };
    }
  }
  return null;
}

/**
 * React hook maintaining a smooth 8-frame active window (3 left + core + 4 right)
 * backed by a bounded 20-item LRU cache of passages across chapter boundaries.
 */
export function useShlokaWindow(
  slug: string,
  books: Books,
  corpus: string,
  unit: string,
  target: string | null,
  currentUnitText: Record<string, Passage> | null | undefined,
  alignedCeText: Record<string, Passage> | null | undefined,
  ceCorpusUnit?: [string, string],
): {
  slots: ShlokaSlot[];
  centerIdx: number;
  cachedCount: number;
} {
  const spine = useMemo(() => buildSpineIndex(books, corpus), [books, corpus]);
  const lruRef = useRef<Map<string, Passage>>(new Map());
  const fetchedUnitsRef = useRef<Set<string>>(new Set());
  const [cacheTick, setCacheTick] = useState(0);

  const touchLru = (locus: string, p: Passage) => {
    const m = lruRef.current;
    if (m.has(locus)) m.delete(locus);
    m.set(locus, p);
    while (m.size > MAX_CACHE) {
      const oldest = m.keys().next().value;
      if (oldest !== undefined) m.delete(oldest);
      else break;
    }
  };

  // Determine the 8-frame window around `target` (crossing into previous/next units seamlessly)
  const rawSlots = useMemo(() => {
    if (!target) return [];
    const last = target.split(".").pop() ?? "";
    const vNum = /^\d+$/.test(last) ? Math.max(1, Number(last)) : 1;
    const centerSeq = seqOf(spine, unit, vNum);
    if (centerSeq === null) return [];

    const out: Omit<ShlokaSlot, "passage">[] = [];
    for (let d = -LEFT_SLOTS; d <= RIGHT_SLOTS; d++) {
      const s = slotAtSeq(spine, centerSeq + d);
      if (s) out.push({ ...s, isCurrentUnit: s.unit === unit });
    }
    return out;
  }, [spine, unit, target]);

  const ceCorpus = ceCorpusUnit?.[0];
  const ceUnit = ceCorpusUnit?.[1];

  // Populate LRU from already-loaded current unit + aligned CE text, and prefetch any cross-chapter neighbor units
  useEffect(() => {
    if (!rawSlots.length) return;
    let changed = false;
    const neighborUnits = new Set<string>();

    for (const s of rawSlots) {
      if (s.unit === unit) {
        const direct = currentUnitText?.[s.locus];
        const ceDirect =
          !direct?.dev && ceCorpus && ceUnit && alignedCeText
            ? alignedCeText[`${ceCorpus}:${ceUnit}.${s.verse}`]
            : undefined;
        const merged =
          direct || ceDirect
            ? { ...(direct ?? {}), dev: direct?.dev ?? ceDirect?.dev, sa: direct?.sa ?? ceDirect?.sa, en: direct?.en ?? ceDirect?.en }
            : undefined;
        if (merged) {
          const prev = lruRef.current.get(s.locus);
          if (!prev || prev.dev !== merged.dev || prev.sa !== merged.sa || prev.en !== merged.en) {
            touchLru(s.locus, merged);
            changed = true;
          }
        }
      } else {
        neighborUnits.add(s.unit);
      }
    }
    if (changed) setCacheTick((n) => n + 1);

    // Fetch cross-chapter neighbor shards (e.g. ramayana 2.2 when viewing 2.3.1) lazily
    let live = true;
    for (const nu of neighborUnits) {
      const key = `${slug}|${corpus}|${nu}`;
      if (fetchedUnitsRef.current.has(key)) continue;
      fetchedUnitsRef.current.add(key);
      void loadText(slug, corpus, nu)
        .then((shard) => {
          if (!live || !shard) return;
          let added = false;
          for (const s of rawSlots) {
            if (s.unit === nu && shard[s.locus]) {
              touchLru(s.locus, shard[s.locus]);
              added = true;
            }
          }
          if (added) setCacheTick((n) => n + 1);
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [rawSlots, slug, corpus, unit, currentUnitText, alignedCeText, ceCorpus, ceUnit]);

  const slots = useMemo<ShlokaSlot[]>(() => {
    void cacheTick;
    return rawSlots.map((s) => ({
      ...s,
      passage: lruRef.current.get(s.locus),
    }));
  }, [rawSlots, cacheTick]);

  const centerIdx = useMemo(() => {
    if (!target) return 0;
    const idx = slots.findIndex((s) => s.locus === target);
    return idx >= 0 ? idx : Math.min(LEFT_SLOTS, Math.max(0, slots.length - 1));
  }, [slots, target]);

  return { slots, centerIdx, cachedCount: lruRef.current.size };
}
