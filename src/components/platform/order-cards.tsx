import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { money } from '@/lib/loyalty';
import { isAcceptableOrderStatus, nextOrderStatuses, PREP_MINUTE_OPTIONS, countdownSeconds, formatCountdown } from '@/lib/staff';

export type OrderRow = {
  id: string; number: number; status: string; created_at: string;
  table_number: string | number; total: number | string; discount?: number | string | null;
  items: unknown; user_id?: string | null; customer_name?: string | null;
  prep_minutes?: number | null; ready_at?: string | null;
};

type Props = {
  orders: OrderRow[];
  customers: { user_id: string; full_name: string; phone?: string | null }[];
  currency: string;
  demo: boolean;
  busy: boolean;
  onView: (id: string) => void;
  onAccept: (order: OrderRow, minutes: number) => void;
  onStatus: (order: OrderRow, status: string) => void;
  onCancel: (order: OrderRow) => void;
};

type Item = { name?: string; quantity?: number; price?: number };

export function OrderCards({ orders, customers, currency, demo, busy, onView, onAccept, onStatus, onCancel }: Props) {
  const [prep, setPrep] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});

  function accept(o: OrderRow) {
    const minutes = prep[o.id] === 'custom' ? Number(custom[o.id]) : Number(prep[o.id] ?? 15);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
      toast.error('Choose prep time 1–120 minutes');
      return;
    }
    onAccept(o, minutes);
  }

  return (
    <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {orders.map((o) => {
        const customer = customers.find((c) => c.user_id === o.user_id);
        const items = (Array.isArray(o.items) ? o.items : []) as Item[];
        const left = o.ready_at ? countdownSeconds(o.ready_at, Date.now()) ?? 0 : null;
        return (
          <article key={o.id} className="rounded-2xl border border-slate-200 bg-white p-4 text-slate-900">
            <header>
              <button type="button" className="text-xl font-bold underline-offset-4 hover:underline" onClick={() => onView(o.id)}>
                Order #{o.number}
              </button>
              <p className="text-sm">Status <strong className={o.status === 'Cancelled' ? 'text-red-700' : 'text-emerald-700'}>{o.status}</strong></p>
              <p className="text-sm text-slate-600">{new Date(o.created_at).toLocaleString()}</p>
            </header>

            <div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3 text-sm">
              <span>Table {o.table_number}</span>
              <span>{customer?.full_name ?? o.customer_name ?? 'Guest account'}</span>
              {customer?.phone && <span className="w-full text-slate-600">{customer.phone}</span>}
            </div>

            <ul className="mt-3 border-t-2 border-dashed border-slate-300 pt-2">
              {items.map((item, i) => (
                <li key={i} className="flex items-start gap-3 py-1.5">
                  <span className={`min-w-10 rounded-md py-0.5 text-center font-bold ${Number(item.quantity) > 1 ? 'bg-amber-300' : 'bg-slate-100'}`}>
                    {item.quantity ?? 1}×
                  </span>
                  <span className="flex-1 font-semibold">{item.name ?? 'Item'}</span>
                  <span className="whitespace-nowrap">{money(Number(item.price ?? 0), currency)} each</span>
                </li>
              ))}
            </ul>

            <div className="mt-2 border-t-2 border-dashed border-slate-300 pt-3">
              {Number(o.discount) > 0 && (
                <p className="flex justify-between text-sm text-emerald-700">
                  <span>Discount</span><span>−{money(Number(o.discount), currency)}</span>
                </p>
              )}
              <p className="flex items-center justify-between">
                <span className="text-lg">Total</span>
                <strong className="whitespace-nowrap text-3xl">{money(Number(o.total), currency)}</strong>
              </p>
            </div>

            <div className="mt-4 grid gap-2">
              {isAcceptableOrderStatus(o.status) && !demo ? (
                <>
                  <label className="flex items-center justify-between text-sm">
                    Prep time
                    <select className="rounded-md border border-slate-300 bg-white p-2" value={prep[o.id] ?? '15'} onChange={(e) => setPrep((p) => ({ ...p, [o.id]: e.target.value }))}>
                      {PREP_MINUTE_OPTIONS.map((m) => <option key={m} value={m}>{m} min</option>)}
                      <option value="custom">Custom</option>
                    </select>
                  </label>
                  {prep[o.id] === 'custom' && (
                    <input className="rounded-md border border-slate-300 bg-white p-2" aria-label="Custom prep minutes" type="number" min={1} max={120} placeholder="Minutes" value={custom[o.id] ?? ''} onChange={(e) => setCustom((c) => ({ ...c, [o.id]: e.target.value }))} />
                  )}
                  <Button className="h-12" disabled={busy} onClick={() => accept(o)}>Accept order</Button>
                  <button type="button" className="py-2 text-sm text-red-700" disabled={busy} onClick={() => onCancel(o)}>Cancel order</button>
                </>
              ) : o.status === 'Preparing' ? (
                <>
                  <p className="text-center text-sm text-slate-600">
                    {o.prep_minutes ? `Prep time ${o.prep_minutes} min. ` : ''}
                    {left === null ? '' : left > 0 ? `Ready in ${formatCountdown(left)}` : 'Ready time reached'}
                  </p>
                  <Button className="h-12" disabled={demo || busy} onClick={() => onStatus(o, 'Ready')}>Mark ready</Button>
                </>
              ) : o.status === 'Ready' ? (
                <Button className="h-12" disabled={demo || busy} onClick={() => onStatus(o, 'Completed')}>Complete</Button>
              ) : o.status !== 'Completed' && o.status !== 'Cancelled' ? (
                <select className="rounded-md border border-slate-300 bg-white p-2" aria-label={`Status of order ${o.number}`} value={o.status} disabled={demo || busy} onChange={(e) => (e.target.value === 'Cancelled' ? onCancel(o) : onStatus(o, e.target.value))}>
                  {[o.status, ...nextOrderStatuses(o.status as never)].map((s) => <option key={s}>{s}</option>)}
                </select>
              ) : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}
