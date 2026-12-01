// Dharma-congruent scene prompt synthesizer for any śloka in Viśvarūpa.
// Captures a ±2 context window (2 ślokas before + active śloka + 2 ślokas after) plus
// the aligned Public-Domain English by <scholar> (Section <n>) and the Grantha's Dharma frame,
// so newly clicked / uncached mantras never fall back to the same generic default image.
import type { GlossSection, PackIndexEntry, Passage } from "./types";
import type { ShlokaSlot } from "./shlokaWindow";

const GRANTHA_DHARMA: Record<string, string> = {
  ramayana: "Maryādā-dharma — royal duty, filial devotion, moral steadfastness, and sacred kinship in Ayodhyā and the forests of Bhārata",
  mahabharata: "Dharma-saṅkaṭa — intricate moral duty, karma-kṣetra, vows, and cosmic justice across Kurukṣetra and the courts of Hastināpura",
  "bhagavad-gita": "Yoga-dharma — niṣkāma-karma, equanimity, devotion, and cosmic revelation (Viśvarūpa) on the battlefield of Kurukṣetra",
  upanishads: "Brahmavidyā — contemplative guru-śiṣya dialogue, inner stillness, fire-altars, and realization of Ātman-Brahman",
  vedas: "Ṛta — cosmic order, luminous Vedic hymns, sacred Agni-altar, dawn (Uṣas), and rishi-vision",
  "kashmiri-shaivism": "Pratyabhijñā & Spanda — luminous consciousness, Kashmiri mountain hermitages, and non-dual Śiva-Śakti recognition",
  "yoga-sutras": "Aṣṭāṅga-yoga — disciplined meditative stillness, prāṇa, and clear citta-vṛtti-nirodha",
  "devi-mahatmya": "Śakti-dharma — radiant protective power of Mahādevī restoring cosmic balance",
  "ashtavakra-gita": "Advaita-bodha — crystalline non-dual stillness in King Janaka’s court at Mithilā",
};

const SCHOLAR_NAMES: Record<string, string> = {
  "src:kmg-en": "K. M. Ganguli",
  "src:mnd-ram-en": "M. N. Dutt",
  "src:mnd-mbh-en": "M. N. Dutt",
};

export interface SynthesizedScenePrompt {
  key: string;
  title: string;
  dharmaFrame: string;
  scholarAttribution: string | null;
  contextWindow: string[];
  englishFeed: string | null;
  prompt: string;
}

/**
 * Build a story-accurate, Dharma-congruent 16:9 illustration prompt from:
 *   - 2 ślokas before + current śloka + 2 ślokas after (±2 window)
 *   - Public-Domain English by <scholar> (Section <n>)
 *   - The Grantha's overarching Dharma context
 */
export function buildDharmaScenePrompt(opts: {
  pack: PackIndexEntry;
  unit: string;
  locus: string;
  unitWords: string;
  speaker: string;
  addressee?: string | null;
  windowSlots: ShlokaSlot[];
  activeIdx: number;
  activePassage?: Passage;
  glossList: GlossSection[];
}): SynthesizedScenePrompt {
  const { pack, unit, locus, unitWords, speaker, addressee, windowSlots, activeIdx, activePassage, glossList } = opts;
  const dharmaFrame =
    GRANTHA_DHARMA[pack.slug] ??
    "Classical Indian Dharma — authentic traditional sacred iconography, architectural serenity, and reverent storytelling";

  // Capture ±2 śloka window (2 before, current, 2 after)
  const start = Math.max(0, activeIdx - 2);
  const end = Math.min(windowSlots.length, activeIdx + 3);
  const slice = windowSlots.slice(start, end);
  const contextWindow = slice.map((s) => {
    const dev = s.locus === locus ? (activePassage?.dev ?? s.passage?.dev) : s.passage?.dev;
    const en = s.locus === locus ? (activePassage?.en ?? s.passage?.en) : s.passage?.en;
    const text = dev ? dev.slice(0, 110) : en ? en.slice(0, 110) : s.locus;
    return `${s.label}${s.locus === locus ? " [ACTIVE]" : ""}: ${text}`;
  });

  // Extract Public-Domain English feed by <scholar> - section <n>
  const g = glossList[0];
  let scholarAttribution: string | null = null;
  let englishFeed: string | null = null;
  if (g?.text) {
    const scholar = SCHOLAR_NAMES[g.src] ?? g.src;
    const secLabel = g.title ?? (g.sarga ? `Section ${g.sarga}` : `Unit ${unit}`);
    scholarAttribution = `Public-Domain English by ${scholar} · ${secLabel}`;
    // Take opening + middle narrative window from the section (up to 480 chars) for accurate scene grounding
    const clean = g.text.replace(/\s+/g, " ").trim();
    englishFeed = clean.length > 480 ? `${clean.slice(0, 477).trimEnd()}…` : clean;
  } else if (activePassage?.en) {
    englishFeed = activePassage.en.slice(0, 420);
  }

  const key = `${pack.slug}:${locus}`;
  const title = `${pack.title.en ?? pack.slug} · ${unitWords} (${locus})`;
  const promptParts = [
    `16:9 hand-painted late-1990s Yugo Sako cel-animation meets warm Indian miniature watercolor illustration for ${title}.`,
    `Dharma of the Grantha: ${dharmaFrame}.`,
    `Speaker & Scene: ${speaker}${addressee ? ` addressing ${addressee}` : ""} in ${unitWords}.`,
    contextWindow.length ? `±2 Śloka Context Window:\n${contextWindow.join("\n")}` : "",
    englishFeed
      ? `Narrative Grounding (${scholarAttribution ?? "Public-Domain English"}): "${englishFeed}"`
      : "",
    `Palette: deep obsidian shadows (#090807), warm sandstone architecture, golden oil-lamp rim light, dignified classical Indian attire. Zero text, zero letters, zero watermarks.`,
  ].filter(Boolean);

  return {
    key,
    title,
    dharmaFrame,
    scholarAttribution,
    contextWindow,
    englishFeed,
    prompt: promptParts.join("\n\n"),
  };
}

// Local persisted cache for user-generated scenes (keyed by <slug>:<locus> or <slug>:<unit>)
const LS_PREFIX = "vr-scene-img:";

export function getCachedSceneImage(slug: string, locus: string, unit: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(`${LS_PREFIX}${slug}:${locus}`) ?? localStorage.getItem(`${LS_PREFIX}${slug}:${unit}`);
  } catch {
    return null;
  }
}

export function setCachedSceneImage(slug: string, locus: string, dataUrl: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${LS_PREFIX}${slug}:${locus}`, dataUrl);
  } catch {
    // Ignore storage quota errors
  }
}
