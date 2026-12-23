import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { productSchema, restaurantSchema, orderStatuses } from './management';
import { INVITE_LINK_MAX_USES, INVITE_LINK_MINUTES } from './receipts';
const idSchema=z.object({id:z.string().uuid()});
export const saveProduct=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>productSchema.parse(v)).handler(async({context,data})=>{const {id,...row}=data;const db=context.supabase;const {data:rest}=await db.from('restaurants').select('owner_id').eq('id',row.restaurant_id).maybeSingle();const isOwner=rest?.owner_id===context.userId;if(id){const {data:existingRow,error:exRowErr}=await db.from('menu_products').select('restaurant_id').eq('id',id).maybeSingle();if(exRowErr)throw new Error(exRowErr.message);if(!existingRow||existingRow.restaurant_id!==row.restaurant_id)throw new Error('Menu item belongs to another cafe.');}if(!isOwner){if(!id)throw new Error('Waiters can only change availability. Ask the owner to edit the menu.');const {data:existing,error:exErr}=await db.from('menu_products').select('*').eq('id',id).single();if(exErr)throw new Error(exErr.message);const locked=['restaurant_id','name','category','description','price','image_url','ingredients','allergens','dietary'] as const;for(const k of locked){if(JSON.stringify(existing[k]||null)!==JSON.stringify(row[k]||null))throw new Error('Waiters can only change availability. Ask the owner to edit the menu.');}}const query=id?db.from('menu_products').update(row).eq('id',id):db.from('menu_products').insert(row);const {data:saved,error}=await query.select().single();if(error)throw new Error(error.message);return saved;});
export const deleteProduct=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.parse(v)).handler(async({context,data})=>{const db=context.supabase;const {data:product,error:exErr}=await db.from('menu_products').select('restaurant_id').eq('id',data.id).single();if(exErr)throw new Error(exErr.message);const {data:rest}=await db.from('restaurants').select('owner_id').eq('id',product.restaurant_id).maybeSingle();if(rest?.owner_id!==context.userId)throw new Error('Only the owner can delete menu items.');const {error}=await db.from('menu_products').delete().eq('id',data.id);if(error)throw new Error(error.message);return true;});
export const toggleProductAvailability=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.extend({available:z.boolean()}).parse(v)).handler(async({context,data})=>{const {data:saved,error}=await context.supabase.from('menu_products').update({available:data.available}).eq('id',data.id).select().single();if(error)throw new Error(error.message);return saved;});
export const acceptOrder=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.extend({minutes:z.number().int().min(1).max(120)}).parse(v)).handler(async({context,data})=>{const {data:readyAt,error}=await context.supabase.rpc('accept_order',{order_id:data.id,minutes:data.minutes});if(error)throw new Error(error.message);return readyAt;});
export const saveRestaurant=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>restaurantSchema.parse(v)).handler(async({context,data})=>{const {id,...row}=data;const {error}=await context.supabase.from('restaurants').update({...row,review_url:row.review_url||null}).eq('id',id).eq('owner_id',context.userId).select().single();if(error)throw new Error(error.message);return true;});
export const updateOrder=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.extend({status:z.enum(orderStatuses)}).parse(v)).handler(async({context,data})=>{const {error}=await context.supabase.from('orders').update({status:data.status}).eq('id',data.id).select().single();if(error)throw new Error(error.message);return true;});
export const saveQR=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({id:z.string().uuid().optional(),restaurant_id:z.string().uuid(),name:z.string().trim().min(1).max(100),kind:z.enum(['Restaurant','Table','Campaign']),table_label:z.string().trim().min(1).max(40),active:z.boolean()}).parse(v)).handler(async({context,data})=>{const {id,...row}=data;const query=id?context.supabase.from('qr_codes').update(row).eq('id',id):context.supabase.from('qr_codes').insert(row);const {error}=await query.select().single();if(error)throw new Error(error.message);return true;});
export const saveCampaign=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({id:z.string().uuid().optional(),restaurant_id:z.string().uuid(),name:z.string().trim().min(1).max(100),segment:z.enum(['All customers','New customers','Returning customers']),message:z.string().trim().min(1).max(1000),channel:z.enum(['Internal','Email','WhatsApp']),scheduled_at:z.string().nullable()}).parse(v)).handler(async({context,data})=>{const {id,...row}=data;const query=id?context.supabase.from('campaigns').update(row).eq('id',id):context.supabase.from('campaigns').insert(row);const {error}=await query.select().single();if(error)throw new Error(error.message);return true;});
export const saveWorkflow=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({id:z.string().uuid().optional(),restaurant_id:z.string().uuid(),name:z.string().trim().min(1).max(100),trigger_name:z.enum(['Registration','Birthday','Birthday reminder','Reward expiry','Redemption','Order completed']),delay_days:z.coerce.number().int().min(0).max(365),message:z.string().trim().min(1).max(1000),channel:z.enum(['Internal','Email','WhatsApp']),active:z.boolean()}).parse(v)).handler(async({context,data})=>{const {id,...row}=data;const query=id?context.supabase.from('workflows').update(row).eq('id',id):context.supabase.from('workflows').insert(row);const {error}=await query.select().single();if(error)throw new Error(error.message);return true;});
export const runCampaign=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.parse(v)).handler(async({context,data})=>{const {data:n,error}=await context.supabase.rpc('schedule_campaign',{cid:data.id});if(error)throw new Error(error.message);return n;});
export const runAutomation=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.parse(v)).handler(async({context,data})=>{const {data:n,error}=await context.supabase.rpc('process_loyalty_jobs',{target_rid:data.id});if(error)throw new Error(error.message);return n;});
export const retryJob=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.parse(v)).handler(async({context,data})=>{const {data:ok,error}=await context.supabase.rpc('retry_loyalty_job',{jid:data.id});if(error)throw new Error(error.message);return ok;});
export const redeemReward=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({code:z.string().trim().min(1).max(30),order_id:z.string().uuid().optional()}).parse(v)).handler(async({context,data})=>{if(data.order_id){const {data:total,error}=await context.supabase.rpc('apply_order_reward',{oid:data.order_id,reward_code:data.code});if(error)throw new Error(error.message);return {ok:true,total};}const {data:ok,error}=await context.supabase.rpc('redeem_reward',{reward_code:data.code});if(error)throw new Error(error.message);if(!ok)throw new Error('Reward not found, expired or already redeemed.');return {ok:true,total:null};});
export const issueReward=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({rid:z.string().uuid(),uid:z.string().uuid(),reward_title:z.string().trim().min(1).max(100),reward_description:z.string().max(1000),days:z.coerce.number().int().min(1).max(365),offer:z.enum(['free_product','fixed','percentage']),value:z.coerce.number().min(0).max(10000),pid:z.string().uuid()}).parse(v)).handler(async({context,data})=>{if(data.offer==='percentage'&&data.value>100)throw new Error('Percentage cannot exceed 100');const {error}=await context.supabase.rpc('issue_reward',data);if(error)throw new Error(error.message);return true;});
export const getCustomerAccount=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.parse(v)).handler(async({context,data})=>{const db=context.supabase;const rid=data.id;const uid=context.userId;const [customer,orders,rewards,feedback,referral,messages,conversions,history]=await Promise.all([db.from('customers').select('*').eq('restaurant_id',rid).eq('user_id',uid).maybeSingle(),db.from('orders').select('*').eq('restaurant_id',rid).eq('user_id',uid).order('created_at',{ascending:false}),db.from('rewards').select('*').eq('restaurant_id',rid).eq('user_id',uid).order('created_at',{ascending:false}),db.from('feedback').select('*').eq('restaurant_id',rid).eq('user_id',uid),db.from('referrals').select('*').eq('restaurant_id',rid).eq('user_id',uid).maybeSingle(),db.from('message_logs').select('*').eq('restaurant_id',rid).eq('user_id',uid).order('created_at',{ascending:false}),db.from('referral_conversions').select('*').eq('restaurant_id',rid),db.from('assistant_messages').select('*').eq('restaurant_id',rid).eq('user_id',uid).order('created_at')]);for(const r of [customer,orders,rewards,feedback,referral,messages,conversions,history])if(r.error)throw new Error(r.error.message);return {customer:customer.data,orders:orders.data??[],rewards:rewards.data??[],feedback:feedback.data??[],referral:referral.data,messages:messages.data??[],conversions:conversions.data??[],history:history.data??[]};});
export const submitFeedback=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({restaurant_id:z.string().uuid(),order_id:z.string().uuid(),rating:z.number().int().min(1).max(5),comment:z.string().trim().max(1000)}).parse(v)).handler(async({context,data})=>{const {error}=await context.supabase.from('feedback').insert({...data,user_id:context.userId});if(error)throw new Error(error.code==='23505'?'Feedback for this order was already received.':error.message);return true;});
export const updateConsent=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.extend({marketing_consent:z.boolean()}).parse(v)).handler(async({context,data})=>{const {error}=await context.supabase.from('customers').update({marketing_consent:data.marketing_consent}).eq('id',data.id).eq('user_id',context.userId);if(error)throw new Error(error.message);return true;});
export const deleteCustomerData=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.parse(v)).handler(async({context,data})=>{const {error}=await context.supabase.rpc('delete_customer_data',{rid:data.id});if(error)throw new Error(error.message);return true;});export const inviteWaiter=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({restaurant_id:z.string().uuid(),email:z.string().trim().toLowerCase().email().max(255)}).parse(v)).handler(async({context,data})=>{const {data:saved,error}=await context.supabase.from('restaurant_staff').insert({restaurant_id:data.restaurant_id,email:data.email,role:'waiter',invited_by:context.userId}).select().single();if(error)throw new Error(error.code==='23505'?'This waiter is already added.':error.message);return saved;});
export const removeWaiter=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>idSchema.parse(v)).handler(async({context,data})=>{const {error}=await context.supabase.from('restaurant_staff').delete().eq('id',data.id);if(error)throw new Error(error.message);return true;});
export const openShift=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({restaurant_id:z.string().uuid(),opening_cash:z.coerce.number().min(0).max(1000000)}).parse(v)).handler(async({context,data})=>{const {data:sid,error}=await context.supabase.rpc('open_shift',{rid:data.restaurant_id,opening:data.opening_cash});if(error)throw new Error(error.message);return sid;});
export const closeShift=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({shift_id:z.string().uuid(),closing_cash:z.coerce.number().min(0).max(1000000),notes:z.string().max(1000).default('')}).parse(v)).handler(async({context,data})=>{const {error}=await context.supabase.rpc('close_shift',{sid:data.shift_id,closing:data.closing_cash,shift_notes:data.notes});if(error)throw new Error(error.message);return true;});
export const placePosSale=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).validator((v:unknown)=>z.object({restaurant_id:z.string().uuid(),shift_id:z.string().uuid(),cart:z.array(z.object({id:z.string().uuid(),quantity:z.number().int().min(1).max(20)})).min(1).max(50),table_label:z.string().trim().max(40).default(''),customer_name:z.string().trim().max(100).default(''),payment_method:z.enum(['cash','card'])}).parse(v)).handler(async({context,data})=>{const {data:number,error}=await context.supabase.rpc('place_pos_order',{rid:data.restaurant_id,cart:data.cart,table_label:data.table_label,customer_label:data.customer_name,payment:data.payment_method,sid:data.shift_id});if(error)throw new Error(error.message);return number;});

