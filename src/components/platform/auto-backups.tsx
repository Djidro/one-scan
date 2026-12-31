import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getBackupUrl, listBackups } from "@/lib/backup.functions";
import { backupFilename } from "@/lib/backup";
import { downloadText } from "@/lib/management";

export function AutoBackups({
  restaurantId,
  cafeName,
}: {
  restaurantId: string;
  cafeName: string;
}) {
  const list = useServerFn(listBackups);
  const sign = useServerFn(getBackupUrl);
  const [busy, setBusy] = useState("");
  const query = useQuery({
    queryKey: ["backups", restaurantId],
    queryFn: () => list({ data: { restaurant_id: restaurantId } }),
  });

  async function download(name: string, date: Date) {
    setBusy(name);
    try {
      const res = await fetch(await sign({ data: { restaurant_id: restaurantId, name } }));
      if (!res.ok || !res.body) throw new Error("Download failed");
      // Stored gzipped; the owner gets a plain .json file.
      const json = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
      downloadText(backupFilename(cafeName, "json", date), json, "application/json");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Download failed");
    } finally {
      setBusy("");
    }
  }

  const files = query.data?.files ?? [];
  const latest = files[0]?.created_at;
  const stale = latest ? Date.now() - Date.parse(latest) > 8 * 86_400_000 : false;
  return (
    <div className="mt-4">
      <p className="muted-copy">Automatic backup: weekly, full history, last 4 kept.</p>
      {query.isPending ? (
        <p className="muted-copy">Loading backups…</p>
      ) : query.error ? (
        <p className="error-text" role="alert">
          Backup status could not be loaded.
        </p>
      ) : (
        <>
          <p className="muted-copy">
            {latest
              ? `Last backup: ${new Date(latest).toLocaleString()}`
              : "No automatic backup yet."}
          </p>
          {query.data.failure && (
            <p className="error-text" role="alert">
              Backup for {query.data.failure.week} failed: {query.data.failure.error}. It is retried
              daily; download a manual backup meanwhile.
            </p>
          )}
          {stale && (
            <p className="error-text" role="alert">
              The last backup is more than 8 days old. Download a manual backup.
            </p>
          )}
          <div className="manage-card-actions">
            {files.map((f) => {
              const date = new Date(f.created_at ?? Date.now());
              return (
                <Button
                  key={f.name}
                  variant="outline"
                  size="sm"
                  disabled={!!busy}
                  onClick={() => void download(f.name, date)}
                >
                  <Download />
                  {busy === f.name ? "Downloading…" : date.toLocaleDateString()}
                </Button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
