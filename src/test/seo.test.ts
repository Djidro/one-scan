import {describe,it,expect} from 'vitest';import {readFileSync} from 'node:fs';
import {SEO_TITLE,SEO_DESCRIPTION,SEO_JSON_LD,SITE_URL} from '@/lib/seo';import {pageHead} from '@/lib/loyalty';
const read=(p:string)=>readFileSync(p,'utf8');
describe('seo google fix',()=>{
 it('title/meta QR menu cafe system, no loyalty, apex canonical',()=>{expect(SEO_TITLE).toBe('StampFlow — QR Menu & Café System');expect(`${SEO_TITLE} ${SEO_DESCRIPTION} ${JSON.stringify(SEO_JSON_LD)}`.toLowerCase()).not.toContain('loyalty');expect(SITE_URL).toBe('https://stampflow.net');const h=pageHead(SEO_TITLE,SEO_DESCRIPTION);expect(h.links).toContainEqual({rel:'canonical',href:'https://stampflow.net/'});expect(h.meta).toContainEqual({name:'robots',content:'index,follow'});});
 it('private noindex own canonical',()=>{const h=pageHead('Dashboard','x',{path:'/manage/dashboard',noindex:true});expect(h.meta).toContainEqual({name:'robots',content:'noindex,nofollow'});expect(h.links[0]!.href).toBe('https://stampflow.net/manage/dashboard');
  for(const f of ['src/routes/auth.tsx','src/routes/auth_.confirm.tsx','src/routes/join.tsx','src/routes/reset-password.tsx','src/routes/manage.$section.tsx'])expect(read(f)).toContain('noindex:true');});
 it('sitemap only public home, robots allows noindex crawl',()=>{const sm=read('public/sitemap.xml');expect(sm).toContain('https://stampflow.net/');expect(sm).not.toMatch(/manage|auth|dashboard/);expect(read('public/robots.txt')).toContain('Sitemap: https://stampflow.net/sitemap.xml');});
 it('structured data no price',()=>{expect(JSON.stringify(SEO_JSON_LD)).toContain('SoftwareApplication');expect(JSON.stringify(SEO_JSON_LD)).not.toMatch(/price|Offer/);});
});
