import { csv } from "./management";
type Row = Record<string, unknown>;
export function backupJson(input:{restaurant:unknown;products:unknown[];orders:unknown[];shifts:unknown[];refunds:unknown[];qr:unknown[]}, now=new Date()){
  return JSON.stringify({app:"StampFlow",version:1,exported_at:now.toISOString(),restaurant:input.restaurant,menu:input.products,orders:input.orders,shifts:input.shifts,refunds:input.refunds,qr_codes:input.qr},null,2);
}
const cell=(v:unknown)=>Array.isArray(v)?v.map(x=>typeof x==="object"&&x?`${(x as Row)["quantity"]??""} x ${(x as Row)["name"]??""}`:String(x)).join("; "):typeof v==="object"&&v?JSON.stringify(v):v;
export function rowsCsv(rows:Row[], columns:string[]){return csv([columns,...rows.map(r=>columns.map(c=>cell(r[c]) as string|number|boolean|null))]);}
export const MENU_COLUMNS=["name","category","description","price","available","image_url","created_at"];
export const ORDER_COLUMNS=["number","created_at","customer_name","table_number","items","total","discount","status","payment_method","cancel_reason"];
export const SHIFT_COLUMNS=["opened_at","closed_at","opening_cash","expected_total","closing_cash","order_count","notes","status"];
export function backupFilename(cafe:string, ext:string, now=new Date()){return `stampflow-backup-${cafe.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"cafe"}-${now.toISOString().slice(0,10)}.${ext}`;}
