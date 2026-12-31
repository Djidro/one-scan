import {describe,it,expect} from "vitest";
import {backupJson,rowsCsv,backupFilename,ORDER_COLUMNS} from "@/lib/backup";
import { weekKey, runBackups, prune, type BackupStore, type RunRecord } from "@/lib/backup-auto";
import { listOwnerBackups, signOwnerBackup } from "@/lib/backup-access";
import { isCronRequest } from "@/lib/cron-auth";
describe("backup",()=>{
 it("json includes menu orders shifts",()=>{const j=JSON.parse(backupJson({restaurant:{name:"Cafe"},products:[{name:"V60"}],orders:[{number:1}],shifts:[{id:"s"}],refunds:[],qr:[]}));expect(j.menu[0].name).toBe("V60");expect(j.orders).toHaveLength(1);expect(j.shifts).toHaveLength(1);});
 it("csv escapes and items",()=>{const c=rowsCsv([{number:2,items:[{quantity:2,name:"Latte, hot"}]}],ORDER_COLUMNS);expect(c).toContain("2 x Latte, hot");});
 it("filename",()=>expect(backupFilename("My Cafe!","json",new Date("2026-12-23"))).toBe("stampflow-backup-my-cafe-2026-12-23.json"));
});

const CAFE_A = "a0000000-0000-4000-8000-000000000000";
const CAFE_B = "b0000000-0000-4000-8000-000000000000";
const NOW = new Date("2026-12-31T02:17:00Z");

function fakeStore({ orders = 0, apiMaxRows = 1000, failFor = "" } = {}) {
  const files = new Map<string, Uint8Array>();
  const runs = new Map<string, RunRecord>();
  const rows = Array.from({ length: orders }, (_, i) => ({ id: String(i).padStart(6, "0"), number: i, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }));
  const store: BackupStore = {
    listRestaurants: async () => [{ id: CAFE_A, name: "A" }, { id: CAFE_B, name: "B" }],
    doneIds: async (week) => new Set([...runs.values()].filter((r) => r.week === week && r.status === "ok").map((r) => r.restaurant_id)),
    page: async (table, rid, after) => {
      if (rid === failFor) throw new Error("boom");
      return table === "orders" ? rows.filter((r) => !after || r.id > after).slice(0, apiMaxRows) : [];
    },
    listFiles: async (rid) => [...files.keys()].filter((k) => k.startsWith(`${rid}/`)).map((k) => k.split("/")[1]!),
    upload: async (path, body) => (files.has(path) ? "exists" : (files.set(path, body), "created")),
    remove: async (paths) => paths.forEach((p) => files.delete(p)),
    record: async (run) => {
      const key = `${run.restaurant_id}/${run.week}`;
      if (run.status === "failed" && runs.get(key)?.status === "ok") return;
      runs.set(key, run);
    },
  };
  return { store, files, runs };
}
const unzip = async (b: Uint8Array) => {
  const ds = new DecompressionStream("gzip");
  const writer = ds.writable.getWriter();
  void writer.write(b as BufferSource);
  void writer.close();
  return JSON.parse(await new Response(ds.readable).text());
};

