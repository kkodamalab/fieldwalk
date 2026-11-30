import {defineConfig} from 'vite';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export default defineConfig({
  base:'/fieldwalk/',
  plugins:[{
    name:'fieldwalk-offline-shell',
    closeBundle() {
      const files=readdirSync('dist',{recursive:true,withFileTypes:true}).filter(e=>e.isFile())
        .map(e=>(e.parentPath+'/'+e.name).replace(/^dist\//,'')).sort();
      const digest=createHash('sha256');
      for(const path of files)digest.update(readFileSync('dist/'+path));
      const version='fieldwalk-'+digest.digest('hex').slice(0,16);
      const assetList=['./',...files.map(path=>'./'+path)];
      writeFileSync('dist/sw.js',`
const version=${JSON.stringify(version)}, files=${JSON.stringify(assetList)};
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(files))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('fieldwalk-')&&k!==version).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
  e.respondWith(caches.open(version).then(async c=>{
    const response=await c.match(e.request,{ignoreVary:true,ignoreSearch:e.request.mode==='navigate'});
    const range=e.request.headers.get('Range');
    if(response&&range){
      const match=/^bytes=(\\d+)-(\\d*)$/.exec(range);
      if(match){
        const bytes=await response.arrayBuffer(), start=Number(match[1]);
        const last=Math.min(bytes.byteLength-1,match[2]?Number(match[2]):bytes.byteLength-1);
        if(start>last)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+bytes.byteLength}});
        return new Response(bytes.slice(start,last+1),{status:206,headers:{
          'Content-Range':'bytes '+start+'-'+last+'/'+bytes.byteLength,'Content-Length':String(last-start+1),
          'Content-Type':response.headers.get('Content-Type')||'application/octet-stream','Accept-Ranges':'bytes'
        }});
      }
    }
    if(response)return response;
    try{return await fetch(e.request);}
    catch(error){if(e.request.mode==='navigate')return c.match('./');throw error;}
  }));
});
`);
    }
  }]
});
