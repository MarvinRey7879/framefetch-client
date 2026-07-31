// Type definitions for the FrameFetch client.

export type Platform = 'youtube' | 'tiktok' | 'instagram' | 'pinterest' | 'reddit';
export type Field =
  | 'metadata' | 'insights' | 'transcript' | 'frames' | 'text_overlay'
  | 'digest' | 'audio_digest' | 'structured' | 'comments' | 'comment_sentiment' | 'delta';

/** Spoken voice for the "audio_digest" field: six OpenAI gpt-4o-mini-tts voices, multilingual, plus
 * Groq/PlayAI's "Fritz-PlayAI" English/Arabic-only fallback. Default 'alloy'. */
export type Voice = 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer' | 'Fritz-PlayAI';

/** ISO-639-1 target language accepted by the `translate` param (25 languages). */
export type TranslateLang =
  | 'en' | 'es' | 'de' | 'fr' | 'pt' | 'it' | 'nl' | 'pl' | 'tr' | 'ru' | 'uk' | 'ar' | 'hi'
  | 'id' | 'vi' | 'th' | 'ja' | 'ko' | 'zh' | 'sv' | 'da' | 'no' | 'fi' | 'cs' | 'ro';

/** Alternate egress rendering for extract-family responses (?format=). JSON stays the default. */
export type ResponseFormat = 'md' | 'markdown' | 'srt' | 'vtt';

export interface FrameSpec {
  /** 'all' | 'every_n' | 'fps' | 'range' */
  mode?: 'all' | 'every_n' | 'fps' | 'range';
  n?: number;
  fps?: number;
  /** Range start in seconds (mode: 'range'). */
  from?: number;
  /** Range end in seconds (mode: 'range'). */
  to?: number;
  format?: 'jpg' | 'png' | 'webp';
  width?: number;
}

export interface ExtractRequest {
  url: string;
  fields?: Field[];
  frames?: FrameSpec;
  /**
   * Also translate the transcript into this ISO-639-1 language, surfaced as `transcript_translated`
   * (timings preserved when the source transcript had them). Requires "transcript" in fields (or
   * "digest", which pulls it in). Billed per audio-minute like transcription.
   */
  translate?: TranslateLang | string;
  /** Spoken voice for the "audio_digest" field. Default 'alloy'. Inert unless audio_digest is requested. */
  voice?: Voice;
  /** Max top-level comments the "comments" field returns (1-200, default 100). Inert unless comments/comment_sentiment is requested. */
  comments_cap?: number;
  /**
   * A question about the video (3-500 chars after trimming). Adds a top-level `ask` answer (see Ask)
   * grounded in the transcript, with timestamped supporting quotes. Auto-includes "transcript".
   * Never cache-served — every call gets a genuinely fresh answer. $0.0075/call, charged only when
   * an answer is actually produced.
   */
  ask?: string;
  /** Opt in to a public, shareable per-video SEO page at /v/<id>. Best-effort; never affects the API response. */
  publish?: boolean;
  /**
   * Default true. Set false to skip the content-hash cache READ and force a fresh extraction for this
   * call — billed at its real cost (never the cache-hit floor). The fresh result is still written back
   * to the cache afterwards, so the next normal (cache:true/omitted) call for the same url/fields still
   * benefits. Useful for monitoring a changing video or retrying after a stale/degraded result.
   */
  cache?: boolean;
}

export interface Metadata {
  title: string | null;
  uploader: string | null;
  durationSec: number | null;
  uploadDate: string | null;
  sourceFps: number | null;
  /** poster/cover image URL (additive; may be null or omitted for older callers). */
  thumbnail?: string | null;
}

export interface Insights {
  views?: number;
  likes?: number;
  commentCount?: number;
}

export interface FrameRef { index: number; url: string; tSec: number; }

export interface TranscriptSegment { start: number; end: number; text: string; }

export interface Transcript {
  text: string;
  source: 'captions' | 'whisper';
  /** Best-effort source language code, when known. */
  lang?: string;
  /** Timed segments (start/end in seconds), when the source carries cue/word timings. Additive. */
  segments?: TranscriptSegment[];
}

