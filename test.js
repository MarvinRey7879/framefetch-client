import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameFetch, FrameFetchError } from './index.js';

// a fake fetch that records the call and returns a canned response
function fakeFetch(captured, response) {
  return async (url, init) => {
    captured.url = url;
    captured.init = init;
    return {
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: async () => response.body,
    };
  };
}

test('extract sends auth + body to /v1/extract', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { platform: 'youtube', cost: { totalMicros: 2000 } } }) });
  const r = await ff.extract({ url: 'https://youtu.be/x', fields: ['metadata'], frames: { mode: 'fps', fps: 1 } });
  assert.equal(cap.url, 'https://framefetch.net/v1/extract');
  assert.equal(cap.init.method, 'POST');
  assert.equal(cap.init.headers.authorization, 'Bearer ff_test');
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', fields: ['metadata'], frames: { mode: 'fps', fps: 1 } });
  assert.equal(r.platform, 'youtube');
});

test('demo needs no key and omits Authorization', async () => {
  const cap = {};
  const ff = new FrameFetch({ fetch: fakeFetch(cap, { body: { platform: 'youtube', demo: true } }) });
  const r = await ff.demo('https://youtu.be/x');
  assert.equal(cap.url, 'https://framefetch.net/v1/demo');
  assert.equal(cap.init.headers.authorization, undefined);
  assert.equal(r.demo, true);
});

test('missing key on an authed call throws before fetch', async () => {
  const ff = new FrameFetch({ fetch: async () => { throw new Error('should not be called'); } });
  await assert.rejects(() => ff.metadata('https://youtu.be/x'), FrameFetchError);
});

test('API error maps to FrameFetchError with status + code', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { ok: false, status: 402, body: { error: { code: 'INSUFFICIENT_CREDIT', message: 'no credit', hint: 'top up' } } }) });
  await assert.rejects(() => ff.transcript('https://youtu.be/x'), (e) => {
    assert.ok(e instanceof FrameFetchError);
    assert.equal(e.status, 402);
    assert.equal(e.code, 'INSUFFICIENT_CREDIT');
    assert.equal(e.hint, 'top up');
    return true;
  });
});

test('custom baseUrl is honored and trailing slash trimmed', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'k', baseUrl: 'http://localhost:8787/', fetch: fakeFetch(cap, { body: {} }) });
  await ff.platforms();
  assert.equal(cap.url, 'http://localhost:8787/v1/platforms');
});

test('extract forwards translate/voice/comments_cap/ask/publish in the body', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { platform: 'youtube', cost: { totalMicros: 1000 } } }) });
  await ff.extract({
    url: 'https://youtu.be/x',
    fields: ['transcript', 'comments'],
    translate: 'de',
    voice: 'nova',
    comments_cap: 50,
    ask: 'What tool do they recommend?',
    publish: true,
  });
  assert.deepEqual(JSON.parse(cap.init.body), {
    url: 'https://youtu.be/x',
    fields: ['transcript', 'comments'],
    translate: 'de',
    voice: 'nova',
    comments_cap: 50,
    ask: 'What tool do they recommend?',
    publish: true,
  });
});

test('ask() is a thin wrapper over extract() with the ask param set', async () => {
  const cap = {};
  const ff = new FrameFetch({
    apiKey: 'ff_test',
    fetch: fakeFetch(cap, { body: { platform: 'youtube', ask: { answer: '42', quotes: [], confidence: 'high', based_on: ['transcript'] } } }),
  });
  const r = await ff.ask('https://youtu.be/x', 'What is the answer?');
  assert.equal(cap.url, 'https://framefetch.net/v1/extract');
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', ask: 'What is the answer?' });
  assert.equal(r.ask.answer, '42');
});

test('format param is sent as a query string, not a body field', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { platform: 'youtube' } }) });
  await ff.extract({ url: 'https://youtu.be/x', fields: ['transcript'], format: 'srt' });
  assert.equal(cap.url, 'https://framefetch.net/v1/extract?format=srt');
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', fields: ['transcript'] });
});

test('transcript() forwards translate and routes format to the query string', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { platform: 'youtube' } }) });
  await ff.transcript('https://youtu.be/x', { translate: 'ja', format: 'vtt' });
  assert.equal(cap.url, 'https://framefetch.net/v1/transcript?format=vtt');
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', translate: 'ja' });
});

