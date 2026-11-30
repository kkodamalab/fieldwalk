import {exportsFor,mediaPath} from './archive.js';
const api='https://www.googleapis.com/drive/v3';
const folderMime='application/vnd.google-apps.folder';
const scope='https://www.googleapis.com/auth/drive.file';
let script;
export let token=null;
async function identity() {
  if(globalThis.google?.accounts?.oauth2)return globalThis.google.accounts.oauth2;
  script??=new Promise((resolve,reject)=>{
    const tag=document.createElement('script');tag.src='https://accounts.google.com/gsi/client';tag.async=true;
    tag.onload=()=>resolve(globalThis.google.accounts.oauth2);
    tag.onerror=()=>{script=null;tag.remove();reject(Error('Google Identity Services unavailable'));};
    document.head.append(tag);
  });
  return script;
}
export const preload=identity;
export async function signIn(clientId) {
  const oauth=await identity();
  return new Promise((resolve,reject)=>{
    const client=oauth.initTokenClient({client_id:clientId,scope,
      callback:r=>{if(r.error)reject(Error(r.error));else{token=r.access_token;resolve();}},
      error_callback:r=>reject(Error(r.type??'OAuth failed'))});
    client.requestAccessToken({prompt:'consent'});
  });
}
export async function signOut(){
  const previous=token;token=null;
  if(previous)try{const oauth=await identity();oauth.revoke(previous,()=>{});}catch{}
}
async function request(url,options={}) {
  if(!token)throw Error('Google Drive sign-in required');
  const r=await fetch(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token}});
  if(r.status===401)token=null;
  if(!r.ok)throw Error('Google Drive HTTP '+r.status);
  return r.status===204?null:r.json();
}
const quote=v=>v.replaceAll('\\','\\\\').replaceAll("'","\\'");
async function find(parent,key) {
  const q="'"+quote(parent)+"' in parents and trashed = false and appProperties has { key='fieldwalk' and value='"+quote(key)+"' }";
  const data=await request(api+'/files?'+new URLSearchParams({q,fields:'files(id,name,webViewLink)',pageSize:'10'}));
  return data.files[0];
}
async function folder(parent,name,key,create=true){
  const existing=await find(parent,key);
  if(existing||!create)return existing;
  return request(api+'/files?fields=id,webViewLink',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:name||'Unspecified',mimeType:folderMime,parents:[parent],appProperties:{fieldwalk:key}})});
}
const keyFor=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].slice(0,12).map(b=>b.toString(16).padStart(2,'0')).join('');
async function locate(s,root,create=true){
  const base=await folder(root,'Fieldwalk','root',create);
  if(!base)return null;
  const project=await folder(base.id,s.project,'p-'+await keyFor(s.project),create);
  if(!project)return null;
  const participant=await folder(project.id,s.participant,'u-'+await keyFor(s.participant),create);
  if(!participant)return null;
  return folder(participant.id,s.id,'s-'+s.id,create);
}
async function put(parent,name,content,key){
  const existing=await find(parent,key);
  const metadata={name,appProperties:{fieldwalk:key},...(existing?{}:{parents:[parent]})};
  const boundary='fieldwalk_'+crypto.randomUUID();
  const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(metadata)+'\r\n',
    '--'+boundary+'\r\nContent-Type: '+(content.type||'application/octet-stream')+'\r\n\r\n',content,'\r\n--'+boundary+'--\r\n']);
  await request('https://www.googleapis.com/upload/drive/v3/files'+(existing?'/'+existing.id:'')+'?uploadType=multipart',
    {method:existing?'PATCH':'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
}
export async function upload(s,root,progress){
  if(s.demo)throw Error('Demo session');
  if(root!=='root'){
    const data=await request(api+'/files/'+encodeURIComponent(root)+'/permissions?fields=nextPageToken,permissions(type,role)');
    if(data.nextPageToken||data.permissions?.some(p=>p.role!=='owner'))throw Error('Choose a private Drive destination folder.');
  }
  const dest=await locate(s,root);
  const parts=Object.entries(exportsFor(s)).map(([name,value])=>[name,new Blob([value],{type:'text/plain'})]);
  for(const p of s.media)if(p.blob||p.media_type==='note')parts.push([mediaPath(p),p.blob??new Blob([p.comment],{type:'text/plain'})]);
  const folders=new Map();
  let index=0;
  for(const [path,data] of parts){
    const [first,name]=path.split('/');
    if(name&&!folders.has(first))folders.set(first,await folder(dest.id,first,'media-'+first));
    await put(name?folders.get(first).id:dest.id,name??first,data,'f-'+await keyFor(path));
    progress(++index,parts.length);
  }
  return dest;
}
export async function locateDrive(s,root){return locate(s,root,false);}
export async function shareDrive(folderId,email){
  return request(api+'/files/'+encodeURIComponent(folderId)+'/permissions',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({type:'user',role:'reader',emailAddress:email})});
}
export function drivePermissions(folderId){
  return request(api+'/files/'+encodeURIComponent(folderId)+'/permissions?fields=permissions(id,type,role,emailAddress)');
}
export function unshareDrive(folderId,permission){
  return request(api+'/files/'+encodeURIComponent(folderId)+'/permissions/'+encodeURIComponent(permission),{method:'DELETE'});
}
export function trashDrive(folderId){
  return request(api+'/files/'+encodeURIComponent(folderId),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});
}