/** Present only when the `translate` param was set. */
export interface TranscriptTranslated {
  lang: string;
  text: string;
  /** Mirrors the source cue timings; omitted when the source transcript carried no timings. */
  segments?: TranscriptSegment[];
}

/** LLM summary of the transcript (present only when "digest" was requested and a transcript was available). */
export interface Digest {
  gist: string;
  topics: string[];
  state?: Record<string, unknown>;
}

/** A spoken-audio rendering of the digest (present only when "audio_digest" was requested and produced). */
export interface AudioDigest {
  /** Signed URL to the mp3 (24h TTL). */
  url: string;
  /** Estimated spoken duration (digest gist chars / 15) — the billing basis, not measured from the mp3. */
  seconds: number;
  /** The TTS voice actually used (after per-provider fallback/mapping). */
  voice: string;
  provider: 'openai' | 'groq';
  /** Present only when a translate target drove a target-language digest. */
  lang?: string;
}

export interface StructuredChapter { start_sec: number; end_sec: number; title: string; summary: string; }
export interface StructuredEntity { name: string; type: 'person' | 'org' | 'place' | 'product' | 'other'; }
export interface StructuredProduct { name: string; evidence: 'visual' | 'spoken' | 'both'; }
export interface StructuredClaim { text: string; timestamp_sec?: number; }
export interface StructuredKeyMoment { timestamp_sec: number; description: string; }

/** Typed JSON understanding of a video (present only when "structured" was requested and produced):
 * chapters, entities, products shown, claims and key moments from a vision LLM over sampled keyframes
 * plus the transcript. Deterministic and cacheable. $0.03/video flat. */
export interface VideoStructured {
  chapters: StructuredChapter[];
  entities: StructuredEntity[];
  products_shown: StructuredProduct[];
  claims: StructuredClaim[];
  key_moments: StructuredKeyMoment[];
  /** How the analyzed frames were selected: content-aware cut detection, or even-sampling fallback. */
  keyframe_mode?: 'scene' | 'uniform';
}

export interface VideoComment {
  text: string;
  /** Display handle only — no user id / profile URL (data minimization). */
  author?: string;
  like_count?: number;
  /** Number of direct replies to this top-level comment. */
  reply_count?: number;
}

/** Up to cap_applied top-level comments (present only when "comments" was requested). YouTube only (Reddit's comment API was deprecated by Reddit 2026-05-28). $0.0045/call flat. */
export interface VideoComments {
  items: VideoComment[];
  /** How many comments actually came back (after the cap). */
  total_fetched: number;
  /** The effective cap that was applied (default 100, hard max 200 via comments_cap). */
  cap_applied: number;
  sort: 'top';
}

/** Aggregated LLM sentiment over a video's comments (present only when "comment_sentiment" was
 * requested, which auto-includes "comments"). Needs at least 5 fetched comments. $0.006/call flat,
 * on top of the comments call it rides on. */
export interface CommentSentiment {
  /** 0-100; positive_pct + neutral_pct + negative_pct === 100 (normalized). */
  positive_pct: number;
  neutral_pct: number;
  negative_pct: number;
  /** 2-3 plain English sentences characterizing the overall audience reaction. */
  summary: string;
  /** Up to 5 short recurring themes across the comments. */
  top_themes: string[];
  representative?: { positive?: string; negative?: string };
}

export interface AskQuote {
  /** The quoted segment's start time in seconds, when known. */
  t_sec: number | null;
  text: string;
}

/** Coverage report for the answer: which portion of the transcript was actually analyzed. */
export interface AskCoverage {
  /** Number of characters actually analyzed (0 if mode is "frames"). */
  analyzed_chars: number;
  /** Total transcript length in characters. */
  total_chars: number;
  /** How the transcript was handled: "full" (all analyzed), "selected" (relevant segments),
   * "sampled" (even spread), or "frames" (no transcript, image-based answer). */
  mode: 'full' | 'selected' | 'sampled' | 'frames';
  /** Time ranges actually analyzed (present only when mode != "full" and timings were available).
   * Omitted for "frames" mode. */
  covered_ranges?: { start_sec: number; end_sec: number }[];
}

