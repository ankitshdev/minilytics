import { useState, type ReactNode } from 'react';
import { RowsSkeleton } from './Skeleton';
import { Glyph } from './Glyph';
import { usePref } from '../lib/prefs';
import { api, qs, type BreakdownRow } from '../lib/api';
import { displayName } from '../../shared/names';
import { useDash } from '../lib/context';
import { countryName, fmtAgo, fmtDateTime, fmtDuration, fmtNumber, fmtPaidIn, fmtPct } from '../lib/format';
import { useApi } from '../lib/useApi';
import { Avatar, BrowserIcon, DeviceIcon, Flag, OSIcon, SourceIcon } from './Icons';

type Tab = 'goal' | 'funnel' | 'user' | 'journey';

export function GoalsPanel({ totalVisitors }: { totalVisitors: number }) {
  const { shared } = useDash();
  const [saved, setTab] = usePref<Tab>('ml_tab_goals', 'journey');
  const [search, setSearch] = useState('');
  // Users and Journey list people (names, emails, what they paid), so a public link only gets the aggregates.
  const tabs: Tab[] = shared ? ['goal', 'funnel'] : ['goal', 'funnel', 'user', 'journey'];
  const tab = tabs.includes(saved) ? saved : 'goal';
  return (
    <div className="card p-4 shadow-none sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
        <div className="tabs">
          {tabs.map((t) => (
            <button key={t} className={`tab capitalize ${tab === t ? 'tab-active' : ''}`} onClick={() => setTab(t)}>
              {t === 'journey' ? 'Journey' : t === 'user' ? 'Users' : t === 'goal' ? 'Goals' : 'Funnel'}
            </button>
          ))}
        </div>
        {(tab === 'user' || tab === 'journey') && (
          <input className="input max-w-[220px]" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
        )}
      </div>
      {tab === 'goal' && <Goals totalVisitors={totalVisitors} />}
      {tab === 'funnel' && <Funnels />}
      {tab === 'user' && <Users search={search} />}
      {tab === 'journey' && <Journey search={search} />}
    </div>
  );
}

