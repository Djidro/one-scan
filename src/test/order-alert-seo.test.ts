import {describe,it,expect} from 'vitest';
import {pendingOrderIds,shouldRing,pendingKey} from '@/lib/order-alert';
import {SEO_TITLE,SEO_DESCRIPTION,SEO_JSON_LD} from '@/lib/seo';
describe('order ringing',()=>{it('rings only Pending',()=>{expect(shouldRing([{id:'1',status:'Pending'}])).toBe(true);for(const s of ['Confirmed','Preparing','Ready','Completed','Cancelled'])expect(shouldRing([{id:'1',status:s}])).toBe(false);});it('clears handled ids',()=>{expect(pendingKey([{id:'1',status:'Cancelled'},{id:'2',status:'Completed'}])).toBe('');expect([...pendingOrderIds([{id:'1',status:'Pending'},{id:'2',status:'Cancelled'}])]).toEqual(['1']);});});
describe('seo',()=>{it('current, no loyalty',()=>{const all=`${SEO_TITLE} ${SEO_DESCRIPTION} ${JSON.stringify(SEO_JSON_LD)}`;expect(all).toMatch(/QR/);expect(all).toMatch(/POS/);expect(all).toMatch(/waiter/i);expect(all).toMatch(/AI/);expect(all.toLowerCase()).not.toContain('loyalty');});});