test('a text/vtt response is returned as a plain string, not parsed as JSON', async () => {
  const cap = {};
  const ff = new FrameFetch({
    apiKey: 'ff_test',
    fetch: async (url, init) => {
      cap.url = url; cap.init = init;
      return {
        ok: true, status: 200,
        headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'text/vtt; charset=utf-8' : null) },
        text: async () => 'WEBVTT\n\n00:00.000 --> 00:02.000\nHello world\n',
        json: async () => { throw new Error('should not be called for a text response'); },
      };
    },
  });
  const r = await ff.transcript('https://youtu.be/x', { format: 'vtt' });
  assert.equal(r, 'WEBVTT\n\n00:00.000 --> 00:02.000\nHello world\n');
});

// ── 0.4.0: the wrappers for the fields/endpoints the live API gained after 0.3.0 ──────────────────

test('digest() is extract() with fields:["digest"]', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { digest: { gist: 'g' } } }) });
  const r = await ff.digest('https://youtu.be/x');
  assert.equal(cap.url, 'https://framefetch.net/v1/extract');
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', fields: ['digest'] });
  assert.equal(r.digest.gist, 'g');
});

test('audioDigest() sends fields:["audio_digest"] and forwards voice', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { audio_digest: { url: 'https://x/y.mp3' } } }) });
  const r = await ff.audioDigest('https://youtu.be/x', { voice: 'nova' });
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', fields: ['audio_digest'], voice: 'nova' });
  assert.equal(r.audio_digest.url, 'https://x/y.mp3');
});

test('structured() sends fields:["structured"]', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { structured: { chapters: [] } } }) });
  await ff.structured('https://youtu.be/x');
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', fields: ['structured'] });
});

test('comments() sends fields:["comments"] and forwards comments_cap', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { comments: { items: [] } } }) });
  await ff.comments('https://youtu.be/x', { comments_cap: 25 });
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', fields: ['comments'], comments_cap: 25 });
});

test('commentSentiment() sends fields:["comment_sentiment"] (API adds "comments" itself)', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { comment_sentiment: { summary: 's' } } }) });
  const r = await ff.commentSentiment('https://youtu.be/x');
  assert.deepEqual(JSON.parse(cap.init.body), { url: 'https://youtu.be/x', fields: ['comment_sentiment'] });
  assert.equal(r.comment_sentiment.summary, 's');
});

test('an explicit fields array overrides a wrapper default', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: {} }) });
  await ff.digest('https://youtu.be/x', { fields: ['digest', 'metadata'] });
  assert.deepEqual(JSON.parse(cap.init.body).fields, ['digest', 'metadata']);
});

test('search() posts query + options to /v1/search with auth', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { platform: 'youtube', query: 'cats', results: [{ url: 'https://youtu.be/a' }] } }) });
  const r = await ff.search('cats', { limit: 3 });
  assert.equal(cap.url, 'https://framefetch.net/v1/search');
  assert.equal(cap.init.headers.authorization, 'Bearer ff_test');
  assert.deepEqual(JSON.parse(cap.init.body), { query: 'cats', limit: 3 });
  assert.equal(r.results[0].url, 'https://youtu.be/a');
});

test('batch() posts urls + shared options to /v1/batch', async () => {
  const cap = {};
  const ff = new FrameFetch({ apiKey: 'ff_test', fetch: fakeFetch(cap, { body: { results: [{ url: 'https://youtu.be/a', ok: true }] } }) });
  const r = await ff.batch(['https://youtu.be/a', 'https://youtu.be/b'], { fields: ['metadata'] });
  assert.equal(cap.url, 'https://framefetch.net/v1/batch');
  assert.deepEqual(JSON.parse(cap.init.body), { urls: ['https://youtu.be/a', 'https://youtu.be/b'], fields: ['metadata'] });
  assert.equal(r.results[0].ok, true);
});

test('search() without a key throws before any fetch (it is a billed endpoint)', async () => {
  const ff = new FrameFetch({ fetch: async () => { throw new Error('should not be called'); } });
  await assert.rejects(() => ff.search('cats'), FrameFetchError);
});
