// Static CDN-servable scene illustration & speaker-context registry (/assets/scenes/manifest.json).
// Loads once and caches in memory; falls back gracefully to each Sacred Text's copperplate art.
import { useEffect, useState } from "react";
import { fold } from "./format";

export interface SceneEntry {
  image: string;
  caption?: string;
  speaker?: string;
  addressee?: string;
  setting?: string;
  portrait?: string;
}

interface SceneManifest {
  version: number;
  cdnBase: string;
  portraits?: Record<string, string>;
  anvaya?: Record<string, string>;
  scenes: Record<string, SceneEntry>;
  packDefaults: Record<string, SceneEntry>;
}

let cached: Promise<SceneManifest | null> | null = null;

function loadSceneManifest(): Promise<SceneManifest | null> {
  if (!cached) {
    cached = fetch(`${import.meta.env.BASE_URL}assets/scenes/manifest.json`)
      .then((r) => (r.ok ? (r.json() as Promise<SceneManifest>) : null))
      .catch(() => null);
  }
  return cached;
}

export interface ResolvedScene {
  image: string | null;
  hasDedicatedScene: boolean;
  fallbackImage: string | null;
  portrait: string | null;
  anvaya: string | null;
  caption: string;
  speaker: string;
  addressee: string | null;
  setting: string | null;
}

export function useSceneContext(
  slug: string,
  unit: string,
  locus: string,
  opts: {
    frameSpeaker?: string | null;
    frameAddressee?: string | null;
    passageSpeaker?: string | null;
    sectionName?: string | null;
    unitWords: string;
    packTitle: string;
  },
): ResolvedScene {
  const [manifest, setManifest] = useState<SceneManifest | null>(null);

  useEffect(() => {
    let live = true;
    loadSceneManifest().then((m) => live && setManifest(m));
    return () => {
      live = false;
    };
  }, []);

  const exact = manifest?.scenes[`${slug}:${locus}`];
  const byUnit = manifest?.scenes[`${slug}:${unit}`];
  const def = manifest?.packDefaults[slug];

  const dedicated = exact?.image ?? byUnit?.image ?? null;
  const fallbackImage = def?.image ?? null;
  const image = dedicated;
  const hasDedicatedScene = !!dedicated;
  const speaker =
    opts.frameSpeaker ||
    opts.passageSpeaker ||
    exact?.speaker ||
    byUnit?.speaker ||
    def?.speaker ||
    opts.packTitle;
  const addressee =
    opts.frameAddressee ??
    exact?.addressee ??
    byUnit?.addressee ??
    def?.addressee ??
    null;
  const setting = exact?.setting ?? byUnit?.setting ?? def?.setting ?? null;
  const caption =
    exact?.caption ??
    byUnit?.caption ??
    [opts.unitWords, opts.sectionName, setting].filter(Boolean).join(" · ");

  const spKey = fold(speaker);
  const portrait =
    exact?.portrait ??
    byUnit?.portrait ??
    manifest?.portraits?.[spKey] ??
    Object.entries(manifest?.portraits ?? {}).find(([k]) => k.length >= 4 && spKey.includes(k))?.[1] ??
    null;

  const anvaya = manifest?.anvaya?.[locus] ?? null;

  return { image, hasDedicatedScene, fallbackImage, portrait, anvaya, caption, speaker, addressee, setting };
}
