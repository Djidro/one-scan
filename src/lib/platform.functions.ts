import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import type { Database } from '@/integrations/supabase/types';
import { DEMO_SLUG, demoPublicRestaurant, orderSchema, registrationSchema } from './loyalty';
import { cleanEnvValue, isSupabaseSecretKey } from '@/integrations/supabase/env';
import { claimAndNotifyTelegram } from './telegram';
function anonDb(){
 const url=cleanEnvValue(import.meta.env['VITE_SUPABASE_URL']||process.env['SUPABASE_URL']); const key=cleanEnvValue(import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY']||process.env['SUPABASE_PUBLISHABLE_KEY']); if(!url||!key||isSupabaseSecretKey(key)){console.error('[Supabase] Missing VITE_SUPABASE_URL/VITE_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_* runtime vars), or the publishable variable holds a secret key'); return null;}
 return {url,key};
}
export const getPublicRestaurant = createServerFn({method:'GET'}).validator((v: {slug:string})=>z.object({slug:z.string().min(1).max(100)}).parse(v)).handler(async({data})=>{
 const env=anonDb(); if(!env) return data.slug===DEMO_SLUG?demoPublicRestaurant():{restaurant:null,products:[]}; const {url,key}=env;
 const db=createClient<Database>(url,key,{auth:{persistSession:false},global:{fetch:(input,init)=>{const h=new Headers(init?.headers);if(key.startsWith('sb_')&&h.get('Authorization')===`Bearer ${key}`)h.delete('Authorization');h.set('apikey',key);return fetch(input,{...init,headers:h});}}});
 const {data:restaurant,error}=await db.rpc('get_public_restaurant',{restaurant_slug:data.slug}).single(); if(error||!restaurant) return data.slug===DEMO_SLUG?demoPublicRestaurant():{restaurant:null,products:[]};
 const {data:products,error:menuError}=await db.from('menu_products').select('*').eq('restaurant_id',restaurant.id).eq('available',true).order('created_at');if(menuError)throw new Error(menuError.message); return {restaurant,products:products??[]};
});
export const getWorkspace = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:{restaurant_id?:string})=>z.object({restaurant_id:z.string().uuid().optional()}).parse(v)).handler(async({context,data})=>{
 const db=context.supabase;
 // Claim any waiter invite sent to this email, then load owned + staff restaurants.
 await db.rpc('claim_staff_invites');
 const [owned,staffRows]=await Promise.all([
   db.from('restaurants').select('*').eq('owner_id',context.userId).order('created_at'),
   db.from('restaurant_staff').select('id,restaurant_id,email,display_name,user_id,role,active,invited_by,created_at,updated_at').eq('user_id',context.userId),
 ]);
 if(owned.error)throw new Error(owned.error.message);
 if(staffRows.error)throw new Error(staffRows.error.message);
 const staffRestaurantIds=(staffRows.data??[]).map(r=>r.restaurant_id).filter(id=>!(owned.data??[]).some(r=>r.id===id));
 let staffRestaurants:typeof owned.data=[];
 if(staffRestaurantIds.length){
   const res=await db.from('restaurants').select('*').in('id',staffRestaurantIds).order('created_at');
   if(res.error)throw new Error(res.error.message);
   staffRestaurants=res.data??[];
 }
 const restaurants=[...(owned.data??[]),...staffRestaurants];
 // Cafe isolation: only owned + staff cafes are listed; a requested id
 // outside that set is ignored (never loads another cafe's data).
 const restaurant=restaurants.find(r=>r.id===data.restaurant_id)??restaurants[0];
 if(!restaurant)return null;
 const role: 'owner'|'waiter' = restaurant.owner_id===context.userId ? 'owner' : 'waiter';
 const rid=restaurant.id;
 const empty={data:[],error:null};
 // Waiters only receive orders, menu, shifts and their own staff row.
 // Owner-only records are never sent to a waiter client.
 const [customers,orders,rewards,qr,campaigns,workflows,feedback,logs,products,staff,shifts,refunds,inviteLinks]=await Promise.all([
   role==='owner'?db.from('customers').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(500):empty,
   db.from('orders').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(1000),
   role==='owner'?db.from('rewards').select('*').eq('restaurant_id',rid).limit(500):empty,
   role==='owner'?db.from('qr_codes').select('*').eq('restaurant_id',rid):empty,
   role==='owner'?db.from('campaigns').select('*').eq('restaurant_id',rid):empty,
   role==='owner'?db.from('workflows').select('*').eq('restaurant_id',rid):empty,
   role==='owner'?db.from('feedback').select('*').eq('restaurant_id',rid):empty,
   role==='owner'?db.from('message_logs').select('*').eq('restaurant_id',rid).limit(100):empty,
   db.from('menu_products').select('*').eq('restaurant_id',rid),
   role==='owner'?db.from('restaurant_staff').select('id,restaurant_id,email,display_name,user_id,role,active,invited_by,created_at,updated_at').eq('restaurant_id',rid).order('created_at'):db.from('restaurant_staff').select('id,restaurant_id,email,display_name,user_id,role,active,invited_by,created_at,updated_at').eq('restaurant_id',rid).eq('user_id',context.userId),
   role==='owner'?db.from('shifts').select('*').eq('restaurant_id',rid).order('opened_at',{ascending:false}).limit(200):db.from('shifts').select('*').eq('restaurant_id',rid).eq('user_id',context.userId).order('opened_at',{ascending:false}).limit(200),
   // Refunds: members read for receipts/reports (waiter UI shows own reports).
   db.from('refunds').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(1000),
   // Invite links: owner only, never sent to a waiter client.
   role==='owner'?db.from('staff_invite_links').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(100):empty,
 ]);
 for(const r of [customers,orders,rewards,qr,campaigns,workflows,feedback,logs,products,staff,shifts,refunds,inviteLinks])if(r.error)throw new Error(r.error.message);
 const waiterDevicesRes=(role==='owner'?await db.rpc('owner_waiter_devices' as never,{rid} as never):{data:[],error:null}) as {data:{id:string;staff_id:string;kind:string;device_label:string;created_at:string;expires_at:string;revoked_at:string|null;used_at:string|null;last_seen_at:string|null}[]|null;error:{message:string}|null};if(waiterDevicesRes.error)throw new Error(waiterDevicesRes.error.message);
 const [referrals,conversions,jobs,scans,audit]=role==='owner'?await Promise.all([db.from('referrals').select('*').eq('restaurant_id',rid),db.from('referral_conversions').select('*').eq('restaurant_id',rid),db.from('automation_jobs').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(100),db.from('qr_scans').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(1000),db.from('audit_logs').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(100)]):[empty,empty,empty,empty,empty];
 for(const r of [referrals,conversions,jobs,scans,audit])if(r.error)throw new Error(r.error.message);
 return {restaurants,restaurant,role,customers:customers.data??[],orders:orders.data??[],rewards:rewards.data??[],qr:qr.data??[],campaigns:campaigns.data??[],workflows:workflows.data??[],feedback:feedback.data??[],logs:logs.data??[],products:products.data??[],staff:staff.data??[],shifts:shifts.data??[],refunds:refunds.data??[],inviteLinks:inviteLinks.data??[],waiterDevices:waiterDevicesRes.data??[],referrals:referrals.data??[],conversions:conversions.data??[],jobs:jobs.data??[],scans:scans.data??[],audit:audit.data??[]};
});
export const registerCustomer = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>registrationSchema.extend({restaurant_id:z.string().uuid(),referral_code:z.string().max(20).default('')}).parse(v)).handler(async({context,data})=>{
 const {error}=await context.supabase.rpc('register_loyalty',{rid:data.restaurant_id,customer_name:data.full_name,customer_email:data.email,customer_phone:data.phone,...(data.birthday?{customer_birthday:data.birthday}:{}),marketing:data.marketing_consent,referral_code:data.referral_code});if(error)throw new Error(error.code==='23505'?'You are already registered with this restaurant.':error.message);
 const {data:reward,error:rewardError}=await context.supabase.from('rewards').select('*').eq('restaurant_id',data.restaurant_id).eq('user_id',context.userId).eq('kind','welcome').single();if(rewardError)throw new Error(rewardError.message);return reward;
});
export const submitOrder = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>orderSchema.parse(v)).handler(async({context,data})=>{const {data:openFlag}=await context.supabase.rpc('restaurant_shift_open' as never,{rid:data.rid} as never);if(openFlag===false)throw new Error('Cafe is closed. Orders open when staff open the shift.');const {data:number,error}=await context.supabase.rpc('place_order',data);if(error)throw new Error(error.message);const {data:row}=await context.supabase.from('orders').select('id').eq('restaurant_id',data.rid).eq('user_id',context.userId).eq('number',number).maybeSingle();return {number,id:row?.id??null};});
// Public, customer-safe tracking by exact order uuid (see get_order_status RPC).
export const getOrderStatus = createServerFn({method:'POST'}).validator((v:unknown)=>z.object({order_id:z.string().uuid()}).parse(v)).handler(async({data})=>{
 const env=anonDb(); if(!env) return null; const {url,key}=env;
 const db=createClient<Database>(url,key,{auth:{persistSession:false},global:{fetch:(input,init)=>{const h=new Headers(init?.headers);if(key.startsWith('sb_')&&h.get('Authorization')===`Bearer ${key}`)h.delete('Authorization');h.set('apikey',key);return fetch(input,{...init,headers:h});}}});
 const {data:rows,error}=await db.rpc('get_order_status',{order_id:data.order_id});
 if(error)throw new Error(error.message);
 return rows?.[0]??null;
});
export const createRestaurant = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({name:z.string().trim().min(2).max(100),currency:z.enum(['OMR','AED','SAR','QAR','KWD','BHD','USD','EUR','GBP'])}).parse(v)).handler(async({context,data})=>{
 const slug=data.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+crypto.randomUUID().slice(0,6);const {data:r,error}=await context.supabase.from('restaurants').insert({...data,slug,owner_id:context.userId}).select().single();if(error)throw new Error(error.message);await claimAndNotifyTelegram(context.supabase as never, `cafe:${r.id}`, `🏪 StampFlow new cafe\nCafe: ${r.name}\nOwner: ${(context.claims as {email?:string}).email??'unknown'}\nCurrency: ${r.currency}\nTime: ${new Date().toISOString()}`);return r;
});

