let session=null;
export const sharedUser=()=>session?.user;
export function logoutShared(){session=null;}
function endpoint(config,path){
  const url=new URL(config.url);
  if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co'))throw Error('A hosted Supabase URL is required');
  if(!config.key.startsWith('sb_publishable_'))throw Error('Supabase publishable key required');
  return url.origin+path;
}
async function call(config,path,{method='GET',query,body,raw=false}={}){
  const headers={apikey:config.key};
  if(session?.access_token)headers.Authorization='Bearer '+session.access_token;
  if(body!==undefined)headers['Content-Type']=raw?(body.type||'application/octet-stream'):'application/json';
  const target=endpoint(config,path)+(query?'?'+new URLSearchParams(query):'');
  const response=await fetch(target,{method,headers,body:body===undefined?undefined:raw?body:JSON.stringify(body)});
  if(!response.ok)throw Error('Supabase HTTP '+response.status+' · '+(await response.json().catch(()=>({}))).message);
  const data=await response.text();return data?JSON.parse(data):null;
}
export async function loginShared(config,email,password,signup=false){
  const result=await call(config,signup?'/auth/v1/signup':'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
  if(result.access_token)session=result;
  return !!session;
}
export const rpc=(config,name,body)=>call(config,'/rest/v1/rpc/'+name,{method:'POST',body});
export const projects=config=>call(config,'/rest/v1/field_projects',{query:{select:'id,name,owner'}});
export const members=(config,id)=>call(config,'/rest/v1/field_members',{query:{project_id:'eq.'+id,select:'user_id,role,color,label'}});
export const records=(config,id)=>call(config,'/rest/v1/field_records',{query:{project_id:'eq.'+id,published:'eq.true',select:'id,payload,owner'}});
export const deleteShared=(config,id)=>call(config,'/rest/v1/field_records',{method:'DELETE',query:{id:'eq.'+id}});
function publicPost(p,approximate){
  const coordinates=q=>{
    if(!q)return q;
    const {latitude,longitude}=q;
    return {...q,latitude:latitude===null?null:Math.round(latitude*1000)/1000,longitude:longitude===null?null:Math.round(longitude*1000)/1000};
  };
  const {blob,asset,storage_url,...record}=p;
  return approximate?coordinates({...record,end_position:coordinates(record.end_position)}):record;
}
export async function shareSession(config,project,s,{approximate,stripExif}){
  if(!session||s.demo)throw Error('Shared access required');
  const id=crypto.randomUUID();
  const mapPoint=p=>approximate?{...p,latitude:Math.round(p.latitude*1000)/1000,longitude:Math.round(p.longitude*1000)/1000}:p;
  const payload={...s,id,agent:approximate?'':s.agent,raw:approximate?[]:s.raw,route:s.route.map(mapPoint),events:s.events.map(({location,...e})=>location&&!approximate?{...e,location}:e),media:s.media.map(p=>({...publicPost(p,approximate),session_id:id}))};
  payload.project_id=project;
  await call(config,'/rest/v1/field_records',{method:'POST',body:{id,project_id:project,owner:session.user.id,payload,published:false}});
  const stored=[];
  try{
    for(const [i,p] of s.media.entries()){
      if(!p.blob)continue;
      let file=p.blob;
      if(stripExif&&p.media_type==='photo'){
        const image=await createImageBitmap(file);
        const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
        canvas.getContext('2d').drawImage(image,0,0);image.close();
        file=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
        if(!file)throw Error('Could not remove photo metadata');
        payload.media[i].file_name=p.media_id+'.jpg';
      }
      const path=project+'/'+id+'/'+encodeURIComponent(crypto.randomUUID());
      stored.push(path);
      await call(config,'/storage/v1/object/fieldwalk/'+path,{method:'POST',raw:true,body:file});
      payload.media[i].shared_path=path;payload.media[i].mime_type=file.type;
    }
    await call(config,'/rest/v1/field_records',{method:'PATCH',query:{id:'eq.'+id},body:{payload,published:true}});
  }catch(error){
    try{
      if(stored.length)await call(config,'/storage/v1/object/fieldwalk',{method:'DELETE',body:{prefixes:stored}});
      await deleteShared(config,id);
    }catch{}
    throw error;
  }
}
export async function removeShared(config,record){
  const paths=record.payload.media.map(p=>p.shared_path).filter(Boolean);
  if(paths.length)await call(config,'/storage/v1/object/fieldwalk',{method:'DELETE',body:{prefixes:paths}});
  await deleteShared(config,record.id);
}
export async function mediaUrl(config,path){
  if(!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(path))throw Error('Invalid media path');
  const data=await call(config,'/storage/v1/object/sign/fieldwalk/'+path,{method:'POST',body:{expiresIn:90}});
  return endpoint(config,'/storage/v1'+data.signedURL);
}
