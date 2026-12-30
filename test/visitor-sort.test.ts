import { describe, expect, it } from 'vitest';
import type { Site } from '../src/worker/env';
import { ctxFor, visitors } from '../src/worker/stats';
import { d1, schemaDb } from './helpers/sqlite-d1';

const DAY = 86_400_000;
const now = Date.now();
const site = { id: 's1', domain: 'example.com', timezone: 'UTC', currency: 'USD', created_at: now - 60 * DAY } as Site;

describe('users list order', () => {
  const lite = schemaDb();
  const session = lite.prepare(
    "INSERT INTO sessions (site_id, id, visitor_id, started_at, last_seen_at, pageviews, duration, source, channel) VALUES ('s1', ?, ?, ?, ?, ?, ?, ?, 'Direct')",
  );
  // 300 ordinary visitors, more than the 200 the list holds, and one older than all of them who tops every column.
  for (let i = 0; i < 300; i++) session.run(`a${i}`, `v${i}`, now - DAY - i, now - DAY - i, 1 + (i % 3), i, 'Google');
  for (let i = 0; i < 4; i++) session.run(`old${i}`, 'old', now - 20 * DAY - i, now - 20 * DAY - i, 50, 5000, 'angellist');
  lite.exec(`INSERT INTO payments (id, site_id, provider, ts, amount, kind, currency, visitor_id) VALUES ('p1', 's1', 'api', ${now - 20 * DAY}, 999, 'payment', 'USD', 'old')`);
  const list = (sort?: string, dir?: string) => visitors(ctxFor(d1(lite), site, { period: '30d' }), sort, dir) as Promise<any[]>;

  it('covers everyone in the period, not only the 200 seen last', async () => {
    expect((await list()).some((r) => r.visitor_id === 'old')).toBe(false);
    for (const sort of ['sessions', 'pageviews', 'duration', 'spent']) expect((await list(sort, 'desc'))[0].visitor_id, sort).toBe('old');
    expect((await list('source', 'asc'))[0].visitor_id).toBe('old'); // case is ignored
    expect((await list('last_seen', 'asc'))[0].visitor_id).toBe('old');
  });

  it('keeps the whole list in order both ways', async () => {
    const up = (await list('duration', 'asc')).map((r) => r.duration);
    expect(up).toEqual([...up].sort((a, b) => a - b));
    const down = (await list('duration', 'desc')).map((r) => r.duration);
    expect(down).toEqual([...down].sort((a, b) => b - a));
  });

  it('ignores anything that is not a known column', async () => {
    expect(await list('1; DROP TABLE sessions', 'x')).toEqual(await list());
    expect(await list('constructor')).toEqual(await list());
  });
});
