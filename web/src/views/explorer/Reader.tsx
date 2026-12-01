// Level 4 – the reader for one chapter / unit. A speaker lane in the margin (narrative frames for the epics,
// verse speakers for the Gītā); the text column shows Devanāgarī + IAST for packs with passages, the public-domain
// English gloss for the epics (the critical-edition Sanskrit is cited by address and quotation only), and verse
// addresses with their linked entities everywhere. Textual bridges add parallels in other packs.
//
// Verse focus: a reader link always carries the exact verse (?v=, lib/data readRoute). The reading column then opens
// with a "Cited verse" card – position in the unit, speaker frame, every entity linked to that verse (ṛṣi · devatā ·
// chandas for the Vedas, tattva · upāya for Trika), karma-chain quotations, the public-domain gloss section it falls
// in and the source archive – and, when the verse has a row on the page, scrolls to it and pulses it once in gold.
// Multi-corpus packs (Vedas rv/av/yv, Rāmāyaṇa vr/vr-ce) resolve the corpus from the verse or from "av:1.1" reads.
import { Fragment, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { titled, useTitle } from "../../lib/title";
import NotFound from "../../pages/NotFound";
import { EntityChip, Loading, LocusBadge, Pill } from "../../components/Bits";
import { CrossText } from "../../components/CrossText";
import { ShareActions } from "../../components/ShareCard";
import { englishBy, spanOf, TRANSLATOR, type EnglishBy } from "../../lib/attribution";
import { packAccent, type BookplateSpec } from "../../lib/bookplateCard";
import {
  entityTable, loadBooks, loadChains, loadFrames, loadGloss, loadIndex, loadManifest, loadText, loadTextual, packBySlug,
  readRoute, sortKey, cmp, unitOf, type EntityTable,
} from "../../lib/data";
import { fmt, fold, humanPred, packColor } from "../../lib/format";
import { canonicalUrl, href, navigate } from "../../lib/router";
import { useUI } from "../../lib/store";
import type { Chain, ChainLink, FrameRow, GlossSection, PackIndexEntry, Passage, SiteIndex, TextualLink } from "../../lib/types";
import {
  bookCorpus, bookNo, cleanSection, corpusLevels, corpusTitle, ExBar, Failure, isLocus, levelName, normLocus, paragraphs,
  pkStyle, prefersReducedMotion, rangeLabel, splitRead, unitInRange, unitLevelName, unitRoute, useHighlight, useLoad,
  verseLevelName, verseLines, type BookInfo, type Books, type Crumb, type Highlight, type ManifestX, type SourceRef,
} from "./common";
import { dedupeSections } from "./Shelf";
import { MantraPlate, toDevaNum } from "./MantraPlate";
import { PhysicalStaggerGrid } from "./PhysicalStaggerGrid";
import { useSceneContext } from "../../lib/sceneRegistry";
import { useShlokaWindow, type ShlokaSlot } from "../../lib/shlokaWindow";
import { anukramani, dedupeSeers, seerTitle, type AnukPart, type Seer } from "./vedic";

export default function Reader({ slug, unit, locus }: { slug: string; unit: string; locus?: string }) {
  const base = useLoad(`reader|${slug}`, () =>
    Promise.all([packBySlug(slug), loadBooks(slug), entityTable(slug), loadManifest(slug), loadIndex()]));
  if (base.error) return <div className="page ex"><Failure what={`the reader for ${slug}`} error={base.error} /></div>;
  if (!base.data) {
    return (
      <div className="page ex">
        <div className="skeleton" style={{ height: 18, width: 320, marginBottom: 40 }} />
        <Loading h={110} />
        <div style={{ height: 32 }} />
        <Loading h={480} />
      </div>
    );
  }
  const [pack, books, table, manifest, index] = base.data;
  return <ReaderBody pack={pack} books={books} table={table} manifest={manifest} index={index} read={unit} locus={locus} />;
}

interface Seg {
  from: string;
  to: string;
  speaker: string | null;
  addressee: string | null;
  depth: number;
  narrator: string | null;
}
interface Pos {
  bi: number;
  ui: number;
  path: string;
  corpus: string;
}
const INVERSE: Record<string, string> = {
  CONTAINS_TEXT: "contained in", RETELLS: "retold in", QUOTES: "quoted in", COMMENTS_ON: "commented on in",
};
const parLabel = (x: Par) => (x.inverse ? INVERSE[x.p] ?? `${humanPred(x.p)} (from)` : humanPred(x.p));

interface Par {
  inverse?: boolean;
  mine: string;
  other: string;
  otherTo?: string;
  p: string;
  why?: string;
  kind?: string;
}

const SOURCES: Record<string, string> = {
  "src:kmg-en": "K. M. Ganguli’s English translation (public domain)",
  "src:mnd-ram-en": "M. N. Dutt’s English translation (public domain)",
  "src:mnd-mbh-en": "M. N. Dutt’s English translation (public domain)",
};
const EDITIONS: Record<string, string> = {
  mbh: "The Sanskrit of the BORI Critical Edition is not reproduced here",
  ram: "The Sanskrit of the Vālmīki Rāmāyaṇa (RSVP / IIT Kanpur) is not reproduced here",
};
/** the verse-level English's attribution for a share card: a study rendering reads "Study rendering · Viśvarūpa";
 *  a translation, its translator ("… tr. Swami Vivekananda; …" or the source's author → "Swami Vivekananda (tr.)") */
function translatorOf(sources: SourceRef[] | undefined, p: Passage | undefined): string | undefined {
  const by = englishBy(p?.gloss, sources);
  if (!by) return undefined;
  return by.study || !by.translator ? by.name : `${by.name} (tr.)`;
}

function ReaderBody({ pack, books, table, manifest, index, read, locus }: {
  pack: PackIndexEntry; books: Books; table: EntityTable; manifest: ManifestX; index: SiteIndex; read: string; locus?: string;
}) {
  const slug = pack.slug;
  const hl = useHighlight();
  const { openDrawer } = useUI();
  const target = locus ? normLocus(locus) : null;
  const [readCorpus, unit] = splitRead(read);
  const owns = (c: string | null | undefined): c is string => !!c && pack.corpora.some((x) => x.id === c);
  const lc = target?.split(":")[0];
  const corpus = owns(lc) ? lc : owns(readCorpus) ? readCorpus : books.corpus ?? pack.corpora[0]?.id ?? "";
  const levels = corpusLevels(pack, books, corpus);
  const multi = pack.corpora.length > 1;

  // position in the spine (per corpus), and prev / next units of the same corpus
  const flat = useMemo<Pos[]>(() => books.books.flatMap((b, bi) => b.units.map((u, ui) => ({ bi, ui, path: u[0], corpus: bookCorpus(b, books) }))), [books]);
  const at = flat.findIndex((x) => x.corpus === corpus && x.path === unit);
  const pos = at >= 0 ? flat[at] : null;
  const book: BookInfo | null = pos ? books.books[pos.bi] : null;
  const urow = pos && book ? book.units[pos.ui] : null;
  const prev = at > 0 && flat[at - 1].corpus === corpus ? flat[at - 1] : null;
  const next = at >= 0 && at < flat.length - 1 && flat[at + 1].corpus === corpus ? flat[at + 1] : null;
  const unitLabel = (x: Pos) => books.books[x.bi].units[x.ui][2] ?? `${x.corpus}:${x.path}`;
  const unitTo = (x: Pos) => unitRoute(slug, books, x.corpus, x.path);

  // data for this unit
  // a unit outside the spine has no shard: never request it (the host answers /data misses with a real 404)
  const text = useLoad(pos ? `text|${slug}|${corpus}|${unit}` : null, () => loadText(slug, corpus, unit).catch(() => null));
  const bno = book ? bookNo(book) : null;
  const frameBook = bno && manifest.frame_books.includes(bno) ? bno : null;
  const frames = useLoad(frameBook ? `frames|${slug}|${frameBook}` : null, () => loadFrames(slug, frameBook!));
  const glossNames = book?.gloss[unit] ?? [];
  const gloss = useLoad(glossNames.length ? `gloss|${slug}|${glossNames.join(",")}` : null,
    () => Promise.all(glossNames.map((n) => loadGloss(slug, n).catch(() => null))));
  const pairs = Object.keys(index.bridges.textual_by_pair).filter((k) => k.split("~").includes(pack.id));
  const textual = useLoad(pairs.length ? `textual|${pairs.join(",")}` : null,
    () => Promise.all(pairs.map((p) => loadTextual(p).catch(() => [] as TextualLink[]))).then((xs) => xs.flat()));
  const chains = useLoad(target && pack.counts.karma_chains ? `chains|${slug}` : null, () => loadChains(slug).catch(() => null));

  const verses = useMemo(() => {
    const t = text.data;
    if (!t) return [] as [string, Passage][];
    return Object.entries(t).sort((a, b) => cmp(sortKey(a[0]), sortKey(b[0])));
  }, [text.data]);
  const verseSet = useMemo(() => new Set(verses.map(([l]) => l)), [verses]);
  const full = verses.some(([, v]) => v.dev || v.sa);
  // the reading layers this chapter carries (its verses and the cited verse), and the reader's choice among them
  const avail = useMemo<Layers>(() => {
    const ps = verses.map(([, v]) => v);
    const fp = target ? text.data?.[target] : undefined;
    if (fp) ps.push(fp);
    return { dev: ps.some((v) => !!v.dev), sa: ps.some((v) => !!v.sa), en: ps.some((v) => !!v.en) };
  }, [verses, text.data, target]);
  const [chosen, setChosen] = useReadingLayers();
  const shown = effectiveLayers(chosen, avail);
  const hasLayers = LAYERS.some((k) => avail[k]);

  const segs = useMemo<Seg[]>(() => {
    if (frames.data) {
      return frames.data
        .filter((r: FrameRow) => r[0].startsWith(`${corpus}:`) && unitOf(r[0]) === unit)
        .sort((a, b) => cmp(sortKey(a[0]), sortKey(b[0])))
        .map((r) => ({ from: r[0], to: r[1], speaker: r[2] ?? r[3], addressee: r[4], depth: r[5], narrator: r[6] }));
    }
    // verse-level speakers (the Gītā): consecutive runs become segments
    const out: Seg[] = [];
    for (const [l, v] of verses) {
      if (!v.speaker) continue;
      const who = v.speaker.includes("/") ? table.label(v.speaker) : v.speaker;
      const last = out[out.length - 1];
      if (last && last.speaker === who) last.to = l;
      else out.push({ from: l, to: l, speaker: who, addressee: null, depth: 0, narrator: null });
    }
    return out;
  }, [frames.data, verses, corpus, unit, table]);

  const pars = useMemo(() => collectParallels(textual.data ?? [], corpus, unit), [textual.data, corpus, unit]);
  const hasPars = pars.unitLevel.length > 0 || pars.byOtherUnit.length > 0;
  // entities most often linked by this unit's verses (aggregated from the text shard's links)
  const topLinked = useMemo(() => {
    const c = new Map<number, number>();
    for (const [, v] of verses) for (const [, i] of v.links ?? []) c.set(i, (c.get(i) ?? 0) + 1);
    // one seer recorded under two names counts once (the better-ranked entity; both ids in its tooltip)
    const seers = new Map<number, Seer>();
    for (const s of dedupeSeers([...c.keys()].filter((i) => table.rows[i]?.[3] === "rishi"), table)) {
      for (const a of s.also) { c.set(s.i, Math.max(c.get(s.i) ?? 0, c.get(a) ?? 0)); c.delete(a); }
      if (s.also.length) seers.set(s.i, s);
    }
    return [...c.entries()].filter(([i]) => table.rows[i]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 14)
      .map(([i, n]) => [i, n, seers.get(i)] as const);
  }, [verses, table]);
  const sections = useMemo(() => dedupeSections(books.sections).filter((s) =>
    s.from.startsWith(`${corpus}:`) && unitInRange(unit, unitOf(s.from), unitOf(s.to))), [books, corpus, unit]);

  // Default featured śloka when viewing a chapter page without ?v= (e.g. /explore/mahabharata/read/3.283)
  // so the chapter always highlights its opening/lead śloka in MantraPlate.
  const leadTarget = target ?? verses[0]?.[0] ?? (urow?.[1] ? `${corpus}:${unit}.1` : null);
  // ---- verse focus: scroll to the verse once the page has settled, pulse it (static under reduced motion) ----
  const [active, setActive] = useState<string | null>(leadTarget);
  // below 1024 px the speaker lane and "Across the canon" fold into two accordion pills above the text
  const [companion, setCompanion] = useState<"lane" | "canon" | null>(null);
  const toggleCompanion = (k: "lane" | "canon") => setCompanion((c) => (c === k ? null : k));
  const [pulse, setPulse] = useState<string | null>(null);
  const cardRef = useRef<HTMLElement>(null);
  useEffect(() => setActive(leadTarget), [leadTarget]);
  const settled = !text.loading && !gloss.loading && !frames.loading;
  useEffect(() => {
    if (!target || !settled) return;
    let t = 0;
    const id = requestAnimationFrame(() => {
      const plate = document.getElementById("verse-mantra-plate") ?? cardRef.current;
      const row = full ? document.getElementById(`v-${target}`) : null;
      const el = plate ?? row;
      if (!el) return;
      const smooth = prefersReducedMotion() ? "auto" : "smooth";
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.top > innerHeight * 0.45) {
        el.scrollIntoView({ block: "start", behavior: smooth });
      }
      if (row) {
        setPulse(target);
        t = window.setTimeout(() => setPulse(null), 3600);
      }
    });
    return () => { cancelAnimationFrame(id); clearTimeout(t); };
  }, [target, settled, full]);

  const jump = (l: string) => {
    const el = document.getElementById(`v-${normLocus(l)}`);
    if (el) {
      setActive(normLocus(l));
      el.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    } else openDrawer({ type: "locus", locus: l });
  };

  // ---- naming (per corpus: Vedas rv maṇḍala/sūkta, av kāṇḍa/sūkta, yv adhyāya; epics parvan/adhyāya, kāṇḍa/sarga …)
  const lvl0 = levelName(levels[0]);
  const unitLvl = unitLevelName(unit, corpus, levels, books.sections);
  const unitLvls = unitLevelName(unit, corpus, levels, books.sections, true);
  const cTitle = corpusTitle(pack, corpus);
  const bookLabel = book
    ? (/^\d+$/.test(bno!) && !book.name.startsWith(lvl0) ? `${lvl0} ${bno} · ${book.name}` : book.name)
    : cTitle;
  const title = urow?.[2] ?? (book && book.units.length === 1 ? book.name : `${unitLvl} ${unit.split(".").pop()}`);
  useTitle(pos ? titled(title, pack.title.en ?? slug) : null);
  const crumbs: Crumb[] = [
    { label: "Canon", to: { view: "explore" } },
    { label: pack.title.en ?? slug, to: { view: "explore", slug } },
  ];
  if (book) crumbs.push({ label: multi && corpus !== books.corpus ? `${book.name} · ${corpus}` : book.name, to: { view: "explore", slug, book: book.n } });
  if (!book || book.units.length > 1 || urow?.[2] !== book.name) crumbs.push({ label: urow?.[2] ?? `${corpus}:${unit}` });
  const verseCount = urow?.[1] ?? (verses.length || null);
  // the edition note names the spine edition; a secondary corpus (e.g. the Baroda CE Rāmāyaṇa) is named by its own title
  const edition = corpus === books.corpus || !multi ? EDITIONS[pack.id] : EDITIONS[pack.id] ? `The Sanskrit of the ${cTitle} is not reproduced here` : undefined;
  const glossList = gloss.data?.filter((g): g is GlossSection => !!g) ?? [];
  const eyebrow = [multi && cTitle !== bookLabel ? cTitle : null, bookLabel].filter(Boolean).join(" · ");
  // a verse row's bookplate card (Save Card): only the data on the page – the verse, its speaker and its parallels
  const verseCard = (l: string, v: Passage): BookplateSpec => ({
    type: "verse", locus: l, slug, packTitle: pack.title.en ?? slug, accent: packAccent(slug),
    dev: v.dev, iast: v.sa, en: v.en, enBy: v.en ? translatorOf(manifest.sources, v) : undefined,
    speaker: v.speaker ? (v.speaker.includes("/") ? table.label(v.speaker) : v.speaker) : segs.find((x) => inSeg(l, x))?.speaker ?? undefined,
    unitLabel: [title, bookLabel !== title ? bookLabel : null].filter(Boolean).join(" · "),
    bridges: pars.byVerse.get(l)?.map((x) => x.other),
  });
  // Rāmāyaṇa: a vulgate sarga (cited, not reproduced) points to the Baroda CE sargas its English also translates –
  // where the Sanskrit itself can be read (CE text, CC BY 4.0) – and a CE sarga points back to its vulgate sarga.
  const seen = new Set<string>();
  const alsoIn: [string, string][] = [];
  for (const g of glossList) {
    const pairs: [string, string][] = corpus === books.corpus
      ? Object.entries(g.aligned ?? {}).flatMap(([c, us]) => us.map((u) => [c, u] as [string, string]))
      : g.sarga && g.aligned?.[corpus] && books.corpus ? [[books.corpus, g.sarga]] : [];
    for (const [c, u] of pairs) if (owns(c) && !seen.has(`${c}:${u}`)) { seen.add(`${c}:${u}`); alsoIn.push([c, u]); }
  }
  // When reading a vulgate Rāmāyaṇa sarga without bundled Sanskrit, also load its aligned Baroda CE Sanskrit shard;
  // or when viewing a verse with a PARALLEL bridge to a redistributable pack (e.g. mbh:6.31.15 ↔ bg:9.15),
  // load that parallel pack's Sanskrit shard so MantraPlate renders the full Devanāgarī śloka + अन्वयक्रमः.
  const activeFocus = active ?? leadTarget;
  const ceMatch = !full ? alsoIn.find(([c]) => c === "vr-ce") : undefined;
  const parMatch = useMemo<{ slug: string; corpus: string; unit: string; locus: string } | null>(() => {
    if (full || ceMatch || !activeFocus) return null;
    const par = pars.byVerse.get(activeFocus)?.find((x) => x.p === "PARALLEL");
    if (!par) return null;
    const pCorpus = par.other.split(":")[0];
    const pPack = index.packs.find((p) => p.has_passages && p.corpora.some((c) => c.id === pCorpus));
    if (!pPack) return null;
    return { slug: pPack.slug, corpus: pCorpus, unit: unitOf(par.other), locus: par.other };
  }, [full, ceMatch, activeFocus, pars.byVerse, index.packs]);

  const extShardKey = ceMatch
    ? `text|${slug}|${ceMatch[0]}|${ceMatch[1]}`
    : parMatch
      ? `text|${parMatch.slug}|${parMatch.corpus}|${parMatch.unit}`
      : null;
  const extText = useLoad(extShardKey, () => {
    if (ceMatch) return loadText(slug, ceMatch[0], ceMatch[1]).catch(() => null);
    if (parMatch) return loadText(parMatch.slug, parMatch.corpus, parMatch.unit).catch(() => null);
    return Promise.resolve(null);
  });

  const alignedPassage = useMemo<Passage | undefined>(() => {
    if (!activeFocus || !extText.data) return undefined;
    if (parMatch) {
      const hit = extText.data[parMatch.locus];
      if (hit?.dev || hit?.sa) return hit;
    }
    if (ceMatch) {
      const vNo = activeFocus.split(".").pop() ?? "";
      const direct = extText.data[`${ceMatch[0]}:${ceMatch[1]}.${vNo}`];
      if (direct?.dev || direct?.sa) return direct;
      const entries = Object.entries(extText.data).sort((a, b) => cmp(sortKey(a[0]), sortKey(b[0])));
      if (!entries.length) return undefined;
      const num = Number(vNo);
      if (!Number.isFinite(num)) return entries[0][1];
      const idx = Math.max(0, Math.min(entries.length - 1, num - 1));
      return entries[idx]?.[1];
    }
    return undefined;
  }, [activeFocus, ceMatch, parMatch, extText.data]);

  const extTuple = useMemo<[string, string] | undefined>(
    () => (ceMatch ? ceMatch : parMatch ? [parMatch.corpus, parMatch.unit] : undefined),
    [ceMatch?.[0], ceMatch?.[1], parMatch?.corpus, parMatch?.unit], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const { slots: windowSlots, centerIdx, cachedCount } = useShlokaWindow(
    slug,
    books,
    corpus,
    unit,
    activeFocus,
    text.data,
    extText.data,
    extTuple,
  );

  // a hand-made or stale link whose ?v= verse is real but whose unit path is not (…/read/1?v=ks:ph.1): open the
  // verse's own unit instead (replace, so Back skips the wrong address)
  const fix = !pos && target ? readRoute(slug, target) : null;
  const fixable = !!fix && flat.some((x) => x.corpus === target!.split(":")[0] && x.path === fix.read);
  useEffect(() => {
    if (fixable && fix) navigate(fix, { replace: true });
  }, [fixable]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pos && fixable) return <Loading h={480} />;
  // a unit the spine does not hold (every compiled text shard is a unit of books.json) is a 404, not an empty page
  if (!pos) {
    const inCorpus = flat.filter((x) => x.corpus === corpus);
    const first = inCorpus[0], last = inCorpus[inCorpus.length - 1];
    const lvl = unitLvl.toLowerCase();
    return (
      <NotFound path={location.pathname} eyebrow={`404 · No such ${lvl}`} docTitle={`${unitLvl} not found`}
        title={<>No {lvl} “{unit}” here.</>}
        lede={<>{pack.title.en} holds {fmt(inCorpus.length)} {inCorpus.length === 1 ? lvl : unitLvls.toLowerCase()}, and none
          is numbered <code className="nf-path">{unit}</code>.</>}
        suggestions={[
          ...(first ? [{ label: unitLabel(first), href: href(unitTo(first)), meta: `first · ${first.path}` }] : []),
          ...(last && last !== first ? [{ label: unitLabel(last), href: href(unitTo(last)), meta: `last · ${last.path}` }] : []),
          { label: pack.title.en ?? slug, href: href({ view: "explore", slug }), meta: "Sacred Text" },
        ]} />
    );
  }
  return (
    <div className="page ex" style={pkStyle(slug)}>
      <ExBar crumbs={crumbs} level="Reader" />

      {leadTarget ? (
        <VerseFocus cardRef={cardRef} pack={pack} table={table} manifest={manifest} corpus={corpus} unit={unit} shown={shown}
          target={leadTarget} explicit={!!target} levels={levels} unitLvl={unitLvl} unitName={urow?.[2] ?? null} bookName={book?.name ?? null}
          sectionName={sections[0] ? cleanSection(sections[0].name) : null}
          count={urow?.[1] ?? null} passage={text.data?.[leadTarget]} alignedPassage={alignedPassage} textLoading={text.loading}
          frame={segs.find((s) => inSeg(leadTarget, s)) ?? null} gloss={glossList} glossLoading={gloss.loading}
          chains={chains.data?.chains ?? []} hl={hl} parallels={pars.byVerse.get(leadTarget)?.map((x) => x.other)}
          windowSlots={windowSlots} centerIdx={centerIdx} cachedCount={cachedCount}
          onSlideLocal={setActive}
          onClear={() => navigate(unitRoute(slug, books, corpus, unit), { replace: true })} />
      ) : null}

      <header className="ex-readhead">
        <div className="stack" style={{ gap: 10 }}>
          <div className="eyebrow">
            {pack.title.sa ? <><span lang="sa" className="ex-head-sa">{pack.title.sa}</span>{" · "}</> : null}
            {eyebrow}{" · "}<span className="mono ex-addr">{corpus}:{unit}</span>
          </div>
          <h1 className="display-1">
            {title}
            <span className="ex-title-deva" lang="sa"> · {toDevaNum(unit)}</span>
          </h1>
          <div className="row">
            {verseCount ? <span className="ex-stat"><span className="num">{fmt(verseCount)}</span> {verseLevelName(levels, verseCount !== 1).toLowerCase()} · <span lang="sa">{toDevaNum(String(verseCount))} श्लोकाः</span></span> : null}
            {sections.map((s) => (
              <Pill key={s.name + s.from} kind={s.kind === "embedded-text" ? "bridge" : undefined}>
                {cleanSection(s.name)} · {s.kind === "embedded-text" ? "embedded text" : s.kind}
              </Pill>
            ))}
          </div>
        </div>
        <Pager prev={prev} next={next} label={unitLabel} to={unitTo} />
      </header>

      <div className={`ex-reader${segs.length || frames.loading ? " has-lane" : ""}`}>
        <div className="ex-rdrawers" role="group" aria-label="Chapter companions">
          {segs.length || frames.loading ? (
            <button className={`ex-rdrawer${companion === "lane" ? " on" : ""}`} aria-expanded={companion === "lane"} aria-controls="ex-lane"
              onClick={() => toggleCompanion("lane")}>
              Speakers <span className="n">({frames.loading ? "…" : fmt(segs.length)})</span><span className="chev" aria-hidden>▾</span>
            </button>
          ) : null}
          <button className={`ex-rdrawer${companion === "canon" ? " on" : ""}`} aria-expanded={companion === "canon"} aria-controls="ex-canon"
            onClick={() => toggleCompanion("canon")}>
            Cross-Text Links <span className="n">({textual.loading ? "…" : fmt(pars.unitLevel.length + pars.byOtherUnit.reduce((a, x) => a + x.count, 0))})</span>
            <span className="chev" aria-hidden>▾</span>
          </button>
        </div>
        {segs.length || frames.loading ? (
          <aside id="ex-lane" className={`ex-lane${companion === "lane" ? " is-open" : ""}`} aria-label="Speakers">
            <div className="eyebrow ex-lane-hd">{frames.data ? "Narrative frames" : "Speakers"}</div>
            {frames.loading ? <Loading h={140} /> : (
              <ol>
                {segs.map((s, i) => {
                  const on = !!active && inSeg(active, s);
                  return (
                    <li key={i} className={`ex-seg${on ? " on" : ""}`} style={{ paddingLeft: 10 + Math.min(4, Math.max(0, s.depth - 1)) * 10 }}>
                      <button className="mono ex-seg-range" onClick={() => jump(s.from)} title="Go to this passage">
                        {rangeLabel(s.from, s.to)}
                      </button>
                      <div className="ex-seg-who">
                        <span className="serif">{s.speaker ?? "Narration"}</span>
                        {s.addressee ? <><span className="ex-arrow">→</span><span className="serif">{s.addressee}</span></> : null}
                      </div>
                      {s.narrator ? <div className="small muted">within {s.narrator}’s narration</div> : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </aside>
        ) : null}

        <div className="ex-text">
          {hasLayers ? <LayerToggle avail={avail} shown={shown} onToggle={(k) => setChosen(toggled(chosen, avail, k))} /> : null}

          {full ? (
            <>
            {glossList.length ? (
              <JumpPills items={[["ex-verses", "Sanskrit verses", "↑"], ["gloss-0", `${TRANSLATOR[glossList[0].src] ?? "English"} · English`, "↓"]]} />
            ) : null}
            {alsoIn.length ? <AlsoIn slug={slug} books={books} pack={pack} items={alsoIn} sanskrit={false} /> : null}
            <div className="ex-verses" id="ex-verses">
              {verses.map(([l, v], i) => {
                const prevSpeaker = i > 0 ? verses[i - 1][1].speaker : undefined;
                const showSpeaker = v.speaker && v.speaker !== prevSpeaker;
                return (
                  <article key={l} id={`v-${l}`} className={`ex-verse${active === l ? " on" : ""}${pulse === l ? " ex-pulse" : ""}${hl.has(l) ? " hl" : ""}`}>
                    <div className="ex-verse-addr">
                      <LocusBadge locus={l} />
                      {v.meter ? <span className="ex-meter">{v.meter}</span> : null}
                      <ShareActions compact what="verse" spec={() => verseCard(l, v)} url={canonicalUrl(readRoute(slug, l))} />
                    </div>
                    <div className="ex-verse-body">
                      {showSpeaker ? <div className="ex-verse-speaker">{v.speaker!.includes("/") ? table.label(v.speaker!) : v.speaker} said</div> : null}
                      {typeof v.props?.name === "string" ? <div className="ex-verse-speaker">{v.props.name as string}</div> : null}
                      <SacredText p={v} shown={shown} by={v.en ? englishBy(v.gloss, manifest.sources) : null}
                        anuk={v.en ? null : anukramani(v.links, table)} span={spanIn(l, v, verseSet)} />
                      {typeof v.props?.takeaway === "string" ? (
                        <p className="ex-takeaway">{v.props.takeaway as string}
                          {typeof v.props.takeaway_basis === "string" ? <span className="muted"> · {v.props.takeaway_basis as string}</span> : null}</p>
                      ) : null}
                      <Links slug={slug} links={v.links} table={table} hl={hl} />
                      <VersePars list={pars.byVerse.get(l)} />
                    </div>
                  </article>
                );
              })}
            </div>
            {glossList.length ? (
              <p className="ex-licence ex-licence-after">
                The English below is {TRANSLATOR[glossList[0].src] ?? "a public-domain translator"}’s public-domain translation of the
                matching vulgate sarga, aligned by sarga through the verse concordance, not verse by verse.
              </p>
            ) : null}
            {glossList.map((g, i) => <Gloss key={g.ref + g.src} g={g} id={`gloss-${i}`} slug={slug} unit={unit} sources={manifest.sources} via={corpus !== books.corpus} />)}
            </>
          ) : (
            <>
              {edition || (!pack.has_passages && !text.loading) ? (
                <p className="ex-licence">
                  {edition
                    ? `${edition}; verses are cited by address and short quotation on each edge.`
                    : "The Sanskrit text is not bundled with this pack; its verses are cited by address, with the entities each one is linked to."}
                  {glossList.length ? " The English below is a public-domain gloss aligned by section, not by verse." : null}
                </p>
              ) : null}
              {alsoIn.length ? <AlsoIn slug={slug} books={books} pack={pack} items={alsoIn} sanskrit /> : null}
              {glossList.length && verses.length ? <JumpPills items={[["gloss-0", "English chapter text", "↑"], ["ex-linked", "Cited verses", "↓"]]} /> : null}
              {gloss.loading ? <Loading h={360} label="Loading the public-domain gloss…" /> : null}
              {glossList.map((g, i) => <Gloss key={g.ref + g.src} g={g} id={`gloss-${i}`} slug={slug} unit={unit} sources={manifest.sources} />)}
              {text.loading ? <Loading h={120} /> : null}
              {verses.length ? (
                <PhysicalStaggerGrid
                  slug={slug}
                  verses={verses}
                  table={table}
                  active={active}
                  pulse={pulse}
                  hl={hl}
                  heading={`${verseLevelName(levels, true)} linked in the graph · ${verses.length}`}
                  onSelect={(l) => {
                    setActive(l);
                    navigate(readRoute(slug, l));
                    requestAnimationFrame(() => {
                      document.getElementById("verse-mantra-plate")?.scrollIntoView({
                        behavior: prefersReducedMotion() ? "auto" : "smooth",
                        block: "start",
                      });
                    });
                  }}
                />
              ) : null}
              {!text.loading && !gloss.loading && !verses.length && !glossList.length ? (
                <VerseIndex slug={slug} corpus={corpus} unit={unit} count={urow?.[1] ?? 0} active={active} pulse={pulse}
                  verseLvl={verseLevelName(levels, true)} />
              ) : null}
            </>
          )}
        </div>

        <aside id="ex-canon" className={`ex-canon${hasPars ? " has-pars" : ""}${companion === "canon" ? " is-open" : ""}`} aria-label="Across the canon">
          <section className="ex-canon-sec">
            <div className="eyebrow ex-canon-hd"><span className="gilt" aria-hidden>∥</span> Across the canon</div>
            {hasPars ? <Parallels pars={pars} index={index} /> : (
              <p className="ex-canon-none">
                {textual.loading ? "Looking for textual bridges…" : `No textual bridge to another Sacred Text is recorded for this ${unitLvl.toLowerCase()}.`}
              </p>
            )}
          </section>
          {topLinked.length ? (
            <section className="ex-canon-sec ex-canon-extra">
              <div className="eyebrow ex-canon-hd">Most linked in this {unitLvl.toLowerCase()}</div>
              <ol className="ex-canon-top">
                {topLinked.map(([i, n, seer]) => {
                  const r = table.rows[i];
                  return (
                    <li key={i} className={hl.has(r[0]) ? "hl" : ""}>
                      <EntityChip slug={slug} id={r[0]} label={r[1]} kind={r[2]} title={seer ? seerTitle(seer, table) : undefined} />
                      <span className="mono muted" title={`${verseLevelName(levels, true).toLowerCase()} linking it here`}>{fmt(n)}</span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : null}
          {sections.length ? (
            <section className="ex-canon-sec ex-canon-extra">
              <div className="eyebrow ex-canon-hd">Within</div>
              <ul className="ex-canon-secs">
                {sections.map((s) => (
                  <li key={s.name + s.from}>
                    <a href={href(readRoute(slug, s.from))}>
                      <span className="serif">{cleanSection(s.name)}</span>
                      <span className="mono muted">{rangeLabel(s.from, s.to)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {book && book.units.length > 1 ? (
            <section className="ex-canon-sec ex-canon-extra">
              <a className="ex-linkbtn" href={href({ view: "explore", slug, book: book.n })}>All {fmt(book.units.length)} {unitLvls.toLowerCase()} of {book.name} →</a>
            </section>
          ) : null}
        </aside>
      </div>

      <div className="ex-pager-foot">
        <Pager prev={prev} next={next} label={unitLabel} to={unitTo} />
      </div>
    </div>
  );
}

function inSeg(l: string, s: Seg): boolean {
  const k = sortKey(l);
  return cmp(sortKey(s.from), k) <= 0 && cmp(k, sortKey(s.to)) <= 0;
}

function Pager({ prev, next, label, to }: {
  prev: Pos | null; next: Pos | null; label: (x: Pos) => string; to: (x: Pos) => ReturnType<typeof unitRoute>;
}) {
  if (!prev && !next) return null;
  return (
    <nav className="ex-pager" aria-label="Chapter navigation">
      {prev ? (
        <a className="btn" href={href(to(prev))} title={label(prev)} rel="prev">
          ← <span className="mono">{prev.path}</span>
        </a>
      ) : <span />}
      {next ? (
        <a className="btn" href={href(to(next))} title={label(next)} rel="next">
          <span className="mono">{next.path}</span> →
        </a>
      ) : null}
    </nav>
  );
}

// ---------------------------------------------------------------- the "Cited verse" card
/** Index (anukramaṇī) and doctrinal predicates shown as a labelled ledger before the other links. */
const LEDGER: [string, string][] = [
  ["HAS_RISHI", "Ṛṣi"], ["HAS_DEVATA", "Devatā"], ["HAS_DEVATA_ASCRIPTION", "Devatā"], ["HAS_CHANDAS", "Chandas"],
  ["MAPS_TO_TATTVA", "Tattva"], ["USES_UPAYA", "Upāya"],
];
const LEDGER_P = new Map(LEDGER);

function VerseFocus({ cardRef, pack, table, manifest, corpus, unit, target, explicit = true, levels, unitLvl, unitName, bookName, sectionName, count,
  passage, alignedPassage, textLoading, frame, gloss, glossLoading, chains, hl, onClear, parallels, shown, windowSlots, centerIdx, cachedCount, onSlideLocal }: {
  cardRef: RefObject<HTMLElement | null>; pack: PackIndexEntry; table: EntityTable; manifest: ManifestX; shown: Layers;
  corpus: string; unit: string; target: string; explicit?: boolean; levels: string[]; unitLvl: string; unitName: string | null; bookName: string | null;
  sectionName?: string | null;
  count: number | null; passage?: Passage; alignedPassage?: Passage; textLoading: boolean; frame: Seg | null; gloss: GlossSection[]; glossLoading: boolean;
  chains: Chain[]; hl: Highlight; onClear: () => void;
  /** loci of this verse's parallels in other Sacred Texts (the card's bridge line) */
  parallels?: string[];
  windowSlots?: ShlokaSlot[]; centerIdx?: number; cachedCount?: number; onSlideLocal?: (locus: string) => void;
}) {
  const slug = pack.slug;
  const last = target.split(".").pop() ?? "";
  const n = /^\d+$/.test(last) ? Number(last) : null;
  const vLvl = verseLevelName(levels);
  const inUnit = target.startsWith(`${corpus}:`) && unitOf(target) === unit;
  const prevL = inUnit && n !== null && n > 1 ? `${corpus}:${unit}.${n - 1}` : null;
  const nextL = inUnit && n !== null && count && n < count ? `${corpus}:${unit}.${n + 1}` : null;

  // every entity the verse links to, grouped: the anukramaṇī / doctrinal ledger first, then by predicate
  const { ledger, groups } = useMemo(() => {
    const led = new Map<string, number[]>();
    const grp = new Map<string, [number, number][]>();
    for (const [p, i, rv] of passage?.links ?? []) {
      if (!table.rows[i]) continue;
      const lab = LEDGER_P.get(p);
      if (lab) {
        const a = led.get(lab) ?? [];
        if (!a.includes(i)) a.push(i);
        led.set(lab, a);
      } else {
        const a = grp.get(p) ?? [];
        if (!a.some(([x]) => x === i)) a.push([i, rv]);
        grp.set(p, a);
      }
    }
    const order = [...new Set(LEDGER.map(([, l]) => l))];
    // one seer recorded under two names (yv:1.1) shows as one chip; the other id stays in its tooltip
    const items = (l: string, ids: number[]): Seer[] => (l === "Ṛṣi" ? dedupeSeers(ids, table) : ids.map((i) => ({ i, also: [] })));
    return {
      ledger: order.filter((l) => led.has(l)).map((l) => [l, items(l, led.get(l)!)] as const),
      groups: [...grp.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])),
    };
  }, [passage, table]);
  const speaker = passage?.speaker ? (passage.speaker.includes("/") ? table.label(passage.speaker) : passage.speaker) : null;
  // entities first cited at this verse; one seer recorded under two names shows once here too
  const firstHere = useMemo(() => {
    const ix = table.rows.flatMap((r, i) => (r[6] && normLocus(r[6]) === target ? [i] : [])).slice(0, 12);
    const seers = dedupeSeers(ix.filter((i) => table.rows[i][3] === "rishi"), table);
    const folded = new Set(seers.flatMap((s) => s.also));
    return ix.filter((i) => !folded.has(i)).map((i) => seers.find((s) => s.i === i) ?? { i, also: [] });
  }, [table, target]);
  // chain links standing on this verse (one card per link; a link shared by several chains lists them all)
  const chainHits = useMemo(() => {
    const by = new Map<string, { cs: Chain[]; l: ChainLink }>();
    for (const c of chains) for (const l of c.links) {
      if (normLocus(l.locus) !== target) continue;
      const k = `${l.from}|${l.p}|${l.to}`;
      const h = by.get(k);
      if (h) h.cs.push(c);
      else by.set(k, { cs: [c], l });
    }
    return [...by.values()].slice(0, 6);
  }, [chains, target]);
  const sources = useMemo(() => pickSources(manifest.sources ?? [], pack, corpus, target), [manifest, pack, corpus, target]);
  const hasText = !!(passage?.dev || passage?.sa || passage?.en);
  const anuk = useMemo(() => (passage && !passage.en ? anukramani(passage.links, table) : null), [passage, table]);
  const by = passage?.en ? englishBy(passage.gloss, manifest.sources) : null;
  const nothing = !textLoading && !hasText && !ledger.length && !groups.length && !chainHits.length && !firstHere.length && !gloss.length && !glossLoading;
  const unitWords = [unitName ?? `${unitLvl} ${unit}`, bookName && bookName !== unitName ? bookName : null].filter(Boolean).join(" · ");
  // Save Card: the verse as it is compiled – Sanskrit and English only where the pack carries them; an epic verse
  // (cited by address) shows its speaker frame and the entities it is linked to instead
  const card = (): BookplateSpec => {
    const sa = !!(passage?.dev || passage?.sa);
    const ids = [...new Set([...ledger.flatMap(([, x]) => x.map((s) => s.i)), ...groups.flatMap(([, it]) => it.map(([i]) => i))])];
    return {
      type: "verse", locus: target, slug, packTitle: pack.title.en ?? slug, accent: packAccent(slug),
      dev: passage?.dev, iast: passage?.sa, en: passage?.en, enBy: passage?.en ? translatorOf(manifest.sources, passage) : undefined,
      speaker: frame?.speaker ?? speaker ?? undefined, addressee: frame?.addressee ?? undefined, unitLabel: unitWords, bridges: parallels,
      linked: sa ? undefined : ids.map((i) => table.rows[i]?.[1]).filter((x): x is string => !!x).slice(0, 10),
      note: sa ? undefined : `${EDITIONS[pack.id] ?? "The Sanskrit is not bundled with this pack"}; the verse is cited by its address.`,
    };
  };

  const effectivePassage = useMemo<Passage | undefined>(() => {
    if (passage?.dev || passage?.sa) return passage;
    if (!alignedPassage) return passage;
    return { ...(passage ?? {}), dev: alignedPassage.dev, sa: alignedPassage.sa, en: passage?.en ?? alignedPassage.en };
  }, [passage, alignedPassage]);
  const scene = useSceneContext(slug, unit, target, {
    frameSpeaker: frame?.speaker,
    frameAddressee: frame?.addressee,
    passageSpeaker: speaker,
    sectionName,
    unitWords,
    packTitle: pack.title.en ?? slug,
  });
  const fallbackQuote = chainHits.find((h) => h.l.quote)?.l.quote ?? null;
  const shareSlot = <ShareActions what="verse" spec={card} url={canonicalUrl(readRoute(slug, target))} />;
  const navSlot = (
    <nav className="ex-vfocus-nav" aria-label="Verse navigation">
      {prevL ? (
        <a className="btn icon" href={href(readRoute(slug, prevL))} title={`Previous ${vLvl.toLowerCase()} · ${prevL}`} aria-label={`Previous ${vLvl.toLowerCase()}`}>←</a>
      ) : (
        <button type="button" className="btn icon" disabled aria-label={`No previous ${vLvl.toLowerCase()}`}>←</button>
      )}
      {nextL ? (
        <a className="btn icon" href={href(readRoute(slug, nextL))} title={`Next ${vLvl.toLowerCase()} · ${nextL}`} aria-label={`Next ${vLvl.toLowerCase()}`}>→</a>
      ) : (
        <button type="button" className="btn icon" disabled aria-label={`No next ${vLvl.toLowerCase()}`}>→</button>
      )}
      <button
        type="button"
        className="btn icon"
        onClick={onClear}
        disabled={!explicit}
        style={explicit ? undefined : { visibility: "hidden", pointerEvents: "none" }}
        title="Close the verse focus"
        aria-label="Close the verse focus"
      >✕</button>
    </nav>
  );

  return (
    <section ref={cardRef} className="ex-vfocus plate" aria-label={`Cited verse ${target}`}>
      <MantraPlate
        pack={pack}
        target={target}
        unitWords={unitWords}
        scene={scene}
        narrator={frame?.narrator}
        passage={effectivePassage}
        by={by}
        fallbackQuote={fallbackQuote}
        windowSlots={windowSlots}
        centerIdx={centerIdx}
        cachedCount={cachedCount}
        glossList={gloss}
        onSlideLocal={onSlideLocal}
        shareSlot={shareSlot}
        navSlot={navSlot}
      />

      <CrossText locus={target} title="Across the canon" />

      {!hasText && !alignedPassage && anuk ? (
        <div className="ex-vfocus-text bare">
          {passage ? <SacredText p={passage} shown={shown} by={by} anuk={anuk} span={spanFocus(passage)} /> : null}
        </div>
      ) : null}

      {ledger.length ? (
        <dl className="ex-vfocus-ledger">
          {ledger.map(([lab, seers]) => (
            <div key={lab}>
              <dt>{lab}</dt>
              <dd>{seers.map((s) => {
                const r = table.rows[s.i];
                const also = s.also.some((i) => hl.has(table.rows[i][0]));
                return (
                  <span key={s.i} className={`ex-chipwrap${hl.has(r[0]) || also ? " hl" : ""}`}>
                    <EntityChip slug={slug} id={r[0]} label={r[1]} kind={r[2]} title={seerTitle(s, table)} />
                  </span>
                );
              })}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {groups.length ? (
        <div className="ex-vfocus-groups">
          <div className="eyebrow">Linked in the graph</div>
          {groups.map(([p, items]) => (
            <div key={p} className="ex-vfocus-g">
              <span className="ex-links-p">{humanPred(p)}</span>
              <span className="ex-vfocus-chips">
                {items.slice(0, 16).map(([i, rv]) => {
                  const r = table.rows[i];
                  return (
                    <span key={i} className={`ex-chipwrap${rv ? " rv" : ""}${hl.has(r[0]) ? " hl" : ""}`} title={rv ? "review-flagged link" : undefined}>
                      <EntityChip slug={slug} id={r[0]} label={r[1]} kind={r[2]} />
                    </span>
                  );
                })}
                {items.length > 16 ? <span className="small muted">+{items.length - 16}</span> : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {chainHits.length ? (
        <div className="ex-vfocus-chains">
          <div className="eyebrow">In the karma chains</div>
          {chainHits.map(({ cs, l }, k) => {
            const c = cs[0];
            const lab = (id: string) => c.steps.find((s) => s.id === id)?.label ?? table.label(id);
            return (
              <a key={k} className={`ex-vfocus-chain${l.status === "review" || l.causal === "implied" ? " review" : ""}`}
                href={href({ view: "explore", slug, tab: "chains", chain: c.id })} title={`Open ${c.id} in the Karma Chains tab`}>
                <span className="ex-vfocus-chain-t">{lab(l.from)} <i>{humanPred(l.p)}</i> {lab(l.to)}</span>
                {l.quote ? <span className="iast ex-vfocus-quote" lang="sa-Latn">“{l.quote}”</span> : null}
                <span className="small muted">{l.causal ?? "unmarked"}{l.status === "review" ? " · review" : ""} · {c.title}
                  {cs.length > 1 ? ` · and ${cs.length - 1} more ${cs.length === 2 ? "chain" : "chains"}` : ""} →</span>
              </a>
            );
          })}
        </div>
      ) : null}

      {firstHere.length ? (
        <div className="ex-vfocus-g">
          <span className="ex-links-p">first cited here</span>
          <span className="ex-vfocus-chips">
            {firstHere.map((s) => {
              const r = table.rows[s.i];
              return <EntityChip key={r[0]} slug={slug} id={r[0]} label={r[1]} kind={r[2]} title={seerTitle(s, table)} />;
            })}
          </span>
        </div>
      ) : null}

      {gloss.length ? (
        <div className="ex-vfocus-gloss">
          <div className="eyebrow">Public-domain English · aligned by section, not by verse</div>
          {gloss.map((g, i) => (
            <div key={g.ref + g.src} className="ex-vfocus-gloss-row">
              <span className="serif">{TRANSLATOR[g.src] ?? sourceTitle(manifest.sources, g.src)}</span>
              <span className="muted small">{[g.title, g.upaparvan ? `${g.upaparvan} upaparvan` : null, g.sarga ? `sarga ${g.sarga}` : null,
                g.ce?.length ? `CE ${g.ce.join(", ")}` : null].filter(Boolean).join(" · ")}</span>
              <button className="ex-linkbtn" onClick={() => {
                document.getElementById(`gloss-${i}`)?.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
              }}>Read the section ↓</button>
            </div>
          ))}
        </div>
      ) : glossLoading ? <div className="skeleton" style={{ height: 40 }} /> : null}

      {nothing ? (
        <p className="ex-vfocus-none">
          No entity is linked to this {vLvl.toLowerCase()} yet; it is part of the {corpusTitle(pack, corpus)} spine and can be cited by
          its address.
        </p>
      ) : null}

      {sources.length ? (
        <footer className="ex-vfocus-src">
          <span className="eyebrow">Source archive</span>
          {sources.map((s) => (
            <a key={s.id} href={s.url ?? undefined} target="_blank" rel="noopener noreferrer" title={s.licence ?? undefined}>
              {s.title} <span aria-hidden>↗</span>
            </a>
          ))}
        </footer>
      ) : null}
    </section>
  );
}

const sourceTitle = (sources: SourceRef[] | undefined, id: string) => sources?.find((s) => s.id === id)?.title ?? id;

/** The source archive(s) of a verse: web sources (no local adapters) whose title names this corpus (or whose id names
 *  this text, e.g. src:etext-ss for ks:ss.1.1), primary texts first; sources naming another corpus of the pack drop. */
const GENERIC = new Set(["samhita", "text", "texts", "core", "edition", "with", "from", "the"]);
function pickSources(sources: SourceRef[], pack: PackIndexEntry, corpus: string, target: string): SourceRef[] {
  const words = (s: string) => fold(s.replace(/[-–—/(),.:;·]/g, " ")).split(/\s+/).filter((w) => w.length >= 4 && !GENERIC.has(w));
  const mine = words(corpusTitle(pack, corpus));
  const others = pack.corpora.filter((c) => c.id !== corpus).flatMap((c) => words(c.title)).filter((w) => !mine.includes(w));
  const seg = (target.split(":")[1] ?? "").split(".")[0];
  const textSeg = seg && !/^\d+$/.test(seg) ? seg : null;
  // exact: the compiled manifest says which corpora each source serves (heuristics below are the fallback)
  const exact = sources.filter((s) => s.url && /^https?:\/\//.test(s.url) && s.role !== "adapter-source" && s.corpora?.includes(corpus));
  if (exact.length) return exact.sort((a, b) => (b.role === "primary-text" ? 1 : 0) - (a.role === "primary-text" ? 1 : 0)).slice(0, 2);
  const scored = sources
    .filter((s) => !!s.url && /^https?:\/\//.test(s.url) && s.role !== "adapter-source")
    .map((s) => {
      const t = fold(s.title.replace(/[-–—/(),.:;·]/g, " "));
      const other = others.some((w) => t.includes(w));
      const match = (textSeg && s.id.endsWith(`-${textSeg}`) ? 5 : 0) + 2 * mine.filter((w) => t.includes(w)).length - (other ? 3 : 0);
      return { s, match, other, primary: s.role === "primary-text" ? 1 : 0 };
    });
  const named = scored.filter((x) => x.match > 0).sort((a, b) => b.match + b.primary - (a.match + a.primary));
  // nothing names this corpus (e.g. a Devanāgarī-titled archive): fall back to primary texts no other corpus claims
  // (a named text such as ks:bs with no archive of its own gets none rather than a sibling's)
  const pick = named.length ? named : textSeg ? [] : scored.filter((x) => x.primary && !x.other);
  return pick.slice(0, 2).map((x) => x.s);
}

function Links({ slug, links, table, hl }: { slug: string; links?: [string, number, number][]; table: EntityTable; hl: Highlight }) {
  const groups = useMemo(() => {
    const m = new Map<string, [number, number][]>();
    for (const [p, i, rv] of links ?? []) {
      if (!table.rows[i]) continue;
      if (!m.has(p)) m.set(p, []);
      m.get(p)!.push([i, rv]);
    }
    // a seer recorded under two names in this verse shows once (both ids in the chip's tooltip)
    return [...m.entries()].map(([p, items]) => {
      if (p !== "HAS_RISHI") return [p, items.map(([i, rv]) => ({ i, rv, also: [] as number[] }))] as const;
      const rv = new Map(items.map(([i, r]) => [i, r]));
      return [p, dedupeSeers(items.map(([i]) => i), table).map((s) => ({ ...s, rv: rv.get(s.i) ?? 0 }))] as const;
    });
  }, [links, table]);
  if (!groups.length) return null;
  return (
    <div className="ex-links">
      {groups.map(([p, items]) => (
        <span key={p} className="ex-links-g">
          <span className="ex-links-p">{humanPred(p)}</span>
          {items.map((s) => {
            const r = table.rows[s.i];
            return (
              <span key={s.i} className={`ex-chipwrap${s.rv ? " rv" : ""}${hl.has(r[0]) ? " hl" : ""}`} title={s.rv ? "review-flagged link" : undefined}>
                <EntityChip slug={slug} id={r[0]} label={r[1]} kind={r[2]} title={seerTitle(s, table)} />
              </span>
            );
          })}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the sacred reading block
// Three tiers for every verse row and the "Cited verse" card: Devanāgarī, IAST, English (with who it is by). The
// reader chooses which tiers show (remembered per viewer); a verse with Sanskrit but no English reads its own
// Anukramaṇī links as one line under the IAST.
type LayerKey = "dev" | "sa" | "en";
type Layers = Record<LayerKey, boolean>;
const LAYERS: LayerKey[] = ["dev", "sa", "en"];
const ALL_LAYERS: Layers = { dev: true, sa: true, en: true };
const LAYERS_KEY = "vr-reader-layers";
const LAYER_LABEL: [LayerKey, string, string][] = [
  ["dev", "Devanāgarī", "Sanskrit in Devanāgarī"], ["sa", "IAST", "Sanskrit in IAST transliteration"], ["en", "English", "English"],
];

function readLayers(): Layers {
  try {
    const s = localStorage.getItem(LAYERS_KEY);
    if (s) {
      const on = new Set(s.split(","));
      const l = { dev: on.has("dev"), sa: on.has("sa"), en: on.has("en") };
      if (LAYERS.some((k) => l[k])) return l;
    }
  } catch { /* storage blocked: every layer shows */ }
  return ALL_LAYERS;
}
function useReadingLayers(): [Layers, (l: Layers) => void] {
  const [l, setL] = useState<Layers>(readLayers);
  const set = (n: Layers) => {
    setL(n);
    try { localStorage.setItem(LAYERS_KEY, LAYERS.filter((k) => n[k]).join(",")); } catch { /* not remembered */ }
  };
  return [l, set];
}
/** the chosen layers this chapter carries; when it carries none of them, everything it has shows */
function effectiveLayers(chosen: Layers, avail: Layers): Layers {
  const e = { dev: chosen.dev && avail.dev, sa: chosen.sa && avail.sa, en: chosen.en && avail.en };
  return LAYERS.some((k) => e[k]) ? e : { ...avail };
}
/** flip one layer; at least one layer stays on, and layers this chapter lacks keep the reader's earlier choice */
function toggled(chosen: Layers, avail: Layers, k: LayerKey): Layers {
  const e = effectiveLayers(chosen, avail);
  const n = { ...e, [k]: !e[k] };
  if (!LAYERS.some((x) => n[x] && avail[x])) return chosen;
  return { dev: avail.dev ? n.dev : chosen.dev, sa: avail.sa ? n.sa : chosen.sa, en: avail.en ? n.en : chosen.en };
}

function LayerToggle({ avail, shown, onToggle }: { avail: Layers; shown: Layers; onToggle: (k: LayerKey) => void }) {
  const on = LAYERS.filter((k) => avail[k] && shown[k]);
  return (
    <div className="ex-layers">
      <span className="eyebrow">Show</span>
      <div className="ex-layers-seg" role="group" aria-label="Reading layers">
        {LAYER_LABEL.map(([k, label, what]) => {
          const pressed = avail[k] && shown[k];
          const last = pressed && on.length === 1;
          return (
            <button key={k} type="button" aria-pressed={pressed} disabled={!avail[k]} aria-disabled={last || undefined}
              className={last ? "last" : undefined} onClick={() => { if (!last) onToggle(k); }}
              title={!avail[k] ? `No ${what} is compiled for this chapter` : last ? "At least one layer stays on" : `${pressed ? "Hide" : "Show"} the ${what}`}>
              <span className="ex-layers-tick" aria-hidden />{label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** how a translator's grouped rendering shows here: "later" = given once, under the group's last verse (this row
 *  points to it); "group" = this row carries it for the whole group; "focus" = a single verse read on its own */
interface SpanShow { mode: "later" | "group" | "focus"; label: string; last: string }

/** in a chapter: the group's English is shown once, under its last verse, when that verse is on the page */
function spanIn(locus: string, v: Passage, onPage: ReadonlySet<string>): SpanShow | null {
  const sp = v.en ? spanOf(v.gloss) : null;
  if (!sp || !onPage.has(sp.first) || !onPage.has(sp.last)) return null;
  return { mode: locus === sp.last ? "group" : "later", label: sp.label, last: sp.last };
}
function spanFocus(v: Passage): SpanShow | null {
  const sp = v.en ? spanOf(v.gloss) : null;
  return sp ? { mode: "focus", label: sp.label, last: sp.last } : null;
}

function SacredText({ p, shown, by, anuk, span }: { p: Passage; shown: Layers; by: EnglishBy | null; anuk: AnukPart[] | null; span?: SpanShow | null }) {
  // a verse that carries none of the chosen layers shows what it has: a row is never left empty
  const s = (shown.dev && p.dev) || (shown.sa && p.sa) || (shown.en && p.en) ? shown : ALL_LAYERS;
  const dev = s.dev ? p.dev : undefined;
  const sa = s.sa ? p.sa : undefined;
  const en = s.en ? p.en : undefined;
  if (!dev && !sa && !en && !anuk) return null;
  const later = !!en && span?.mode === "later";
  return (
    <div className="ex-sacred">
      {dev ? <p className="deva ex-dev" lang="sa">{verseLines(dev)}</p> : null}
      {sa ? <p className="iast ex-iast" lang="sa-Latn">{verseLines(sa)}</p> : null}
      {anuk && !p.en ? <AnukLine parts={anuk} /> : null}
      {later ? (
        <div className="ex-en-block ex-en-span">
          <a className="ex-en-later" href={`#v-${span!.last}`} onClick={(e) => {
            const el = document.getElementById(`v-${span!.last}`);
            if (el) { e.preventDefault(); el.scrollIntoView({ behavior: "smooth", block: "center" }); }
          }}>English for {span!.label}, rendered together, follows {span!.last.slice(span!.last.indexOf(":") + 1)} ↓</a>
        </div>
      ) : en ? (
        <div className="ex-en-block">
          <p className="ex-en" lang="en">{en}</p>
          {by ? <span className={`ex-en-by${by.study ? " study" : ""}`} title={by.title}>{by.label}{span ? ` · ${span.label} together` : ""}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** "Hymn to Agni · Seen by Vaiśvāmitro Madhucchandāḥ · Gāyatrī metre · on yajña and hotṛ" */
function AnukLine({ parts }: { parts: AnukPart[] }) {
  return (
    <p className="ex-anuk" title="Read from this verse's Anukramaṇī links: devatā · ṛṣi · chandas · concepts">
      {parts.map((x, k) => (
        <Fragment key={x.key}>
        {k ? <> <span className="ex-anuk-sep" aria-hidden>·</span> </> : null}
        <span className="ex-anuk-part">
          {x.lead ? <span className="ex-anuk-lead">{x.lead} </span> : null}
          {x.names.map((n, j) => (
            <Fragment key={j}>
              {j ? <span className="ex-anuk-lead">{j === x.names.length - 1 ? " and " : ", "}</span> : null}
              <span className={`ex-anuk-n${x.italic ? " i" : ""}`} lang={x.italic ? "sa-Latn" : undefined}>{n}</span>
            </Fragment>
          ))}
          {x.tail ? <span className="ex-anuk-lead"> {x.tail}</span> : null}
        </span>
        </Fragment>
      ))}
    </p>
  );
}

const STORY_CROP = ["20% 28%", "80% 30%", "30% 62%", "75% 58%"];

function Gloss({ g, id, slug, unit, sources, via }: {
  g: GlossSection; id: string; slug: string; unit: string; sources?: SourceRef[]; via?: boolean;
}) {
  const paras = useMemo(() => paragraphs(g.text).filter((p) => !/^\([^()]{1,90}\)$/.test(p)), [g.text]);
  const scene = useSceneContext(slug, unit, `${slug}:${unit}`, {
    unitWords: g.title ?? unit,
    packTitle: slug,
  });
  // Partition chapter prose into at most 4 concise visual storyboard frames (no giant wall of text)
  const panels = useMemo(() => {
    if (!paras.length) return [];
    const maxPanels = Math.min(4, paras.length);
    const size = Math.ceil(paras.length / maxPanels);
    const out: string[][] = [];
    for (let i = 0; i < paras.length; i += size) out.push(paras.slice(i, i + size));
    return out.slice(0, 4);
  }, [paras]);

  return (
    <section className="ex-gloss" id={id}>
      <div className="ex-gloss-src">
        <span className="eyebrow"><span lang="sa">सारः</span> · {panels.length} visual frames</span>
        <span className="small">{SOURCES[g.src] ?? sourceTitle(sources, g.src)}</span>
        <span className="small muted">
          {[g.title, g.upaparvan ? `${g.upaparvan} upaparvan` : null, g.ce?.length ? `aligned to CE ${g.ce.join(", ")}` : null,
            g.sarga ? `${via ? "vulgate " : ""}sarga ${g.sarga}` : null].filter(Boolean).join(" · ")}
        </span>
        {g.quality === "ocr" ? <Pill kind="review">OCR · uncorrected</Pill> : g.quality ? <Pill>{g.quality}</Pill> : null}
      </div>

      <div className={`ex-story-grid cols-${Math.min(4, Math.max(1, panels.length))}`}>
        {panels.map((chunk, i) => {
          const lead = chunk[0] ?? "";
          const excerpt = lead.length > 210 ? `${lead.slice(0, 207).trimEnd()}…` : lead;
          return (
            <article key={i} className="ex-story-card">
              {scene.image || scene.fallbackImage ? (
                <div className="ex-story-img-wrap">
                  <img
                    src={scene.image ?? scene.fallbackImage!}
                    alt={`${scene.caption} — part ${i + 1}`}
                    className="ex-story-img"
                    style={{ objectPosition: STORY_CROP[i % STORY_CROP.length] }}
                    loading="lazy"
                  />
                  <span className="ex-story-badge">0{i + 1}</span>
                </div>
              ) : null}
              <div className="ex-story-body">
                <p className="ex-story-excerpt">{excerpt}</p>
                {chunk.length > 1 || lead.length > 210 ? (
                  <details className="ex-story-more">
                    <summary>Read full passage</summary>
                    <div className="ex-story-full">
                      {chunk.map((p, k) => <p key={k}>{p}</p>)}
                    </div>
                  </details>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function VerseIndex({ slug, corpus, unit, count, active, pulse, verseLvl }: {
  slug: string; corpus: string; unit: string; count: number; active: string | null; pulse: string | null; verseLvl: string;
}) {
  if (!count) return <p className="empty">No text, gloss or verse links are compiled for this unit.</p>;
  return (
    <section className="ex-linked">
      <div className="eyebrow ex-linked-hd">Cite a {verseLvl.toLowerCase().replace(/s$/, "")} · {count}</div>
      <p className="small muted">No gloss or linked {verseLvl.toLowerCase()} are compiled for this unit; each address opens its verse focus.</p>
      <div className="ex-vindex">
        {Array.from({ length: count }, (_, i) => {
          const l = `${corpus}:${unit}.${i + 1}`;
          return (
            <span key={l} id={`v-${l}`} className={`${active === l ? "on" : ""}${pulse === l ? " ex-pulse" : ""}`}>
              <LocusBadge locus={l} onClick={() => navigate(readRoute(slug, l), { replace: true })} />
            </span>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- textual bridges
interface ParIndex {
  byVerse: Map<string, Par[]>;
  unitLevel: Par[];
  byOtherUnit: { key: string; first: string; count: number; p: string }[];
}

function collectParallels(links: TextualLink[], corpus: string, unit: string): ParIndex {
  const byVerse = new Map<string, Par[]>();
  const unitLevel: Par[] = [];
  const agg = new Map<string, { key: string; first: string; count: number; p: string }>();
  const here = (l: string) => l.startsWith(`${corpus}:`) && unitOf(l) === unit;
  const covers = (a: string, z: string) => a.startsWith(`${corpus}:`) && unitInRange(unit, unitOf(a), unitOf(z));
  for (const x of links) {
    const kind = typeof x.props?.kind === "string" ? (x.props.kind as string) : undefined;
    for (const [mine, mineTo, other, otherTo, inverse] of [[x.s, x.s_to, x.t, x.t_to, false], [x.t, x.t_to, x.s, x.s_to, true]] as const) {
      if (!isLocus(other)) continue;
      if (mineTo ? covers(mine, mineTo) : false) {
        unitLevel.push({ mine, other, otherTo, p: x.p, why: x.why, kind, inverse });
        break;
      }
      if (!mineTo && here(mine)) {
        const par: Par = { mine, other, otherTo, p: x.p, why: x.why, kind, inverse };
        const k = normLocus(mine);
        if (!byVerse.has(k)) byVerse.set(k, []);
        byVerse.get(k)!.push(par);
        const ok = `${other.split(":")[0]}:${unitOf(other)}|${x.p}`;
        const a = agg.get(ok);
        if (a) a.count++;
        else agg.set(ok, { key: ok, first: other, count: 1, p: x.p });
        break;
      }
    }
  }
  return { byVerse, unitLevel, byOtherUnit: [...agg.values()].sort((a, b) => b.count - a.count) };
}

const packOfLocusIn = (index: SiteIndex, l: string) => index.packs.find((x) => x.corpora.some((k) => k.id === l.split(":")[0]));
function goLocus(index: SiteIndex, l: string) {
  const p = packOfLocusIn(index, l);
  if (p) navigate(readRoute(p.slug, l));
}

function Parallels({ pars, index }: { pars: ParIndex; index: SiteIndex }) {
  if (!pars.unitLevel.length && !pars.byOtherUnit.length) return null;
  return (
    <div className="ex-pars">
      <ul>
        {pars.unitLevel.map((x, i) => (
          <li key={`u${i}`}>
            <span className="ex-pars-p">{parLabel(x)}</span>
            <LocusBadge locus={x.other} to={x.otherTo} onClick={() => goLocus(index, x.other)} />
            <span className="small muted">{packOfLocusIn(index, x.other)?.title.en}</span>
            {x.why ? <span className="ex-pars-why">{x.why}</span> : null}
          </li>
        ))}
        {pars.byOtherUnit.map((x) => {
          const p = packOfLocusIn(index, x.first);
          return (
            <li key={x.key}>
              <span className="ex-pars-p">{humanPred(x.p)}</span>
              <span className="small">{x.count} {x.count === 1 ? "verse" : "verses"} in</span>
              <span className="row" style={{ gap: 6 }}>
                {p ? <span className="dot" style={{ background: packColor(p.slug) }} /> : null}
                <span className="serif">{p?.title.en ?? x.first.split(":")[0]}</span>
              </span>
              <a className="ex-linkbtn" href={p ? href(readRoute(p.slug, x.first)) : undefined}>
                read <span className="mono">{x.first.split(":")[0]}:{unitOf(x.first)}</span> →
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function VersePars({ list }: { list?: Par[] }) {
  const { openDrawer } = useUI();
  if (!list?.length) return null;
  return (
    <div className="ex-vpars">
      {list.map((x, i) => (
        <span key={i} className="row" style={{ gap: 6 }} title={x.why ?? humanPred(x.p)}>
          <span className="ex-pars-p">∥ {x.kind ?? parLabel(x)}</span>
          <LocusBadge locus={x.other} onClick={() => openDrawer({ type: "locus", locus: x.other })} />
        </span>
      ))}
    </div>
  );
}

/** Epic chapters show two bodies of text (English + cited verse rows; or, for the Baroda CE Rāmāyaṇa, Sanskrit +
 *  English): landing in one must never strand the reader – one click to the other, one click back. */
function JumpPills({ items }: { items: [id: string, label: string, arrow: string][] }) {
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };
  return (
    <nav className="ex-jump" aria-label="Jump within this chapter">
      {items.map(([id, label, arrow]) => (
        <button key={id} type="button" className="ex-jump-pill" onClick={() => go(id)}>{label} <span aria-hidden>{arrow}</span></button>
      ))}
    </nav>
  );
}

/** The same sarga in the pack's other edition: from a vulgate sarga (Sanskrit cited, not reproduced) to the Baroda CE
 *  sarga(s) where the Sanskrit can be read; from a CE sarga back to the vulgate sarga with its narrative frames. */
function AlsoIn({ slug, books, pack, items, sanskrit }: {
  slug: string; books: Books; pack: PackIndexEntry; items: [string, string][]; sanskrit: boolean;
}) {
  const title = corpusTitle(pack, items[0][0]);
  return (
    <aside className={`ex-alsoin${sanskrit ? " sa" : ""}`}>
      <div className="ex-alsoin-txt">
        <span className="eyebrow">{sanskrit ? "Read the Sanskrit" : "Same sarga in the vulgate"}</span>
        <span className="serif">
          {sanskrit
            ? <>This sarga’s verses survive in the <i>{title}</i>: Devanāgarī and IAST, with this English alongside.</>
            : <>The <i>{title}</i> carries this sarga’s narrative frames, cited verses and karma-chain links.</>}
        </span>
      </div>
      <div className="ex-alsoin-go">
        {items.map(([c, u]) => (
          <a key={`${c}:${u}`} className="btn gilt" href={href(unitRoute(slug, books, c, u))}>
            <span className="mono">{c}:{u}</span> →
          </a>
        ))}
      </div>
    </aside>
  );
}
