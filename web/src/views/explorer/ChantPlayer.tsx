// Compact inline Vāgdhenu neural Sanskrit chant player scaled to fit inside MantraPlate's top action strip.
// Connects via same-origin Vite proxy (/vagdhenu/v1/health & /vagdhenu/v1/narrate?text=...) to the local
// Apple Silicon MLX Vāgdhenu server on :7860. Uses preload="none" so audio is only generated on click.
import { useEffect, useMemo, useRef, useState } from "react";

const SPEEDS = [1, 0.75, 1.25] as const;

let healthPromise: Promise<boolean> | null = null;
function checkVagdhenuHealth(): Promise<boolean> {
  if (!healthPromise) {
    healthPromise = fetch("/vagdhenu/v1/health", { cache: "no-store" })
      .then((r) => r.ok)
      .catch(() => false);
  }
  return healthPromise;
}

function fmtSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const t = Math.floor(sec);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

export function ChantPlayer({ locus, devanagari }: { locus: string; devanagari?: string | null }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);

  const src = useMemo(() => {
    const clean = devanagari?.replace(/\s+/g, " ").trim();
    if (!clean) return null;
    return `/vagdhenu/v1/narrate?text=${encodeURIComponent(clean)}`;
  }, [devanagari]);

  useEffect(() => {
    let live = true;
    checkVagdhenuHealth().then((ok) => live && setOnline(ok));
    return () => {
      live = false;
    };
  }, []);

  // Reset playback state when sliding to a new śloka
  useEffect(() => {
    const a = audioRef.current;
    if (a) {
      a.pause();
      a.currentTime = 0;
    }
    setPlaying(false);
    setLoading(false);
    setFailed(false);
    setCur(0);
    setDur(0);
  }, [locus, src]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = SPEEDS[speedIdx];
  }, [speedIdx]);

  if (!src) return null;

  const toggle = async () => {
    const a = audioRef.current;
    if (!a || loading) return;
    if (playing) {
      a.pause();
      return;
    }
    setFailed(false);
    setLoading(true);
    try {
      await a.play();
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
  const state: "loading" | "playing" | "error" | "idle" = loading
    ? "loading"
    : playing
      ? "playing"
      : failed
        ? "error"
        : "idle";
  const hasAudio = dur > 0;
  const timeText =
    online === false && !hasAudio
      ? "offline"
      : loading
        ? "gen…"
        : hasAudio
          ? `${fmtSec(cur)}/${fmtSec(dur)}`
          : "0:00/0:00";

  return (
    <div
      className={`vm-chant is-${state}${online === false && !hasAudio ? " is-off" : ""}`}
      data-state={state}
      role="group"
      aria-label={`Vāgdhenu chant player for ${locus}`}
    >
      <audio
        key={src}
        ref={audioRef}
        src={src}
        preload="none"
        onPlay={() => { setPlaying(true); setLoading(false); }}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCur(0); }}
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCur(e.currentTarget.currentTime || 0)}
        onError={() => { setFailed(true); setLoading(false); setPlaying(false); }}
      />
      <button
        type="button"
        className="vm-chant-btn"
        data-state={state}
        onClick={toggle}
        aria-busy={loading || undefined}
        title={
          failed
            ? "Vāgdhenu server (:7860) unavailable — click to retry"
            : loading
              ? "Synthesizing Sanskrit chant via Vāgdhenu MLX…"
              : playing
                ? "Pause Vāgdhenu chant"
                : "Generate & play Vāgdhenu chant"
        }
        aria-label={
          loading ? "Generating chant" : playing ? "Pause chant" : failed ? "Retry chant" : "Play Vāgdhenu chant"
        }
      >
        <span className={`vm-chant-ico${loading ? " is-spin" : ""}`} aria-hidden="true">
          {loading ? "◌" : playing ? "❚❚" : failed ? "↻" : "▶"}
        </span>
        <span className="vm-chant-lbl" lang="sa">वाक्</span>
      </button>

      <input
        type="range"
        className="vm-chant-seek"
        min={0}
        max={dur || 1}
        step={0.1}
        value={cur}
        disabled={!hasAudio}
        style={{ "--p": `${pct}%` } as React.CSSProperties}
        aria-label="Seek chant position"
        onChange={(e) => {
          const v = Number(e.target.value);
          setCur(v);
          if (audioRef.current) audioRef.current.currentTime = v;
        }}
      />
      <span
        className="vm-chant-time mono"
        title={online === false && !hasAudio ? "Start Vāgdhenu MLX server on :7860" : undefined}
      >
        {timeText}
      </span>
      <button
        type="button"
        className="vm-chant-spd mono"
        onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
        title="Playback speed"
        aria-label={`Playback speed ${SPEEDS[speedIdx]}x`}
      >
        {SPEEDS[speedIdx]}×
      </button>
    </div>
  );
}