describe("automatic backup", () => {
  it("uses ISO weeks across year ends", () => {
    expect(weekKey(NOW)).toBe("2026-W53");
    expect(weekKey(new Date("2027-01-03T23:59:00Z"))).toBe("2026-W53");
    expect(weekKey(new Date("2027-01-04T00:00:00Z"))).toBe("2027-W01");
  });
  it("exports every order past the dashboard cap, same shape as manual", async () => {
    for (const apiMaxRows of [1000, 500]) {
      const { store, files } = fakeStore({ orders: 2500, apiMaxRows });
      await runBackups(store, { now: NOW });
      const j = await unzip(files.get(`${CAFE_A}/2026-W53.json.gz`)!);
      expect(j.version).toBe(1);
      expect(Object.keys(j)).toEqual(["app", "version", "exported_at", "restaurant", "menu", "orders", "shifts", "refunds", "qr_codes"]);
      expect(j.orders).toHaveLength(2500);
      expect(new Set(j.orders.map((o: { id: string }) => o.id)).size).toBe(2500);
      expect(j.orders[0].number).toBe(2499);
    }
  });
  it("second run in the same week changes nothing", async () => {
    const { store, files } = fakeStore({ orders: 3 });
    await runBackups(store, { now: NOW });
    const first = files.get(`${CAFE_A}/2026-W53.json.gz`);
    const second = await runBackups(store, { now: new Date("2027-01-02T02:00:00Z") });
    expect(second).toMatchObject({ created: 0, skipped: 2 });
    expect(files.size).toBe(2);
    expect(files.get(`${CAFE_A}/2026-W53.json.gz`)).toBe(first);
  });
  it("keeps the newest 4, leaves other files and cafés alone", async () => {
    const { store, files } = fakeStore();
    for (const w of ["2026-W48", "2026-W49", "2026-W50", "2026-W51", "2026-W52"]) files.set(`${CAFE_A}/${w}.json.gz`, new Uint8Array());
    files.set(`${CAFE_A}/notes.txt`, new Uint8Array());
    files.set(`${CAFE_B}/2026-W01.json.gz`, new Uint8Array());
    await prune(store, CAFE_A);
    expect((await store.listFiles(CAFE_A)).sort()).toEqual(["2026-W49.json.gz", "2026-W50.json.gz", "2026-W51.json.gz", "2026-W52.json.gz", "notes.txt"]);
    expect(await store.listFiles(CAFE_B)).toHaveLength(1);
  });
  it("one café failing is recorded, others continue, retry succeeds", async () => {
    const bad = fakeStore({ failFor: CAFE_A });
    const result = await runBackups(bad.store, { now: NOW });
    expect(result.created).toBe(1);
    expect(result.failed).toEqual([{ restaurant_id: CAFE_A, error: "boom" }]);
    expect(bad.runs.get(`${CAFE_A}/2026-W53`)).toMatchObject({ status: "failed", error: "boom" });
    const good = fakeStore();
    bad.store.page = good.store.page;
    expect(await runBackups(bad.store, { now: NOW })).toMatchObject({ created: 1, skipped: 1, failed: [] });
    expect(bad.runs.get(`${CAFE_A}/2026-W53`)?.status).toBe("ok");
  });
  it("an oversized backup fails loudly and deletes nothing", async () => {
    const { store, files } = fakeStore({ orders: 50 });
    files.set(`${CAFE_A}/2026-W52.json.gz`, new Uint8Array());
    const result = await runBackups(store, { now: NOW, maxBytes: 10 });
    expect(result.failed).toHaveLength(2);
    expect([...files.keys()]).toEqual([`${CAFE_A}/2026-W52.json.gz`]);
  });
  it("defers cafés once the time budget is used", async () => {
    const { store } = fakeStore();
    let t = 0;
    expect(await runBackups(store, { now: NOW, budgetMs: 5, clock: () => (t += 4) })).toMatchObject({ created: 1, deferred: 1 });
  });
});

describe("backup access", () => {
  // Minimal caller client: only "owner-a" owns CAFE_A.
  const signed: string[] = [];
  const db = {
    from: () => {
      const filter: Record<string, string> = {};
      const q = {
        select: () => q,
        eq: (k: string, v: string) => ((filter[k] = v), q),
        maybeSingle: async () => ({ data: filter["id"] === CAFE_A && filter["owner_id"] === "owner-a" ? { id: CAFE_A } : null, error: null }),
      };
      return q;
    },
    storage: { from: () => ({ createSignedUrl: async (p: string) => (signed.push(p), { data: { signedUrl: "u" }, error: null }) }) },
  } as never;

  it("signs only the owner's own café files", async () => {
    await expect(signOwnerBackup(db, "owner-a", CAFE_A, "2026-W53.json.gz")).resolves.toBe("u");
    for (const user of ["waiter", "owner-b", ""])
      await expect(signOwnerBackup(db, user, CAFE_A, "2026-W53.json.gz")).rejects.toThrow("owner");
    await expect(listOwnerBackups(db, "waiter", CAFE_A)).rejects.toThrow("owner");
    await expect(signOwnerBackup(db, "owner-a", CAFE_A, `../${CAFE_B}/2026-W53.json.gz`)).rejects.toThrow("Unknown");
    expect(signed).toEqual([`${CAFE_A}/2026-W53.json.gz`]);
  });
  it("cron secret fails closed", () => {
    const secret = "x".repeat(32);
    expect(isCronRequest(`Bearer ${secret}`, secret)).toBe(true);
    expect(isCronRequest("Bearer nope", secret)).toBe(false);
    expect(isCronRequest(null, secret)).toBe(false);
    expect(isCronRequest("Bearer ", "")).toBe(false);
    expect(isCronRequest("Bearer undefined", undefined)).toBe(false);
  });
});
