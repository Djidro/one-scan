import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import type { Database } from '@/integrations/supabase/types';
import { orderSchema, registrationSchema } from './loyalty';
export const getPublicRestaurant = createServerFn({method:'GET'}).validator((v: {slug:string})=>z.object({slug:z.string().min(1).max(100)}).parse(v)).handler(async({data})=>{
 const url=import.meta.env.VITE_SUPABASE_URL; const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY; if(!url||!key) throw new Error('Restaurant service unavailable');
 const db=createClient<Database>(url,key,{auth:{persistSession:false},global:{fetch:(input,init)=>{const h=new Headers(init?.headers);if(key.startsWith('sb_')&&h.get('Authorization')===`Bearer ${key}`)h.delete('Authorization');h.set('apikey',key);return fetch(input,{...init,headers:h});}}});
 const {data:restaurant,error}=await db.rpc('get_public_restaurant',{restaurant_slug:data.slug}).single(); if(error||!restaurant) throw new Error('Restaurant not found');
 const {data:products,error:menuError}=await db.from('menu_products').select('*').eq('restaurant_id',restaurant.id).order('created_at');if(menuError)throw new Error(menuError.message); return {restaurant,products:products??[]};
});
export const getWorkspace = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:{restaurant_id?:string})=>z.object({restaurant_id:z.string().uuid().optional()}).parse(v)).handler(async({context,data})=>{
 const db=context.supabase; const {data:restaurants,error}=await db.from('restaurants').select('*').eq('owner_id',context.userId).order('created_at');if(error)throw new Error(error.message);const restaurant=restaurants?.find(r=>r.id===data.restaurant_id)??restaurants?.[0];if(!restaurant)return null;
 const rid=restaurant.id; const [customers,orders,rewards,qr,campaigns,workflows,feedback,logs,products]=await Promise.all([db.from('customers').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(500),db.from('orders').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(500),db.from('rewards').select('*').eq('restaurant_id',rid).limit(500),db.from('qr_codes').select('*').eq('restaurant_id',rid),db.from('campaigns').select('*').eq('restaurant_id',rid),db.from('workflows').select('*').eq('restaurant_id',rid),db.from('feedback').select('*').eq('restaurant_id',rid),db.from('message_logs').select('*').eq('restaurant_id',rid).limit(100),db.from('menu_products').select('*').eq('restaurant_id',rid)]);
 for(const r of [customers,orders,rewards,qr,campaigns,workflows,feedback,logs,products])if(r.error)throw new Error(r.error.message);
 const [referrals,conversions,jobs,scans,audit]=await Promise.all([db.from('referrals').select('*').eq('restaurant_id',rid),db.from('referral_conversions').select('*').eq('restaurant_id',rid),db.from('automation_jobs').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(100),db.from('qr_scans').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(1000),db.from('audit_logs').select('*').eq('restaurant_id',rid).order('created_at',{ascending:false}).limit(100)]);
 for(const r of [referrals,conversions,jobs,scans,audit])if(r.error)throw new Error(r.error.message);
 return {restaurants:restaurants??[],restaurant,customers:customers.data??[],orders:orders.data??[],rewards:rewards.data??[],qr:qr.data??[],campaigns:campaigns.data??[],workflows:workflows.data??[],feedback:feedback.data??[],logs:logs.data??[],products:products.data??[],referrals:referrals.data??[],conversions:conversions.data??[],jobs:jobs.data??[],scans:scans.data??[],audit:audit.data??[]};
});
export const registerCustomer = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>registrationSchema.extend({restaurant_id:z.string().uuid(),referral_code:z.string().max(20).default('')}).parse(v)).handler(async({context,data})=>{
 const {error}=await context.supabase.rpc('register_loyalty',{rid:data.restaurant_id,customer_name:data.full_name,customer_email:data.email,customer_phone:data.phone,...(data.birthday?{customer_birthday:data.birthday}:{}),marketing:data.marketing_consent,referral_code:data.referral_code});if(error)throw new Error(error.code==='23505'?'You are already registered with this restaurant.':error.message);
 const {data:reward,error:rewardError}=await context.supabase.from('rewards').select('*').eq('restaurant_id',data.restaurant_id).eq('user_id',context.userId).eq('kind','welcome').single();if(rewardError)throw new Error(rewardError.message);return reward;
});
export const submitOrder = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>orderSchema.parse(v)).handler(async({context,data})=>{const {data:number,error}=await context.supabase.rpc('place_order',data);if(error)throw new Error(error.message);return number;});
export const createRestaurant = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({name:z.string().trim().min(2).max(100),currency:z.enum(['USD','EUR','GBP','AED'])}).parse(v)).handler(async({context,data})=>{
 const slug=data.name.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+crypto.randomUUID().slice(0,6);const {data:r,error}=await context.supabase.from('restaurants').insert({...data,slug,owner_id:context.userId}).select().single();if(error)throw new Error(error.message);return r;
});
