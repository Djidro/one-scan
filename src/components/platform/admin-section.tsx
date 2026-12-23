import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { BellRing, Store, UserPlus, CheckCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getAdminAlerts, markAdminAlertsRead } from '@/lib/admin.functions';

// Platform owner only: server + database re-check the verified email.
export function AdminSection() {
  const fetchAlerts = useServerFn(getAdminAlerts);
  const markRead = useServerFn(markAdminAlertsRead);
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['admin-alerts'],
    queryFn: () => fetchAlerts(),
    refetchInterval: 60000,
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
