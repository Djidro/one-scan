// Run from the repo root: npm i --no-save @electric-sql/pglite@0.2.17 && node tests/guest_shift.test.mjs
// Uses an in-memory Postgres with stub tables. Never touches Supabase.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const sql = (f) => readFileSync(`supabase/migrations/${f}`, "utf8");
const db = new PGlite();
const one = async (q) => (await db.query(q)).rows[0];
const R = "00000000-0000-0000-0000-000000000001";
const P = "00000000-0000-0000-0000-000000000002";
const id = (n) => `00000000-0000-0000-0000-0000000000a${n}`;

await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE restaurants(id uuid PRIMARY KEY, slug text);
  CREATE TABLE menu_products(id uuid PRIMARY KEY, restaurant_id uuid, name text, price numeric, available boolean);
  CREATE TABLE qr_codes(id uuid, restaurant_id uuid, table_label text, active boolean);
  CREATE TABLE shifts(id uuid PRIMARY KEY, restaurant_id uuid, status text, opened_at timestamptz);
  CREATE TABLE orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number bigserial,
    restaurant_id uuid, user_id uuid, items jsonb, total numeric, subtotal numeric,
    table_number text, customer_name text, request_key uuid, status text DEFAULT 'Pending',
    created_at timestamptz DEFAULT now());
  INSERT INTO restaurants VALUES ('${R}','cafe');
  INSERT INTO menu_products VALUES ('${P}','${R}','Tea',1,true);
`);
await db.exec(sql("20261230180000_ready_shift_guard_reassert.sql"));
// The real guest RPC, taken from the hardening migration.
await db.exec(sql("20261223060000_security_hardening.sql")
  .match(/CREATE OR REPLACE FUNCTION public\.place_guest_order[\s\S]*?END \$\$;/)[0]);
const fix = sql("20261231000000_orders_assign_open_shift.sql");
await db.exec(fix);
await db.exec(fix); // idempotent

const guest = async () => {
  const { id: oid } = await one(`SELECT * FROM place_guest_order('cafe', NULL, 'T1', 'Sam',
    '[{"id":"${P}","quantity":1}]'::jsonb, NULL)`);
  return (await one(`SELECT shift_id FROM orders WHERE id='${oid}'`)).shift_id;
};
const closed = /Cafe is closed/;

await assert.rejects(guest(), closed);
await db.exec(`INSERT INTO shifts VALUES ('${id(1)}','${R}','open', now()-interval '2 hours')`);
assert.equal(await guest(), id(1));
await db.exec(`INSERT INTO shifts VALUES ('${id(2)}','${R}','open', now()-interval '1 hour')`);
assert.equal(await guest(), id(2)); // latest open shift wins
const kept = await one(`INSERT INTO orders(restaurant_id, shift_id)
  VALUES ('${R}','${id(1)}') RETURNING shift_id`);
assert.equal(kept.shift_id, id(1)); // non-null is preserved
await db.exec(`UPDATE shifts SET status='closed'`);
await assert.rejects(guest(), closed);
const offline = await one(`INSERT INTO orders(restaurant_id, shift_id)
  VALUES ('${R}','${id(1)}') RETURNING shift_id`);
assert.equal(offline.shift_id, id(1)); // offline sync still accepted
console.log("PASS");
