import test from 'node:test';
import assert from 'node:assert/strict';
import {signIn,signOut,upload} from '../src/drive.js';
import {createSession,defaults} from '../src/domain.ts';

test('Drive OAuth mock uses drive.file and a failed upload updates existing files on retry',async()=>{
  let scope, next=0, rejected=false;
  const files=new Map();
  const original=globalThis.fetch;
  globalThis.google={accounts:{oauth2:{
    initTokenClient(args){scope=args.scope;return {requestAccessToken:()=>args.callback({access_token:'mock'})};},
    revoke(_token,done){done();}
  }}};
  globalThis.fetch=async function (value,options) {
    const url=new URL(value);
    assert.equal(options.headers.Authorization,'Bearer mock');
    if(!options.method){
      const query=url.searchParams.get('q');
      const [,parent,key]=query.match(/^'([^']+)' in parents.*value='([^']+)'/);
      return Response.json({files:[...files.values()].filter(f=>f.parents[0]===parent&&f.appProperties.fieldwalk===key)});
    }
    const upload=url.pathname.includes('/upload/');
    const raw=upload?(await options.body.text()).split('\r\n\r\n')[1].split('\r\n')[0]:options.body;
    const meta=JSON.parse(raw);
    if(meta.name==='events.csv'&&!rejected){rejected=true;return new Response('',{status:500});}
    if(options.method==='PATCH'){
      const id=url.pathname.split('/').at(-1);
      assert.ok(files.has(id));
      files.set(id,{...files.get(id),...meta});
      return Response.json({id});
    }
    const id='file-'+ ++next;
    files.set(id,{...meta,id});
    return Response.json({id});
  };
  try{
    await signIn('test.apps.googleusercontent.com');
    assert.equal(scope,'https://www.googleapis.com/auth/drive.file');
    const session=createSession('Test','P1','Project',defaults);
    await assert.rejects(upload(session,'root',()=>{}),/500/);
    const progress=[];
    const result=await upload(session,'root',(n,total)=>progress.push([n,total]));
    assert.equal(progress.at(-1)[0],progress.at(-1)[1]);
    assert.ok(files.has(result.id));
    const keys=[...files.values()].map(f=>f.parents[0]+'/'+f.appProperties.fieldwalk);
    assert.equal(new Set(keys).size,keys.length);
  }finally{
    await signOut();globalThis.fetch=original;delete globalThis.google;
  }
});
