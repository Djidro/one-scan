import {SEO_IMAGE,SITE_URL} from './seo';
import { z } from 'zod';
export const DEMO_ID = '11111111-1111-4111-8111-111111111111';
export const DEMO_METRICS = {customers:2847,qrScans:4562,orders:842,revenue:18426,returning:1087,rewardsClaimed:1244,rewardsRedeemed:412,referrals:84,avgRating:4.8,reviews:284,fiveStar:240};
// Optional demo photo served from public/images/. If the file is absent the image hides itself.
export const DEMO_PIZZA_URL = '/images/bella-pizza.jpg';
export const registrationSchema = z.object({ full_name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(255), phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,25}$/, 'Enter a valid phone number with country code'), birthday: z.string().refine(v => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid birthday'), privacy_consent: z.literal(true, { error: 'Privacy consent is required' }), marketing_consent: z.boolean() });
export const orderSchema = z.object({ rid: z.string().uuid(), cart: z.array(z.object({ id: z.string().uuid(), quantity: z.number().int().min(1).max(20) })).min(1).max(50), table_label: z.string().trim().min(1).max(40), request_key: z.string().uuid().optional() });
export function canRedeem(expiresAt: string, redeemedAt: string | null, now: number) { return redeemedAt === null && Date.parse(expiresAt) > now; }
export const CURRENCIES=['OMR','AED','SAR','QAR','KWD','BHD','USD','EUR','GBP'] as const;
export function totalCart(items: { price: number; quantity: number }[]) { return Math.round(items.reduce((sum,i)=>sum+i.price*i.quantity,0)*1000)/1000; }
export function money(value: number, currency = 'USD') { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value); }
export const demoCustomers = [
 {id:'1',full_name:'Olivia Martinez',email:'olivia@example.com',visits:12,spend:486,joined:'Today, 10:42 AM',status:'Loyal',initials:'OM'},
 {id:'2',full_name:'James Wilson',email:'james@example.com',visits:3,spend:124,joined:'Today, 10:18 AM',status:'New',initials:'JW'},
 {id:'3',full_name:'Sophie Chen',email:'sophie@example.com',visits:8,spend:312,joined:'Today, 9:56 AM',status:'Returning',initials:'SC'},
 {id:'4',full_name:'Alexander Brown',email:'alex@example.com',visits:5,spend:218,joined:'Yesterday',status:'Returning',initials:'AB'},
 {id:'5',full_name:'Emma Thompson',email:'emma@example.com',visits:16,spend:672,joined:'Yesterday',status:'VIP',initials:'ET'},
];
export const demoOrders = [
 {id:'demo-order-842',number:842,user_id:'1',customer_name:'Olivia Martinez',items:[{quantity:1,name:'Margherita Pizza'},{quantity:2,name:'San Pellegrino'}],table_number:'Table 04',total:38.5,discount:0,status:'Preparing',created_at:'2026-12-22T09:42:00Z',prep_minutes:15,accepted_at:'2026-12-22T09:43:00Z',ready_at:'2026-12-22T09:58:00Z',accepted_by:null},
 {id:'demo-order-841',number:841,user_id:'3',customer_name:'Sophie Chen',items:[{quantity:1,name:'Truffle Tagliatelle'}],table_number:'Table 07',total:24,discount:5,status:'Ready',created_at:'2026-12-22T09:18:00Z',prep_minutes:10,accepted_at:'2026-12-22T09:19:00Z',ready_at:'2026-12-22T09:29:00Z',accepted_by:null},
 {id:'demo-order-840',number:840,user_id:'5',customer_name:'Emma Thompson',items:[{quantity:2,name:'Burrata & Heirloom Tomato'}],table_number:'Collection',total:32,discount:0,status:'Completed',created_at:'2026-12-22T08:56:00Z',prep_minutes:null,accepted_at:null,ready_at:null,accepted_by:null},
];
export const demoReferrals = [
 {id:'demo-referral-1',user_id:'1',code:'OLIVIA10',friends:6,qualified:4},
 {id:'demo-referral-2',user_id:'5',code:'EMMA10',friends:4,qualified:3},
];
export const demoCampaignResults = [{id:'demo-campaign',name:'A warm welcome back',summary:'128 queued · 121 delivered in-app · 7 not sent'}];
export const demoAudit = [
 {id:'demo-audit-1',action:'Order #842 marked Preparing',created_at:'2026-12-22T09:45:00Z'},
 {id:'demo-audit-2',action:'Welcome reward redeemed',created_at:'2026-12-22T09:12:00Z'},
];
export const demoTrend = [ {day:'Nov 1',new:24,returning:15}, {day:'Nov 4',new:34,returning:20}, {day:'Nov 7',new:27,returning:18}, {day:'Nov 10',new:48,returning:28}, {day:'Nov 13',new:36,returning:22}, {day:'Nov 16',new:55,returning:34}, {day:'Nov 19',new:43,returning:26}, {day:'Nov 22',new:67,returning:39}, {day:'Nov 25',new:51,returning:30}, {day:'Nov 28',new:74,returning:46}, {day:'Nov 30',new:65,returning:42} ];
export function pageHead(title: string, description: string, opts:{path?:string;noindex?:boolean}={}) { const full=title.includes('StampFlow')?title:`${title} | StampFlow`; const url=`${SITE_URL}${opts.path??'/'}`; return { meta: [{title:full},{name:'description',content:description},{name:'robots',content:opts.noindex?'noindex,nofollow':'index,follow'},{property:'og:site_name',content:'StampFlow'},{property:'og:title',content:full},{property:'og:description',content:description},{property:'og:type',content:'website'},{property:'og:url',content:url},{property:'og:image',content:SEO_IMAGE},{name:'twitter:card',content:'summary_large_image'},{name:'twitter:title',content:full},{name:'twitter:description',content:description},{name:'twitter:image',content:SEO_IMAGE}], links:[{rel:'canonical',href:url}] }; }
