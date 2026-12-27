// The anonymous play count's store: a Cloudflare Worker in front of a D1
// database (binding DB). The live game sends one tick when a run ends
// (sendPlayTick in src/02-config.js); this adds one to a daily total and
// keeps nothing else. No per-run rows, no IP address, no headers, no logs.
// See play-count/README.md for what is counted and how this is deployed.

const LIVE_ORIGIN = 'https://snehiths19.github.io';
// Stops counting for the day well inside the free plan (two row writes a tick).
const DAY_CAP = 20000;
const MAX_BODY = 300;

const MODES = ['classic', 'updated', 'daily'];
const CAUSES = ['small', 'big', 'bird', 'tower', 'row', 'pit', 'ramp', 'leap', 'cluster', 'gap'];
const RUNS = ['1', '2', '3', '4-5', '6-10', '11+'];
const BACKS = ['first', 'same', '1', '2-6', '7-29', '30+'];

// The checked tick, or null. Anything unexpected is dropped, never stored.
export function readTick(text) {
  if (typeof text !== 'string' || text.length > MAX_BODY) return null;
  let t;
  try {
    t = JSON.parse(text);
  } catch {
    return null;
  }
  if (!t || typeof t !== 'object') return null;
  if (!MODES.includes(t.m) || !RUNS.includes(t.r) || !BACKS.includes(t.d)) return null;
  if (!Number.isInteger(t.s) || t.s < 0 || t.s > 2000 || t.s % 50 !== 0) return null;
  if (typeof t.v !== 'string' || !/^[0-9a-f]{7}$/.test(t.v)) return null;
  return {
    mode: t.m,
    score: t.s,
    cause: CAUSES.includes(t.c) ? t.c : 'other',
    run: t.r,
    back: t.d,
    version: t.v,
  };
}

const NO_CONTENT = () => new Response(null, { status: 204 });

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Rex Run play count', { status: 200 });
    if (request.headers.get('Origin') !== LIVE_ORIGIN) return new Response(null, { status: 403 });
    const tick = readTick(await request.text());
    if (!tick) return new Response(null, { status: 400 });
    const day = new Date().toISOString().slice(0, 10);
    try {
      const room = await env.DB.prepare(
        'INSERT INTO day_total (day, n) VALUES (?1, 1) ' +
          'ON CONFLICT (day) DO UPDATE SET n = n + 1 WHERE n < ?2 RETURNING n'
      )
        .bind(day, DAY_CAP)
        .first();
      if (!room) return NO_CONTENT();
      await env.DB.prepare(
        'INSERT INTO counts (day, version, mode, score, cause, run, back, n) ' +
          'VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1) ' +
          'ON CONFLICT (day, version, mode, score, cause, run, back) DO UPDATE SET n = n + 1'
      )
        .bind(day, tick.version, tick.mode, tick.score, tick.cause, tick.run, tick.back)
        .run();
    } catch {
      // Over a free-plan limit or the database is away: the tick is lost.
    }
    return NO_CONTENT();
  },

  // Monthly: totals older than 12 months are deleted.
  async scheduled(event, env) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM counts WHERE day < date('now', '-12 months')"),
      env.DB.prepare("DELETE FROM day_total WHERE day < date('now', '-12 months')"),
    ]);
  },
};
