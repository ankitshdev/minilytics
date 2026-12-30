import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The real tracker script in cookieless mode, over a small stand-in for the browser. */

const source = readFileSync(new URL('../public/js/script.js', import.meta.url), 'utf8');

function browser() {
  const listeners: Record<string, ((e?: any) => void)[]> = {};
  const on = (type: string, fn: (e?: any) => void) => void (listeners[type] ??= []).push(fn);
  const sent: { via: 'fetch' | 'beacon'; body: any }[] = [];
  let answer!: (res: unknown) => void;
  const attrs: Record<string, string> = { 'data-website-id': 'site1', 'data-cookieless': '' };
  const document: any = {
    currentScript: { src: 'https://a.example/js/script.js', getAttribute: (n: string) => attrs[n] ?? null, hasAttribute: (n: string) => n in attrs },
    visibilityState: 'visible', readyState: 'complete', referrer: '', cookie: '', documentElement: {}, querySelectorAll: () => [], addEventListener: on,
  };
  const window: any = {
    document,
    location: { href: 'https://shop.example/', hostname: 'shop.example', protocol: 'https:', pathname: '/', search: '' },
    navigator: { sendBeacon: (_: string, blob: { text: string }) => (sent.push({ via: 'beacon', body: JSON.parse(blob.text) }), true) },
    screen: { width: 390 }, addEventListener: on,
  };
  const go = (_: unknown, __: string, url: string) => {
    const u = new URL(url, window.location.href);
    Object.assign(window.location, { href: u.href, pathname: u.pathname, search: u.search });
  };
  window.history = { pushState: go, replaceState: go };
  const fetch = (_: string, init: { body: string }) => {
    sent.push({ via: 'fetch', body: JSON.parse(init.body) });
    return new Promise((resolve) => (answer = resolve));
  };
  const Blob = class { text: string; constructor(parts: string[]) { this.text = parts.join(''); } };
  const localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  new Function('window', 'document', 'screen', 'fetch', 'Blob', 'localStorage', source)(window, document, window.screen, fetch, Blob, localStorage);
  return {
    goal: (name: string, props?: object) => window.minilytics('goal', name, props),
    push: (url: string) => window.history.pushState(null, '', url),
    replace: (url: string) => window.history.replaceState(null, '', url),
    views: () => sent.filter((s) => s.body.t === 'pageview').map((s) => new URL(s.body.u).pathname + new URL(s.body.u).search),
    goals: () => sent.filter((s) => s.body.t === 'goal'),
    answerPageview: async () => {
      answer({ status: 202, json: async () => ({ vid: 'v1', sid: 's1' }) });
      await vi.advanceTimersByTimeAsync(0);
    },
    fire: (type: string) => listeners[type]?.forEach((fn) => fn({})),
    hide() { document.visibilityState = 'hidden'; this.fire('visibilitychange'); },
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('cookieless tracker: goals wait for the ids of their pageview', () => {
  it('sends them with those ids once the pageview is answered', async () => {
    const b = browser();
    b.goal('signup');
    expect(b.goals()).toEqual([]);
    await b.answerPageview();
    expect(b.goals().map((g) => g.body)).toMatchObject([{ n: 'signup', vid: 'v1', sid: 's1' }]);
  });

  it('sends them, once, when the page is hidden before the answer', async () => {
    const b = browser();
    b.goal('signup');
    b.hide();
    expect(b.goals()).toMatchObject([{ via: 'beacon', body: { n: 'signup' } }]);
    b.fire('pagehide');
    await b.answerPageview();
    await vi.advanceTimersByTimeAsync(5000);
    expect(b.goals()).toHaveLength(1);
  });

  it('sends them after 3 seconds when there is no answer', async () => {
    const b = browser();
    b.goal('signup');
    await vi.advanceTimersByTimeAsync(3000);
    expect(b.goals()).toHaveLength(1);
  });

  it('keeps the props each goal was called with', async () => {
    const b = browser();
    const props = { plan: 'a' };
    b.goal('pick', props);
    props.plan = 'b';
    b.goal('pick', props);
    await b.answerPageview();
    expect(b.goals().map((g) => g.body.p)).toEqual([{ plan: 'a' }, { plan: 'b' }]);
  });
});

describe('pageviews in single-page apps', () => {
  it('does not count a page that only replaces its own query', async () => {
    const b = browser();
    b.replace('/?from=IN');
    b.replace('/');
    await vi.advanceTimersByTimeAsync(10);
    expect(b.views()).toEqual(['/']);
  });

  it('counts a new page once, even when it tidies its query right away', async () => {
    const b = browser();
    b.push('/jobs?utm_source=x');
    b.replace('/jobs');
    await vi.advanceTimersByTimeAsync(10);
    b.replace('/login');
    await vi.advanceTimersByTimeAsync(10);
    b.push('/login?step=2');
    await vi.advanceTimersByTimeAsync(10);
    expect(b.views()).toEqual(['/', '/jobs', '/login', '/login?step=2']);
  });
});