/**
 * The answer to the question passed via the `ask` param (present only when `ask` was set and an
 * answer was produced). Grounded in the transcript (or sampled keyframe images as a fallback when
 * there is no transcript). Never served from — or written to — the content-hash cache: every
 * call gets a genuinely fresh answer, though the underlying transcript/metadata it draws on IS read
 * through from the cache when already present. $0.0075/call flat.
 */
export interface Ask {
  /** A short, direct answer, in the same language the question was asked in. */
  answer: string;
  /** Excerpts quoted verbatim from the transcript that support the answer, post-validated against it.
   * Always empty [] for a frames-grounded answer (coverage.mode:"frames"). */
  quotes: AskQuote[];
  /** How well the transcript supports the answer. Forced to 'low' when every quote failed validation.
   * Can never be 'high' for a frames-grounded answer. */
  confidence: 'high' | 'medium' | 'low';
  /** Which inputs were actually used, e.g. ["transcript"], ["transcript","chapters"], or ["frames"]. */
  based_on: string[];
  /** Honest accounting of transcript coverage. On long videos that exceed the context budget,
   * this shows which portion was analyzed and how. */
  coverage: AskCoverage;
}

/** Change since the most-recent prior fetch of the same url (present only when "delta" was requested).
 * Never cached; hasPrior:false the first time a url is seen. */
export interface Delta {
  hasPrior: boolean;
  /** epoch ms of the prior snapshot this delta is measured against. */
  sinceTs?: number;
  viewsPerHr?: number | null;
  likesPerHr?: number | null;
  commentsPerHr?: number | null;
  titleChanged?: boolean;
  thumbnailChanged?: boolean;
}

export interface TextOverlayLine {
  text: string;
  confidence: number;
  /** [x, y, w, h] bounding box. */
  bbox: number[];
}

export interface TextOverlayFrame {
  index: number;
  text: string;
  lines: TextOverlayLine[];
}

export interface ExtractResult {
  platform: string;
  url: string;
  metadata?: Metadata;
  insights?: Insights;
  transcript?: Transcript;
  /** Present only when the `translate` param was set. */
  transcript_translated?: TranscriptTranslated;
  digest?: Digest;
  audio_digest?: AudioDigest;
  structured?: VideoStructured;
  comments?: VideoComments;
  comment_sentiment?: CommentSentiment;
  /** Answer to the `ask` question, when set (see Ask). */
  ask?: Ask;
  delta?: Delta;
  /** Extracted frames (present only when "frames" was requested). */
  frames?: FrameRef[];
  textOverlay?: TextOverlayFrame[];
  cost: { totalMicros: number; breakdownMicros?: Record<string, number> };
  cached?: boolean;
}

/** One hit from POST /v1/search. Every field comes straight from the platform's own search JSON. */
export interface SearchHit {
  url: string;
  title: string | null;
  uploader: string | null;
  durationSec: number | null;
  /** Normalized YYYY-MM-DD; almost always null (the flat search rarely reports it). */
  uploadDate: string | null;
  thumbnail: string | null;
  views: number | null;
}

export interface SearchResult {
  platform: 'youtube';
  /** The (trimmed) query that was actually searched. */
  query: string;
  /** Ordered exactly as the platform ranked them — never re-sorted. */
  results: SearchHit[];
  cost: { totalMicros: number };
  /** true when served from the result cache (charged at the price floor). */
  cached?: boolean;
}

export interface SearchOptions {
  /** 1-25, default 10. */
  limit?: number;
  /** Only 'youtube' is supported today — anything else is a typed 400, never silently coerced. */
  platform?: 'youtube';
  /** false skips the cache READ for this call (billed at real cost) but still writes the result back. */
  cache?: boolean;
}

/** One entry of POST /v1/batch — the ExtractResult fields are spread alongside `url`/`ok`. */
export type BatchItem =
  | (ExtractResult & { url: string; ok: true })
  | { url: string; ok: false; error?: { code?: string; message?: string; hint?: string } };