// --- Batch 2: refunds + waiter invite links ---

/** SHA-256 hex. Only this hash is stored; the plain token never is. */
async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const inviteTokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{32,128}$/, "This invite link is not valid");

/** Direct refund by owner or waiter (no owner approval). RPC enforces
 * member-only, completed order, remaining cap, reason and shift cash. */
export const refundOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) =>
    z
      .object({
        order_id: z.string().uuid(),
        amount: z.coerce.number().positive().max(1000000),
        reason: z.string().trim().min(3).max(500),
        payment_method: z.enum(["cash", "card"]),
      })
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const { data: refundId, error } = await context.supabase.rpc("refund_order", {
      oid: data.order_id,
      refund_amount: data.amount,
      refund_reason: data.reason,
      refund_payment: data.payment_method,
    });
    if (error) throw new Error(error.message);
    return refundId;
  });

/** Owner creates a waiter invite link. Returns the plain token ONCE;
 * only its SHA-256 hash reaches the database. */
export const createInviteLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) =>
    z.object({ restaurant_id: z.string().uuid() }).parse(v),
  )
  .handler(async ({ context, data }) => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
    const { data: linkId, error } = await context.supabase.rpc("create_staff_invite_link", {
      rid: data.restaurant_id,
      invite_token_hash: await sha256Hex(token),
      // Fixed by Djidro: 20 minutes, one waiter, then the link is dead.
      valid_minutes: INVITE_LINK_MINUTES,
      invite_max_uses: INVITE_LINK_MAX_USES,
    });
    if (error) throw new Error(error.message);
    return { id: linkId, token, expires_in_minutes: INVITE_LINK_MINUTES };
  });

export const revokeInviteLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) => idSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.rpc("revoke_staff_invite_link", {
      link_id: data.id,
    });
    if (error) throw new Error(error.message);
    return true;
  });

/** Signed-in waiter redeems an invite link; joins that one cafe only. */
export const redeemInviteLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((v: unknown) => z.object({ token: inviteTokenSchema }).parse(v))
  .handler(async ({ context, data }) => {
    const { data: rows, error } = await context.supabase.rpc("redeem_staff_invite_link", {
      invite_token_hash: await sha256Hex(data.token),
    });
    if (error) throw new Error(error.message);
    const row = rows?.[0];
    if (!row) throw new Error("This invite link is not valid");
    return row;
  });
