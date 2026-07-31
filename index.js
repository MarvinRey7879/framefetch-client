// FrameFetch — tiny zero-dependency client for the agent-first video data API.
// One social-video URL in -> metadata, transcript, insights, answers (ask), and parametric frames out.
// Docs: https://framefetch.net/docs

const DEFAULT_BASE = 'https://framefetch.net';

export class FrameFetchError extends Error {
  constructor(message, { status, code, hint } = {}) {
    super(message);
    this.name = 'FrameFetchError';
    this.status = status;
    this.code = code;
    this.hint = hint;
  }
}

function qs(query) {
  if (!query) return '';
  const s = new URLSearchParams(query).toString();
  return s ? `?${s}` : '';
}

export class FrameFetch {
  /**
   * @param {{ apiKey?: string, baseUrl?: string, fetch?: typeof fetch, timeoutMs?: number }} [opts]
   */
  constructor(opts = {}) {
    this.apiKey = opts.apiKey ?? process?.env?.FRAMEFETCH_API_KEY;
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '');
    this._fetch = opts.fetch ?? globalThis.fetch;
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    if (typeof this._fetch !== 'function') {
      throw new FrameFetchError('global fetch is unavailable; pass opts.fetch (Node 18+ has it built in)');
    }
  }

  async _post(path, payload, { auth = true, query } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (auth) {
      if (!this.apiKey) throw new FrameFetchError('missing API key — set FRAMEFETCH_API_KEY or pass { apiKey } (free key: https://framefetch.net)');
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res;
    try {
      res = await this._fetch(`${this.baseUrl}${path}${qs(query)}`, {
        method: 'POST', headers, body: JSON.stringify(payload), signal: ctrl.signal,
      });
    } catch (e) {
      throw new FrameFetchError(`request to ${path} failed: ${e?.message ?? e}`);
    } finally {
      clearTimeout(timer);
    }
    return this._parse(res, path);
  }

  async _get(path) {
    const res = await this._fetch(`${this.baseUrl}${path}`);
    return this._parse(res, path);
  }

  async _parse(res, path) {
    // ?format=md|srt|vtt renders a non-JSON body (text/plain, text/vtt, application/x-subrip) instead
    // of the usual ExtractResult JSON — sniff the content-type so those come back as plain strings
    // instead of a failed JSON parse. No content-type header (e.g. a minimal test fetch) falls back to
    // the original JSON-first behavior.
    const ctype = typeof res.headers?.get === 'function' ? (res.headers.get('content-type') ?? '') : '';
    const isText = /^text\/|^application\/x-subrip/.test(ctype);
    let body;
    if (isText) {
      body = await res.text();
    } else {
      try { body = await res.json(); } catch { body = null; }
    }
    if (!res.ok) {
      const err = (body && typeof body === 'object' && body.error) ? body.error : {};
      throw new FrameFetchError(err.message ?? `HTTP ${res.status} from ${path}`, {
        status: res.status, code: err.code, hint: err.hint,
      });
    }
    return body;
  }

  /**
   * Full extract — request any subset of fields in one call.
   * @param {{ url: string, fields?: string[], frames?: object, translate?: string, voice?: string,
   *   comments_cap?: number, ask?: string, publish?: boolean, format?: 'md'|'markdown'|'srt'|'vtt' }} req
   */
  extract({ url, fields, frames, translate, voice, comments_cap, ask, publish, format } = {}) {
    const body = { url };
    if (fields) body.fields = fields;
    if (frames) body.frames = frames;
    if (translate) body.translate = translate;
    if (voice) body.voice = voice;
    if (comments_cap !== undefined) body.comments_cap = comments_cap;
    if (ask) body.ask = ask;
    if (publish !== undefined) body.publish = publish;
    return this._post('/v1/extract', body, { query: format ? { format } : undefined });
  }

  /**
   * Ask a direct question about the video — a <=500-token grounded answer with timestamped supporting
   * quotes (result.ask), instead of parsing a full transcript dump yourself. Auto-includes "transcript".
   * $0.0075/call, only charged when an answer is actually produced.
   */
  ask(url, question, opts = {}) {
    return this.extract({ url, ask: question, ...opts });
  }

  /** Metadata + engagement insights only. opts.format: 'md' | 'markdown'. */
  metadata(url, opts = {}) {
    const { format, ...rest } = opts;
    return this._post('/v1/metadata', { url, ...rest }, { query: format ? { format } : undefined });
  }

  /**
   * Transcript (captions, else Whisper). opts.translate: ISO-639-1 target language, surfaced as
   * transcript_translated. opts.format: 'md' | 'markdown' | 'srt' | 'vtt'.
   */
  transcript(url, opts = {}) {
    const { format, ...rest } = opts;
    return this._post('/v1/transcript', { url, ...rest }, { query: format ? { format } : undefined });
  }

  /** Parametric frames. spec e.g. { mode: 'fps', fps: 1, width: 512 }. */
  frames(url, spec, opts = {}) {
    const { format, ...rest } = opts;
    return this._post('/v1/frames', { url, ...(spec ? { frames: spec } : {}), ...rest }, { query: format ? { format } : undefined });
  }

  /**
   * LLM summary of the transcript (result.digest). Thin wrapper over extract() with fields:['digest'],
   * exactly like ask() — anything else you pass (translate, format, …) is forwarded unchanged, and
   * passing your own `fields` overrides the default.
   */
  digest(url, opts = {}) {
    return this.extract({ url, fields: ['digest'], ...opts });
  }

  /**
   * Spoken briefing of the digest as an mp3 (result.audio_digest, signed URL, 24h TTL).
   * opts.voice picks the TTS voice (alloy/echo/fable/onyx/nova/shimmer/Fritz-PlayAI).
   */
  audioDigest(url, opts = {}) {
    return this.extract({ url, fields: ['audio_digest'], ...opts });
  }

  /**
   * Structured JSON from a vision LLM (result.structured): chapters, entities, products, claims,
   * key_moments.
   */
  structured(url, opts = {}) {
    return this.extract({ url, fields: ['structured'], ...opts });
  }

  /** Top-level comments (result.comments). opts.comments_cap caps how many are fetched (1-200). */
  comments(url, opts = {}) {
    return this.extract({ url, fields: ['comments'], ...opts });
  }

  /**
   * Aggregated audience-mood rollup over the comments (result.comment_sentiment). The API adds
   * "comments" to the field set automatically, so the response carries both.
   */
  commentSentiment(url, opts = {}) {
    return this.extract({ url, fields: ['comment_sentiment'], ...opts });
  }

  /**
   * Keyword video search — find URLs to extract when you don't have one yet.
   * @param {string} query 2-200 chars.
   * @param {{ limit?: number, platform?: 'youtube', cache?: boolean }} [opts]
   */
  search(query, opts = {}) {
    return this._post('/v1/search', { query, ...opts });
  }

  /**
   * Extract 1-10 urls in one call. `fields` (and translate/voice/comments_cap/ask) apply to every url;
   * per-url `frames` specs are not accepted here — use extract() for those. One failing url does not
   * fail the batch: each result carries its own { url, ok } and an `error` when ok is false.
   * @param {string[]} urls
   * @param {{ fields?: string[], translate?: string, voice?: string, comments_cap?: number, ask?: string }} [opts]
   */
  batch(urls, opts = {}) {
    return this._post('/v1/batch', { urls, ...opts });
  }

  /** Capability matrix per platform (no auth). */
  platforms() { return this._get('/v1/platforms'); }

  /** Live service status (no auth). */
  status() { return this._get('/v1/status'); }

  /** No-signup metadata demo (rate-limited, no auth). */
  demo(url) { return this._post('/v1/demo', { url }, { auth: false }); }

  /** Create a self-serve API key with a small free credit. Returns { key }. */
  createKey(email) { return this._post('/v1/keys', { email }, { auth: false }); }
}

export default FrameFetch;

// When run as a script (e.g. `node index.js`, or Glama's `tsx index.js`), boot the local
// stdio MCP bridge. Importing this module as a library does NOT trigger this.
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  import('./mcp.js');
}