export const submitGuestOrder = createServerFn({method:'POST'}).validator((v:unknown)=>z.object({slug:z.string().min(1).max(100),qr_id:z.string().uuid().optional(),table_label:z.string().trim().min(1).max(40),customer_name:z.string().trim().min(2).max(100),cart:z.array(z.object({id:z.string().uuid(),quantity:z.number().int().min(1).max(20)})).min(1).max(50),request_key:z.string().uuid().optional()}).parse(v)).handler(async({data})=>{
 const env=anonDb(); if(!env) throw new Error('Ordering is not available right now'); const {url,key}=env;
 const db=createClient<Database>(url,key,{auth:{persistSession:false},global:{fetch:(input,init)=>{const h=new Headers(init?.headers);if(key.startsWith('sb_')&&h.get('Authorization')===`Bearer ${key}`)h.delete('Authorization');h.set('apikey',key);return fetch(input,{...init,headers:h});}}});
 const {data:pub}=await db.rpc('get_public_restaurant' as never,{restaurant_slug:data.slug} as never);const pubRow=(pub as {id?:string;shift_open?:boolean}[]|null)?.[0];if(pubRow&&pubRow.shift_open===false)throw new Error('Cafe is closed. Orders open when staff open the shift.');if(pubRow?.id&&pubRow.shift_open===undefined){const {data:openFlag}=await db.rpc('restaurant_shift_open' as never,{rid:pubRow.id} as never);if(openFlag===false)throw new Error('Cafe is closed. Orders open when staff open the shift.');} const {data:rows,error}=await db.rpc('place_guest_order',{restaurant_slug:data.slug,...(data.qr_id?{qr_id:data.qr_id}:{}),table_label:data.table_label,customer_label:data.customer_name,cart:data.cart,...(data.request_key?{request_key:data.request_key}:{})});
 if(error)throw new Error(error.message);
 const row=rows?.[0]; if(!row)throw new Error('Order could not be placed');
 return {number:row.number,id:row.id};
});

import type { Tables } from '@/integrations/supabase/types';
export type Workspace = {
  restaurants: Tables<'restaurants'>[]; restaurant: Tables<'restaurants'>;
  role: 'owner' | 'waiter';
  customers: Tables<'customers'>[]; orders: Tables<'orders'>[]; rewards: Tables<'rewards'>[];
  qr: Tables<'qr_codes'>[]; campaigns: Tables<'campaigns'>[]; workflows: Tables<'workflows'>[];
  feedback: Tables<'feedback'>[]; logs: Tables<'message_logs'>[]; products: Tables<'menu_products'>[];
  staff: Tables<'restaurant_staff'>[]; shifts: Tables<'shifts'>[]; refunds: Tables<'refunds'>[];
  inviteLinks: Tables<'staff_invite_links'>[]; waiterDevices: {id:string;staff_id:string;kind:string;device_label:string;created_at:string;expires_at:string;revoked_at:string|null;used_at:string|null;last_seen_at:string|null}[];
  referrals: Tables<'referrals'>[]; conversions: Tables<'referral_conversions'>[];
  jobs: Tables<'automation_jobs'>[]; scans: Tables<'qr_scans'>[]; audit: Tables<'audit_logs'>[];
} | null;