export interface BatchResult {
  results: BatchItem[];
}

/** Batch-wide options — applied to every url. Per-url `frames` specs are not accepted; use extract(). */
export interface BatchOptions {
  fields?: Field[];
  translate?: TranslateLang | string;
  voice?: Voice;
  comments_cap?: number;
  ask?: string;
}

export interface PublicStatus {
  status: 'operational' | 'degraded' | 'down';
  checkedAt: string | null;
  components: Record<string, { status: string; [k: string]: unknown }>;
  platforms: Record<string, Record<string, boolean>>;
}

export interface FrameFetchOptions {
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Options shared by the metadata/transcript/frames scoped helpers: an alternate egress rendering. */
export interface ScopedOptions {
  format?: ResponseFormat;
}

/** transcript()-only options: translation, on top of the scoped format option. */
export interface TranscriptOptions extends ScopedOptions {
  translate?: TranslateLang | string;
}

export class FrameFetchError extends Error {
  status?: number;
  code?: string;
  hint?: string;
}

export class FrameFetch {
  constructor(opts?: FrameFetchOptions);
  apiKey?: string;
  baseUrl: string;

  // format:'md'|'markdown'|'srt'|'vtt' renders a plain-string body instead of ExtractResult JSON.
  extract(req: ExtractRequest & { format: ResponseFormat }): Promise<string>;
  extract(req: ExtractRequest): Promise<ExtractResult>;

  /**
   * Ask a direct question about the video — a <=500-token grounded answer with timestamped quotes
   * (result.ask), instead of parsing a full transcript dump yourself. $0.0075/call.
   */
  ask(url: string, question: string, opts?: Omit<ExtractRequest, 'url' | 'ask'>): Promise<ExtractResult>;

  metadata(url: string, opts: ScopedOptions & { format: ResponseFormat }): Promise<string>;
  metadata(url: string, opts?: ScopedOptions): Promise<ExtractResult>;

  transcript(url: string, opts: TranscriptOptions & { format: ResponseFormat }): Promise<string>;
  transcript(url: string, opts?: TranscriptOptions): Promise<ExtractResult>;

  frames(url: string, spec: FrameSpec | undefined, opts: ScopedOptions & { format: ResponseFormat }): Promise<string>;
  frames(url: string, spec?: FrameSpec, opts?: ScopedOptions): Promise<ExtractResult>;

  /** LLM summary of the transcript (result.digest). extract() with fields:['digest']. */
  digest(url: string, opts?: Omit<ExtractRequest, 'url'>): Promise<ExtractResult>;

  /** Spoken mp3 briefing (result.audio_digest, signed URL, 24h TTL). opts.voice picks the voice. */
  audioDigest(url: string, opts?: Omit<ExtractRequest, 'url'>): Promise<ExtractResult>;

  /** Vision-LLM structured JSON: chapters/entities/products/claims/key_moments (result.structured). */
  structured(url: string, opts?: Omit<ExtractRequest, 'url'>): Promise<ExtractResult>;

  /** Top-level comments (result.comments). opts.comments_cap caps how many are fetched (1-200). */
  comments(url: string, opts?: Omit<ExtractRequest, 'url'>): Promise<ExtractResult>;

  /**
   * Aggregated audience-mood rollup (result.comment_sentiment). The API adds "comments" to the field
   * set automatically, so the response carries both.
   */
  commentSentiment(url: string, opts?: Omit<ExtractRequest, 'url'>): Promise<ExtractResult>;

  /** Keyword video search — find URLs to extract when you don't have one yet. */
  search(query: string, opts?: SearchOptions): Promise<SearchResult>;

  /** Extract 1-10 urls in one call; one failing url never fails the batch. */
  batch(urls: string[], opts?: BatchOptions): Promise<BatchResult>;

  platforms(): Promise<Record<string, Record<string, boolean>>>;
  status(): Promise<PublicStatus>;
  demo(url: string): Promise<Partial<ExtractResult> & { demo: true }>;
  createKey(email: string): Promise<{ key: string }>;
}

export default FrameFetch;