function Goals({ totalVisitors }: { totalVisitors: number }) {
  const { base, shared, q, reloadKey, money, addFilter } = useDash();
  const { data } = useApi<BreakdownRow[]>(`${base}/breakdown?${qs(q, { dim: 'goal' })}`, reloadKey);
  if (!data) return <RowsSkeleton rows={5} />;
  if (!data.length && shared) return <div className="p-8 text-center text-sm text-stone-500">No goals in this period.</div>;
  if (!data.length)
    return (
      <div className="p-8 text-center text-sm text-stone-500">
        No goals yet. Add <code className="rounded bg-stone-100 px-1">data-ml-goal="signup_click"</code> to any button, or call{' '}
        <code className="rounded bg-stone-100 px-1">window.minilytics('goal', 'signup')</code>.
      </div>
    );
  return (
    // Five columns don't fit a phone: it shows visitors (with the conversion under them) and revenue.
    <div className="overflow-x-auto">
    <table className="w-full text-sm sm:min-w-[480px]">
      <thead>
        <tr className="text-left text-stone-500">
          <th className="px-3 pb-2 font-medium max-sm:pl-0">Goal</th>
          <th className="pb-2 text-right font-medium">Visitors</th>
          <th className="pb-2 text-right font-medium max-sm:hidden">Completions</th>
          <th className="pb-2 text-right font-medium max-sm:hidden">Conversion</th>
          <th className="px-3 pb-2 text-right font-medium max-sm:pr-0">Revenue</th>
        </tr>
      </thead>
      <tbody>
        {data.map((g) => (
          <tr key={g.label} className="cursor-pointer border-t border-stone-100 hover:bg-stone-50" onClick={() => addFilter('goal', g.label ?? '')} title="Filter by visitors who completed this goal">
            <td className="px-3 py-2.5 font-medium [overflow-wrap:anywhere] max-sm:pl-0"><span className="flex items-center gap-2"><Glyph name="target" size={15} className="shrink-0 text-zinc-400" />{g.label}</span></td>
            <td className="py-2.5 text-right">
              {fmtNumber(g.visitors)}
              {totalVisitors > 0 && <div className="text-xs text-stone-500 sm:hidden">{fmtPct(g.visitors / totalVisitors, 1)}</div>}
            </td>
            <td className="py-2.5 text-right max-sm:hidden">{fmtNumber(g.pageviews ?? 0)}</td>
            <td className="py-2.5 text-right max-sm:hidden">{totalVisitors ? fmtPct(g.visitors / totalVisitors, 1) : '—'}</td>
            <td className="px-3 py-2.5 text-right max-sm:pr-0">{money(g.revenue)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

interface FunnelDef {
  id: string;
  name: string;
  steps: { type: 'page' | 'goal'; value: string }[];
}

function Funnels() {
  const { site, base, shared, q, reloadKey } = useDash();
  const [version, setVersion] = useState(0);
  const { data: funnels } = useApi<FunnelDef[]>(`${base}/funnels`, version);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const current = funnels?.find((f) => f.id === selected) ?? funnels?.[0];
  const { data: stats } = useApi<(FunnelDef['steps'][0] & { visitors: number })[]>(
    current ? `${base}/funnels/${current.id}/stats?${qs(q)}` : null,
    reloadKey + version,
  );

  if (!funnels) return <RowsSkeleton rows={5} />;
  if (shared && !funnels.length) return <div className="p-8 text-center text-sm text-stone-500">No funnels yet.</div>;
  if (creating || !funnels.length)
    return (
      <FunnelForm
        onDone={(id) => {
          setCreating(false);
          if (id) setSelected(id);
          setVersion((v) => v + 1);
        }}
        canCancel={funnels.length > 0}
      />
    );

  const top = stats?.[0]?.visitors || 0;
  return (
    <div className="px-3 pb-3">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select className="input w-auto py-1.5" value={current?.id} onChange={(e) => setSelected(e.target.value)}>
          {funnels.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        {!shared && (
          <button className="btn py-1.5" onClick={() => setCreating(true)}>
            + New funnel
          </button>
        )}
        {current && !shared && (
          <button
            className="btn py-1.5 text-red-600"
            onClick={async () => {
              if (!confirm(`Delete funnel "${current.name}"?`)) return;
              await api(`/api/sites/${site.id}/funnels/${current.id}`, { method: 'DELETE' });
              setSelected(null);
              setVersion((v) => v + 1);
            }}
          >
            Delete
          </button>
        )}
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.max(1, stats?.length ?? 1)}, minmax(0, 1fr))` }}>
        {stats?.map((s, i) => {
          const pct = top ? s.visitors / top : 0;
          const prev = i ? stats[i - 1].visitors : s.visitors;
          return (
            <div key={i} className="min-w-0">
              <div className="flex h-48 items-end rounded-xl bg-stone-50">
                <div className="w-full rounded-xl bg-visitors/70 transition-all" style={{ height: `${Math.max(pct * 100, 2)}%` }} />
              </div>
              <div className="mt-2 truncate text-sm font-medium" title={s.value}>
                <span className="text-zinc-400">{i + 1}.</span> {s.type === 'goal' && <Glyph name="target" size={13} className="-mt-0.5 inline text-zinc-400" />} {s.value}
              </div>
              <div className="text-sm text-stone-600">
                {fmtNumber(s.visitors)} visitors · {fmtPct(pct)}
              </div>
              {i > 0 && <div className="text-xs text-red-500">−{prev ? fmtPct(1 - s.visitors / prev) : '0%'} drop-off</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FunnelForm({ onDone, canCancel }: { onDone: (id?: string) => void; canCancel: boolean }) {
  const { site } = useDash();
  const [name, setName] = useState('Signup funnel');
  const [steps, setSteps] = useState<FunnelDef['steps']>([
    { type: 'page', value: '/' },
    { type: 'page', value: '/pricing' },
    { type: 'goal', value: 'checkout' },
  ]);
  const [error, setError] = useState('');
  const set = (i: number, patch: Partial<FunnelDef['steps'][0]>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <form
      className="max-w-xl space-y-3 px-3 pb-3"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const f = await api<FunnelDef>(`/api/sites/${site.id}/funnels`, { method: 'POST', json: { name, steps } });
          onDone(f.id);
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <p className="text-sm text-stone-500">Steps are counted in order per visitor. Page paths support wildcards like <code>/blog/*</code>.</p>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Funnel name" />
      {steps.map((s, i) => (
        <div key={i} className="flex gap-2">
          <select className="input w-28" value={s.type} onChange={(e) => set(i, { type: e.target.value as 'page' | 'goal' })}>
            <option value="page">Page</option>
            <option value="goal">Goal</option>
          </select>
          <input className="input" value={s.value} onChange={(e) => set(i, { value: e.target.value })} placeholder={s.type === 'page' ? '/pricing' : 'signup'} />
          <button type="button" className="btn w-9 shrink-0 px-0" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))} disabled={steps.length <= 2} aria-label="Remove step">
            <Glyph name="x" size={15} />
          </button>
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" className="btn" onClick={() => setSteps((s) => [...s, { type: 'page', value: '' }])} disabled={steps.length >= 10}>
          + Step
        </button>
        <button className="btn-dark">Save funnel</button>
        {canCancel && (
          <button type="button" className="btn" onClick={() => onDone()}>
            Cancel
          </button>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}

function VisitorCell({ id, name, email, country, city, device, os, browser, badge, phoneLine }: Record<string, any>) {
  return (
    <div className="flex items-center gap-3">
      <Avatar id={id} size={44} />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{displayName(id, name, email)}</span>
          {badge}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 max-sm:gap-x-1.5 text-sm text-stone-500">
          <span className="flex items-center gap-1">
            <Flag cc={country} size={15} /> {city ? `${city}, ` : ''}
            {countryName(country)}
          </span>
          <span className="flex items-center gap-1">
            <DeviceIcon name={device} size={15} /> <span className="max-sm:hidden">{device}</span>
          </span>
          <span className="flex items-center gap-1">
            <OSIcon name={os} size={15} /> <span className="max-sm:hidden">{os}</span>
          </span>
          <span className="flex items-center gap-1">
            <BrowserIcon name={browser} size={15} /> <span className="max-sm:hidden">{browser}</span>
          </span>
        </div>
        {/* The columns a phone has no room for. */}
        <div className="mt-0.5 text-xs text-stone-500 sm:hidden">{phoneLine}</div>
      </div>
    </div>
  );
}

function matches(r: Record<string, any>, search: string) {
  if (!search) return true;
  const s = search.toLowerCase();
  return ['name', 'email', 'pay_email', 'pay_name', 'source', 'country', 'city', 'visitor_id', 'utm_campaign', 'ref'].some((k) =>
    String(r[k] ?? '').toLowerCase().includes(s),
  );
}

function ShowAll({ total, shown, onClick }: { total: number; shown: number; onClick: () => void }) {
  if (total <= shown) return null;
  return (
    <button className="mx-auto mt-3 block text-xs max-sm:min-h-10 max-sm:px-4 font-semibold uppercase tracking-wider text-stone-500 hover:text-ink" onClick={onClick}>
      Show all {total}
    </button>
  );
}

const MATCH_LABELS: Record<string, string> = {
  return_page: 'return page',
  customer: 'earlier payment',
  email: 'email',
  timing: 'checkout click timing',
};

function Journey({ search }: { search: string }) {
  const { site, q, reloadKey, money, openVisitor } = useDash();
  const [all, setAll] = useState(false);
  const [version, setVersion] = useState(0);
  const [rematch, setRematch] = useState<string | null>(null);
  const [reasons, setReasons] = useState<{ id: string; name: string | null; matched: boolean; reason: string | null }[]>([]);
  const { data } = useApi<any[]>(`/api/sites/${site.id}/customers?${qs(q)}`, reloadKey + version);
  if (!data) return <RowsSkeleton rows={5} />;
  if (!data.length)
    return <div className="p-8 text-center text-sm text-stone-500">No payments in this period. Connect Dodo Payments or Stripe in site settings to see who paid and where they came from.</div>;
  const unmatched = data.filter((r) => !r.visitor_id).length;
  return (
    <div className="overflow-x-auto">
      {unmatched > 0 && (
        <div className="mx-3 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            {unmatched} payment{unmatched > 1 ? 's' : ''} not linked to a visitor yet.{' '}
            <a className="underline" href={`/site/${site.id}/settings`}>
              Why?
            </a>
          </span>
          <button
            className="btn py-1.5"
            disabled={rematch === 'working'}
            onClick={async () => {
              setRematch('working');
              const r = await api<{ matched: number; checked: number; details: typeof reasons }>(`/api/sites/${site.id}/rematch`, {
                method: 'POST',
              });
              setRematch(`Matched ${r.matched} of ${r.checked}`);
              setReasons(r.details ?? []);
              setVersion((v) => v + 1);
            }}
          >
            {rematch === 'working' ? 'Matching…' : rematch ?? 'Try matching again'}
          </button>
          {reasons.length > 0 && (
            <ul className="w-full space-y-1 border-t border-amber-200 pt-2 text-xs">
              {reasons.map((r) => (
                <li key={r.id}>
                  <b>{r.name ?? r.id}</b>: {r.matched ? '✓ matched' : '✗ not matched'}
                  {r.reason ? ` · ${r.reason}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <table className="w-full sm:min-w-[760px] text-[0.9375rem]">
        <thead>
          <tr className="text-left text-sm text-stone-500">
            <th className="px-3 pb-3 font-medium max-sm:pl-0">Visitor</th>
            <th className="pb-3 font-medium max-sm:hidden">Source</th>
            <th className="pb-3 font-medium max-sm:text-right">Spent</th>
            <th className="pb-3 font-medium max-sm:hidden">Time to complete</th>
            <th className="pb-3 font-medium max-sm:hidden">Completed at</th>
          </tr>
        </thead>
        <tbody>
          {data
            .filter((r) => matches(r, search))
            .slice(0, all || search ? undefined : 10)
            .map((r) => (
              <tr
                key={r.id}
                className={`border-t border-stone-100 ${r.visitor_id ? 'cursor-pointer hover:bg-stone-50' : ''}`}
                onClick={() => r.visitor_id && openVisitor(r.visitor_id)}
              >
                <td className="px-3 py-4 max-sm:w-full max-sm:max-w-0 max-sm:pl-0">
                  <VisitorCell
                    id={r.visitor_id ?? r.id}
                    name={r.name ?? r.pay_name}
                    email={r.email ?? r.pay_email}
                    country={r.country}
                    city={null}
                    phoneLine={`${r.session_id ? r.source : 'Not attributed'} · ${fmtDateTime(r.ts, site.timezone)}`}
                    device={r.device}
                    os={r.os}
                    browser={r.browser}
                    badge={
                      <span className="rounded-full bg-revenueSoft/60 px-2 py-0.5 text-[0.6875rem] font-medium text-revenue max-sm:hidden">
                        {r.renewal ? 'Returning' : 'Customer'}
                      </span>
                    }
                  />
                </td>
                <td className="py-4 max-sm:hidden">
                  {r.session_id ? (
                    <div className="flex items-center gap-2">
                      <SourceIcon source={r.source} domain={r.referrer_domain} />
                      <div>
                        <div>{r.source}</div>
                        {(r.utm_campaign || r.ref) && <div className="text-xs text-stone-500">{r.utm_campaign || r.ref}</div>}
                        {r.matched_by && r.matched_by !== 'metadata' && (
                          <div className="text-xs text-stone-400" title="How this payment was linked to the visitor">
                            matched by {MATCH_LABELS[r.matched_by] ?? r.matched_by}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <span className="text-stone-400" title="No visitor id in the payment metadata, and no return-page, email or timing match">
                      Not attributed
                    </span>
                  )}
                </td>
                <td className="py-4 font-medium max-sm:whitespace-nowrap max-sm:text-right">
                  {money(r.amount)}
                  {fmtPaidIn(r) && (
                    <div className="text-xs font-normal text-stone-500" title={`Paid in ${r.original_currency}, converted at that day's exchange rate`}>
                      paid {fmtPaidIn(r)}
                    </div>
                  )}
                </td>
                <td className="py-4 max-sm:hidden">
                  {r.first_seen ? fmtAgo(r.ts - r.first_seen) : '—'}
                  {r.visits > 0 && <div className="text-xs text-stone-500">{r.visits} visit{r.visits > 1 ? 's' : ''}</div>}
                </td>
                <td className="py-4 max-sm:hidden">{fmtDateTime(r.ts, site.timezone)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {!search && <ShowAll total={data.length} shown={all ? data.length : 10} onClick={() => setAll(true)} />}
    </div>
  );
}

const USER_SORTS = { source: 'Source', sessions: 'Visits', pageviews: 'Pages', duration: 'Time', spent: 'Spent', last_seen: 'Last seen' };
type UserSort = { col: keyof typeof USER_SORTS; dir: 'asc' | 'desc' };

function SortTh({ col, sort, onSort, className, children }: { col: UserSort['col']; sort: UserSort; onSort: (col: UserSort['col']) => void; className: string; children: ReactNode }) {
  const active = sort.col === col;
  return (
    <th className={`pb-3 font-medium ${className}`} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button className={`whitespace-nowrap transition-colors hover:text-ink ${active ? 'font-semibold text-ink' : ''}`} onClick={() => onSort(col)} title={`Sort by ${USER_SORTS[col].toLowerCase()}`}>
        {children}
        {active && (sort.dir === 'asc' ? ' ↑' : ' ↓')}
      </button>
    </th>
  );
}

function Users({ search }: { search: string }) {
  const { site, q, reloadKey, money, openVisitor } = useDash();
  const [all, setAll] = useState(false);
  const [sort, setSort] = usePref<UserSort>('ml_sort_users', { col: 'last_seen', dir: 'desc' });
  // The same column again turns the order round; a new one starts with the biggest (or A for names).
  const onSort = (col: UserSort['col']) =>
    setSort((s) => ({ col, dir: s.col === col ? (s.dir === 'asc' ? 'desc' : 'asc') : col === 'source' ? 'asc' : 'desc' }));
  const sortProps = { sort, onSort };
  const { data, stale } = useApi<any[]>(`/api/sites/${site.id}/visitors?${qs(q, { sort: sort.col, dir: sort.dir })}`, reloadKey);
  if (!data) return <RowsSkeleton rows={5} />;
  if (!data.length) return <div className="p-8 text-center text-sm text-stone-500">No visitors in this period.</div>;
  return (
    <div className={`overflow-x-auto transition-opacity duration-150 ${stale ? 'opacity-50' : ''}`}>
      {/* Phones hide most columns, so they get the choice as a menu. */}
      <div className="mb-3 flex items-center gap-2 sm:hidden">
        <select className="input w-auto" aria-label="Sort users by" value={sort.col} onChange={(e) => onSort(e.target.value as UserSort['col'])}>
          {Object.entries(USER_SORTS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <button className="btn" onClick={() => onSort(sort.col)} aria-label={sort.dir === 'asc' ? 'Lowest first, tap to reverse' : 'Highest first, tap to reverse'}>
          {sort.dir === 'asc' ? '↑' : '↓'}
        </button>
      </div>
      <table className="w-full sm:min-w-[760px] text-[0.9375rem]">
        <thead>
          <tr className="text-left text-sm text-stone-500">
            <th className="px-3 pb-3 font-medium max-sm:pl-0">Visitor</th>
            <SortTh col="source" {...sortProps} className="max-sm:hidden">Source</SortTh>
            <SortTh col="sessions" {...sortProps} className="text-right max-sm:hidden">Visits</SortTh>
            <SortTh col="pageviews" {...sortProps} className="text-right max-sm:hidden">Pages</SortTh>
            <SortTh col="duration" {...sortProps} className="text-right">Time<span className="sm:hidden"> spent</span></SortTh>
            <SortTh col="spent" {...sortProps} className="text-right max-sm:hidden">Spent</SortTh>
            <SortTh col="last_seen" {...sortProps} className="px-3 text-right max-sm:hidden">Last seen</SortTh>
          </tr>
        </thead>
        <tbody>
          {data
            .filter((r) => matches(r, search))
            .slice(0, all || search ? undefined : 10)
            .map((r) => (
              <tr key={r.visitor_id} className="cursor-pointer border-t border-stone-100 hover:bg-stone-50" onClick={() => openVisitor(r.visitor_id)}>
                <td className="px-3 py-3 max-sm:w-full max-sm:max-w-0 max-sm:pl-0">
                  <VisitorCell
                    id={r.visitor_id}
                    name={r.name}
                    email={r.email}
                    country={r.country}
                    city={r.city}
                    phoneLine={`${r.source} · ${r.sessions > 1 ? `${r.sessions} visits · ` : ''}${r.pageviews} page${r.pageviews === 1 ? '' : 's'} · ${fmtAgo(Date.now() - r.last_seen)} ago`}
                    device={r.device}
                    os={r.os}
                    browser={r.browser}
                    badge={r.spent > 0 ? <span className="rounded-full bg-revenueSoft/60 px-2 py-0.5 text-[0.6875rem] font-medium text-revenue max-sm:hidden">Customer</span> : null}
                  />
                </td>
                <td className="py-3 max-sm:hidden">
                  <div className="flex items-center gap-2">
                    <SourceIcon source={r.source} domain={r.referrer_domain} /> {r.source}
                  </div>
                </td>
                <td className="py-3 text-right max-sm:hidden">{r.sessions}</td>
                <td className="py-3 text-right max-sm:hidden">{r.pageviews}</td>
                <td className="py-3 text-right max-sm:whitespace-nowrap max-sm:pl-3">
                  {fmtDuration(r.duration)}
                  {r.spent > 0 && <div className="text-xs font-medium text-revenue sm:hidden">{money(r.spent)}</div>}
                </td>
                <td className="py-3 text-right max-sm:hidden">{r.spent ? money(r.spent) : '—'}</td>
                <td className="px-3 py-3 text-right text-stone-500 max-sm:hidden">{fmtAgo(Date.now() - r.last_seen)} ago</td>
              </tr>
            ))}
        </tbody>
      </table>
      {!search && <ShowAll total={data.length} shown={all ? data.length : 10} onClick={() => setAll(true)} />}
    </div>
  );
}
