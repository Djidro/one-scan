import {describe,it,expect} from 'vitest';import {readFileSync} from 'node:fs';
const sw=readFileSync('public/sw.js','utf8');const root=readFileSync('src/routes/__root.tsx','utf8');
describe('page load recovery',()=>{it('sw v5 exact-route fallback only',()=>{expect(sw).toContain('stampflow-v5');expect(sw).not.toContain('caches.match("/")')});it('chunk error clears cache and reloads once',()=>{expect(root).toContain('sf-chunk-reload');expect(root).toContain('caches.delete');expect(root).toContain('unregister')})});
