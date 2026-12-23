import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { BellRing, Store, UserPlus, CheckCheck, Mail, Reply } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  getAdminAlerts,
  markAdminAlertsRead,
  getSupportInbox,
  setSupportMessageStatus,
} from '@/lib/admin.functions';

// Platform owner only: server + database re-check the verified email.
export function AdminSection() {
  const fetchAlerts = useServerFn(getAdminAlerts);
  const markRead = useServerFn(markAdminAlertsRead);
  const fetchInbox = useServerFn(getSupportInbox);
  const setStatus = useServerFn(setSupportMessageStatus);
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['admin-alerts'],
    queryFn: () => fetchAlerts(),
    refetchInterval: 60000,
  });
  const inbox = useQuery({
    queryKey: ['support-inbox'],
    queryFn: () => fetchInbox(),
    refetchInterval: 30000,
  });
  if (query.isPending) return <div className="loading-state">Loading platform alerts…</div>;
  if (query.isError)
    return (
      <div className="loading-state">
        <p role="alert">Platform alerts are only for the StampFlow owner account.</p>
      </div>
    );
  const { notifications, cafes, unread } = query.data;
  return (
    <div>
      <section className="settings-section">
        <h2>
          <BellRing size={16} /> New signups &amp; cafés {unread > 0 ? `(${unread} new)` : ''}
        </h2>
        <p className="muted-copy">
          Every new StampFlow account and every new café appears here. Only you can see this page.
        </p>
        {unread > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await markRead();
              await qc.invalidateQueries({ queryKey: ['admin-alerts'] });
              toast.success('Alerts marked read');
            }}
          >
            <CheckCheck /> Mark all read
          </Button>
        )}
        <div className="record-list">
          {notifications.length === 0 && <p className="muted-copy">No alerts yet.</p>}
          {notifications.map((n) => (
            <div className="record-row" key={n.id}>
              <div>
                <h3>
                  {n.kind === 'cafe_created' ? <Store size={14} /> : <UserPlus size={14} />}{' '}
                  {n.title}
                  {!n.read_at && <span className="badge green"> New</span>}
                </h3>
                <p>
                  {n.actor_email} · {new Date(n.created_at).toLocaleString()}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <h2>
          <Mail size={16} /> Support messages
          {inbox.data && inbox.data.unread > 0 ? ` (${inbox.data.unread} new)` : ''}
        </h2>
        <p className="muted-copy">
          Messages people send from Email Support on stampflow.net appear here. Only you can see
          them.
        </p>
        {inbox.isPending && <p className="muted-copy">Loading support messages…</p>}
        {inbox.isError && (
          <p className="muted-copy" role="alert">
            Support inbox is not ready yet. Apply the latest database update, then refresh.
          </p>
        )}
        <div className="record-list">
          {inbox.data && inbox.data.messages.length === 0 && (
            <p className="muted-copy">No support messages yet.</p>
          )}
          {inbox.data?.messages.map((m) => (
            <div className="record-row" key={m.id}>
              <div>
                <h3>
                  {m.name}
                  {m.status === 'new' && <span className="badge green"> New</span>}
                  {m.status === 'replied' && <span className="badge"> Replied</span>}
                  {m.status === 'read' && <span className="badge"> Read</span>}
                </h3>
                <p>
                  {m.email}
                  {m.cafe ? ` · Café: ${m.cafe}` : ''} ·{' '}
                  {new Date(m.created_at).toLocaleString()}
                </p>
                <p>{m.message}</p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild variant="outline" size="sm">
                    <a href={`mailto:${m.email}?subject=${encodeURIComponent('Re: StampFlow support')}`}>
                      <Reply /> Reply by email
                    </a>
                  </Button>
                  {m.status === 'new' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        await setStatus({ data: { id: m.id, status: 'read' } });
                        await qc.invalidateQueries({ queryKey: ['support-inbox'] });
                        toast.success('Marked read');
                      }}
                    >
                      <CheckCheck /> Mark read
                    </Button>
                  )}
                  {m.status !== 'replied' && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        await setStatus({ data: { id: m.id, status: 'replied' } });
                        await qc.invalidateQueries({ queryKey: ['support-inbox'] });
                        toast.success('Marked replied');
                      }}
                    >
                      <Reply /> Mark replied
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="settings-section">
        <h2>All cafés ({cafes.length})</h2>
        <div className="record-list">
          {cafes.map((c) => (
            <div className="record-row" key={c.id}>
              <div>
                <h3>{c.name}</h3>
                <p>
                  Owner: {c.owner_email || 'unknown'} · Created{' '}
                  {new Date(c.created_at).toLocaleString()} · {c.currency}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
