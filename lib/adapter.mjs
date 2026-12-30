// Vercel Node function adapter: Node req/res -> web-standard core handler.
// Shared by every api/ entry file. Plain Vercel Functions route a dynamic
// file segment to ONE path segment only (api/[...path].mjs does NOT catch
// /api/auth/login live -- verified 2026-12-12: multi-segment API paths
// returned Vercel's plain-text 404, and api/[...path]/[b].mjs did not
// route either), so static-prefix entry files exist per route family
// (api/auth/[b].mjs, api/admin/[b]/[c]/[d].mjs, ...), all re-exporting
// this adapter. Total entry files stay <=11: Vercel Hobby caps a
// deployment at 12 functions (14 entries = failed build, verified
// 2026-12-12), so saved/uploads/menu-item use depth-1/depth-4 shapes
// (POST /api/saved {vendor_id}, GET /api/uploads?key=..., menu item id
// in the body). The handler routes on req.url, so which file matched
// does not matter.
import { createHandler } from './core.mjs';
import { getStore, getBlobStore } from './db.mjs';
let handler=null;
export default async function(req,res){
  try{
    if(!handler) handler=createHandler({store:getStore(), env:process.env, blobStore:getBlobStore});
    const proto=req.headers['x-forwarded-proto']||'https';
    let path=req.url;
    try{ const u=new URL(path,'http://zaiqa.local'); const orig=u.searchParams.get('__zq');
      if(orig&&orig.startsWith('/api/')){ u.searchParams.delete('__zq'); path=orig+(u.searchParams.toString()?('?'+u.searchParams.toString()):''); } }catch(e){}
    if(path.startsWith('/api/health')) path='/health'+path.slice(11);
    const url=`${proto}://${req.headers.host}${path}`;
    const chunks=[]; for await(const c of req) chunks.push(c);
    const body=Buffer.concat(chunks);
    const request=new Request(url,{method:req.method,headers:req.headers,
      body:['GET','HEAD'].includes(req.method)?undefined:body});
    const response=await handler(request);
    res.statusCode=response.status;
    response.headers.forEach((v,k)=>res.setHeader(k,v));
    res.end(Buffer.from(await response.arrayBuffer()));
  }catch(e){
    console.error(e);
    res.statusCode=500; res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({error:'internal error'}));
  }
}
