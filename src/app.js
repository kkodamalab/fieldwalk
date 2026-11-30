import {defaults,kinds,colors,glyphs,people,clock,duration,createSession,event,sample,stepDetector,nearest,mediaRecord,position} from './domain.ts';
import {sessions,save,remove} from './store.js';
import {exportsFor,download,zip,load,summarize} from './archive.js';
import {makeDemos} from './demo.js';
import {FieldMap} from './map.js';
import {analysis} from './analysis.js';
import {capture} from './capture.js';
import {cloud, automatic} from './cloud.js';
import {searchPlaces} from './search.ts';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cfg={...defaults};
try{Object.assign(cfg,JSON.parse(localStorage.getItem('fieldwalk-settings')??'{}'));}catch{}
const t=(ja,en)=>cfg.language==='ja'?ja:en;
const kind=key=>({photo:t('写真','Photo'),video:t('動画','Video'),audio:t('録音','Audio'),note:t('メモ','Note')})[key];
const icons={
  record:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  map:'<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/>',
  analysis:'<path d="M3 18h18M5 14l4-5 4 3 6-7"/><circle cx="19" cy="5" r="1"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3m0-14-3 3m-8 8-3 3"/><circle cx="12" cy="12" r="8"/>',
  demo:'<path d="M9 5l11 7-11 7z"/>'
};
const icon=key=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[key]+'</svg>';
const modes={record:['街歩き記録','Field recording','記録'],map:['地図・投稿','Map & posts','地図'],
  analysis:['行動分析','Behavior analysis','分析'],settings:['設定','Settings','設定']};
const map=new FieldMap($('map'));
const demos=makeDemos();
let saved=[], sharedSessions=[], active=null, selected=null, isDemo=false, tab='record', latest, mapCurrent, watch, wake, detector, orientation={}, sensorAt;
let gpsStatus='idle', storageError=false, dirty=false, checkpoint=Promise.resolve(), mapRequest=0, mediaBusy=false;
let cursor=null, player=null, noticeTimer, placing=null, sensorInterrupted=false, mediaSpan=null;
const layers={tiles:cfg.tiles,route:true,photo:true,video:true,audio:true,note:true,stays:false,speed:false,heat:false};
const filter={session:'',participant:'',type:'',tag:'',date:''}, hiddenPeople=new Set(), personLayers=new Map();
let routeMode='participant';
const currentSession=()=>isDemo?demos.find(s=>s.id===selected)??demos[0]:active??collection().find(s=>s.id===selected);
const collection=()=>isDemo?demos:sharedSessions.length?sharedSessions:saved;
const localPersist=()=>{try{localStorage.setItem('fieldwalk-settings',JSON.stringify(cfg));}catch{}};
function notice(message){$('notice').hidden=false;$('notice').textContent=message;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('notice').hidden=true,10000);}
const fail=err=>notice(t('操作に失敗しました','Operation failed')+' · '+err.message);
function flush(){
  if(!active||!dirty) return checkpoint;
  dirty=false;
  const target=active;
  checkpoint=checkpoint.catch(()=>{}).then(()=>save(target)).then(()=>{storageError=false;}).catch(error=>{
    dirty=true;
    if(!storageError) notice(t('端末内保存に失敗しました。空き容量を確認し、データを出力してください。','Local save failed. Check free space and export your data.'));
    storageError=true;throw error;
  });
  return checkpoint;
}
const touch=()=>{dirty=true;};
const safeFlush=()=>flush().catch(()=>{});
function mark(type,at=Date.now(),info={}){
  if(active){event(active,type,at,info);touch();}
}
function geo(at=Date.now()){
  return latest&&Math.abs(at-Date.parse(latest.timestamp))<=20000?latest:null;
}
function locate(){
  if(!navigator.geolocation){notice(t('位置情報は利用できません','Geolocation unavailable'));return;}
  navigator.geolocation.getCurrentPosition(p=>{
    mapCurrent={latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy};
    map.focus(mapCurrent);paintMap();
  },err=>notice(err.message),{enableHighAccuracy:true,timeout:10000});
}
map.locate=locate;
function onMotion(e) {
  if(active?.state!=='recording') return;
  const c=active.settings;
  const a=e.acceleration,g=e.accelerationIncludingGravity,r=e.rotationRate;
  const vector=v=>v&&[v.x,v.y,v.z].every(Number.isFinite)?Math.hypot(v.x,v.y,v.z):null;
  const gv=vector(g), av=vector(a), magnitude=gv??av;
  const motion=c.acceleration&&(av!==null||gv!==null), rotation=c.rotation&&r&&[r.alpha,r.beta,r.gamma].some(Number.isFinite);
  if(!motion&&!rotation&&!(c.steps&&magnitude!==null)) return;
  const at=Date.now();
  if(sensorAt && at-sensorAt>5000) mark('sensor_gap',at,{from:(sensorAt-active.start)/1000});
  sensorInterrupted=false;
  const values=c.steps&&magnitude!==null?detector(magnitude,at,gv!==null):{steps:null,cadence:null,magnitude:c.acceleration?magnitude:null};
  active.sensor.push({...clock(at,active.start),sample_hz:sensorAt&&at>sensorAt?1000/(at-sensorAt):null,
    acceleration_x:c.acceleration?a?.x??null:null,acceleration_y:c.acceleration?a?.y??null:null,acceleration_z:c.acceleration?a?.z??null:null,
    acceleration_including_gravity_x:c.acceleration?g?.x??null:null,acceleration_including_gravity_y:c.acceleration?g?.y??null:null,acceleration_including_gravity_z:c.acceleration?g?.z??null:null,
    rotation_rate_alpha:c.rotation?r?.alpha??null:null,rotation_rate_beta:c.rotation?r?.beta??null:null,rotation_rate_gamma:c.rotation?r?.gamma??null:null,
    ...orientation,...values});
  sensorAt=at;touch();
}
function onOrientation(e) {
  if(active?.state!=='recording'||!active.settings.orientation) return;
  if(![e.alpha,e.beta,e.gamma].some(Number.isFinite)) return;
  orientation={orientation_alpha:e.alpha??null,orientation_beta:e.beta??null,orientation_gamma:e.gamma??null};
  if(!sensorAt || Date.now()-sensorAt>1000) {
    active.sensor.push({...clock(Date.now(),active.start),...orientation,sample_hz:null});
    touch();
  }
}
async function askSensors() {
  const checks=[];
  if(cfg.acceleration||cfg.rotation||cfg.steps) checks.push(['motion',window.DeviceMotionEvent]);
  if(cfg.orientation) checks.push(['orientation',window.DeviceOrientationEvent]);
  return Promise.all(checks.map(async ([label,api])=>{
    if(!api) return [label,'unsupported'];
    try{return [label,typeof api.requestPermission==='function'?await api.requestPermission():'available'];}
    catch{return [label,'denied'];}
  }));
}
async function lock(){
  if(!active?.settings.wake||active.state!=='recording'||document.hidden||wake) return;
  if(!navigator.wakeLock) return;
  try{
    const sentinel=await navigator.wakeLock.request('screen');
    if(active?.state!=='recording'){await sentinel.release();return;}
    wake=sentinel;
    sentinel.addEventListener('release',()=>{
      if(wake===sentinel) wake=null;
      if(active?.state==='recording'){mark('wake_released');notice(t('画面スリープ防止が解除されました','Screen wake lock released'));}
    });
  }catch{}
}
function startSources(){
  const token=++mapRequest;
  window.addEventListener('devicemotion',onMotion);
  window.addEventListener('deviceorientation',onOrientation);
  gpsStatus='waiting';
  if(navigator.geolocation) watch=navigator.geolocation.watchPosition(p=>{
    if(token!==mapRequest||active?.state!=='recording') return;
    const first=!latest;
    sample(active,p);
    const row=active.raw.at(-1);
    if(row&&Date.parse(row.timestamp)===p.timestamp){
      latest=row;mapCurrent=row;gpsStatus='ok';touch();
      if(first) map.focus(row);
      paintMap();
    }
  },err=>{
    if(token!==mapRequest) return;
    gpsStatus=err.code===1?'denied':'gap';
    mark('gps_error',Date.now(),{code:err.code});
    notice(t('位置情報の取得に失敗しました。他の記録は継続します。','GPS unavailable. Other recording continues.'));
  },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
  else gpsStatus='unsupported';
  lock();
}
function stopSources(){
  mapRequest++;
  if(watch!==undefined) navigator.geolocation.clearWatch(watch);
  watch=undefined;
  window.removeEventListener('devicemotion',onMotion);
  window.removeEventListener('deviceorientation',onOrientation);
  if(wake) wake.release().catch(()=>{});
  wake=null;gpsStatus='idle';
}
function selectedGroups(){
  if(tab==='record'||tab==='analysis') return [currentSession()].filter(Boolean);
  return (active&&!isDemo&&!sharedSessions.length?[active,...collection()]:collection()).filter(s=>(!filter.session||filter.session===s.id)&&(!filter.participant||filter.participant===s.participant)&&!hiddenPeople.has(s.participant));
}
function shownMedia(groups) {
  return groups.flatMap(s=>s.media).filter(p=>tab!=='map'||((!filter.type||filter.type===p.media_type)&&personLayers.get(p.participant_id)?.[p.media_type]!==false&&
    (!filter.tag||p.tags.some(tag=>tag.toLowerCase().includes(filter.tag.toLowerCase())))&&(!filter.date||p.start_timestamp.slice(0,10)===filter.date)));
}
function paintMap() {
  if(tab==='settings') return;
  const groups=selectedGroups();
  map.render({groups,media:shownMedia(groups),layers,mediaSpan,personLayers:tab==='map'?personLayers:null,current:isDemo?null:mapCurrent,cursor,mode:routeMode,onPost:showPosts});
}
function metrics(){
  if(tab!=='record') return;
  const s=currentSession(), row=s?.route.at(-1), sensor=s?.sensor.findLast(x=>x.steps!==null&&x.steps!==undefined);
  const time=s?((s.end??Date.now())-s.start)/1000:0;
  const speed=value=>value==null?'—':(value*(cfg.speed==='km/h'?3.6:1)).toFixed(1)+' '+cfg.speed;
  const d=row?.distance??0, km=cfg.distance==='km'||cfg.distance==='auto'&&d>=1000;
  const values={
    elapsed:duration(time),distance:km?(d/1000).toFixed(2)+' km':Math.round(d)+' m',
    steps:sensor?.steps??(s?t('計測不可','Unavailable'):'—'),speed:speed(row?.speed),
    average:speed(row?.moving_time?d/row.moving_time:null),
    maximum:speed(s?.route.reduce((max,p)=>p.speed===null?max:Math.max(max??0,p.speed),null)),
    cadence:sensor?.cadence!=null?sensor.cadence.toFixed(0)+' steps/min':'—',moving:duration(row?.moving_time??0),stopped:duration(row?.stopped_time??0),
    posts:s?.media.length??0,accuracy:(active?latest:s?.raw.at(-1))?.accuracy!=null?Math.round((active?latest:s.raw.at(-1)).accuracy)+' m':'—'
  };
  for(const [key,value] of Object.entries(values)) if($('metric-'+key)) $('metric-'+key).textContent=String(value);
  if($('gpsState')) $('gpsState').textContent=({idle:t('待機','Idle'),waiting:t('測位中','Acquiring'),ok:t('取得中','Receiving'),
    denied:t('許可なし','Denied'),gap:t('中断','Interrupted'),unsupported:t('非対応','Unsupported')})[gpsStatus];
}
const field=(label,html)=>'<label class="field">'+label+html+'</label>';
const button=(id,label,style='outline')=>'<button type="button" class="'+style+'" id="'+id+'">'+label+'</button>';
const stateLabel=s=>isDemo?t('デモセッション','Demo session'):s?.state==='recording'?t('● 記録中','● Recording'):
  s?.state==='paused'?t('一時停止中','Paused'):s?.state==='ended'?t('保存済み','Saved'):t('記録待機中','Ready to record');
function render(){
  player?.dispose();player=null;
  document.documentElement.lang=cfg.language;document.documentElement.dataset.theme=cfg.theme;
  $('language').textContent=cfg.language==='ja'?'EN':'日本語';
  $('connection').textContent=navigator.onLine?'LOCAL':t('オフライン','OFFLINE');
  $('nav').innerHTML=Object.entries(modes).map(([k,v])=>'<button data-tab="'+k+'" class="'+(k===tab?'active':'')+'" aria-current="'+(k===tab?'page':'false')+'">'+icon(k)+t(v[2],k.toUpperCase())+'</button>').join('');
  for(const el of $('nav').children) el.onclick=()=>navigate(el.dataset.tab);
  const [ja,en]=modes[tab];
  $('heading').textContent=t(ja,en);$('sectionLabel').textContent=tab.toUpperCase();
  $('demo').innerHTML=icon('demo')+' '+(isDemo?t('デモを終了','Exit demo'):t('デモを試す','Try demo'));
  $('demo').disabled=!!active;
  const s=currentSession();
  $('workspace').hidden=tab==='settings';
  $('mapTitle').textContent=tab==='record'?t('記録マップ','Recording map'):s&&tab==='analysis'?s.name:t('フィールドマップ','Field map');
  $('mapHint').textContent=tab==='record'?(s?s.name:t('現在地と記録したルートを表示','Current location and recorded route')):t('ルートと投稿地点','Routes and field observations');
  $('state').textContent=stateLabel(s);
  $('state').classList.toggle('live',active?.state==='recording');
  $('legend').innerHTML=[['#087c69',t('移動ルート','Route')],['#2476f3',t('現在地','Location')],...kinds.map(k=>[colors[k],kind(k)]),['#6c7884',t('破線：測位欠損','Dashed: GPS gap')]]
    .map(([c,label])=>'<span><i style="background:'+c+'"></i>'+label+'</span>').join('');
  $('panel').replaceChildren();$('below').replaceChildren();
  if(tab==='record') recording(s);
  if(tab==='map') browsing();
  if(tab==='analysis') player=analysis({panel:$('panel'),below:$('below'),s,collection:collection(),cfg,t,esc,kind,
    select:id=>{selected=id;focusSession(currentSession());render();},sync:p=>{cursor=p;if(p)map.keepInView(p);paintMap();},show:post=>showPosts([post]),
    exportData,notice});
  if(tab==='settings') settings();
  metrics();paintMap();
}
function navigate(next){
  if(!modes[next]||next===tab)return;
  player?.dispose();player=null;cursor=null;mediaSpan=null;tab=next;location.hash=next;render();
}
function focusSession(s){
  if(s?.route.length) map.focus(s.route[Math.floor(s.route.length/2)]);
}
function recording(s){
  const metricsList=[['elapsed',t('経過時間','Elapsed')],['distance',t('移動距離','Distance')],['steps',t('推定歩数','Estimated steps')],
    ['speed',t('現在速度','Current speed')],['average',t('平均速度','Average speed')],['posts',t('投稿数','Posts')],
    ['maximum',t('最高速度','Max speed')],['cadence',t('ケイデンス','Cadence')],['moving',t('移動時間','Moving')],
    ['stopped',t('停止時間','Stopped')],['accuracy',t('GPS精度','GPS accuracy')]];
  $('panel').innerHTML='<section class="card"><div class="split"><h2>'+t('セッション','Session')+'</h2><span class="small muted">GPS · <b id="gpsState"></b></span></div>'+
    (!active&&!isDemo?'<p class="small muted">'+t('フィールドワークの記録を開始','Start a fieldwork recording')+'</p><form id="sessionForm" class="fields">'+
      field(t('セッション名','Session name'),'<input id="sessionName" required maxlength="100" placeholder="'+t('例：駅前の街歩き','e.g. Station area walk')+'">')+
      '<div class="form-row">'+field(t('参加者 ID','Participant ID'),'<input id="participant" maxlength="80" placeholder="A01">')+
      field(t('プロジェクト','Project'),'<input id="project" maxlength="100" placeholder="'+t('街歩き調査','Field study')+'">')+
      '</div></form>':'<p class="small muted">'+esc(s?.participant)+' · '+esc(s?.project)+'</p>')+
    '<div class="metric-grid">'+metricsList.map(([k,label])=>'<div class="metric"><span>'+label+'</span><strong id="metric-'+k+'">—</strong></div>').join('')+'</div></section>';
  $('below').innerHTML='<section class="card"><h2>'+t('フィールドノート','Field notes')+'</h2><div class="tools">'+kinds.map(k=>'<button class="action" data-capture="'+k+'" '+(!active||active.state!=='recording'?'disabled':'')+'><i style="color:'+colors[k]+'">'+glyphs[k]+'</i>'+kind(k)+'</button>').join('')+
    '</div><div class="bar">'+(!active&&!isDemo?button('start',t('● 記録開始','● Start recording'),'primary'):active?
    button('pause',active.state==='paused'?t('記録再開','Resume'):t('一時停止','Pause'),'primary')+button('finish',t('記録終了・保存','Finish & save')):'')+'</div></section>'+
    '<section class="card"><div class="split"><h2>'+t('保存済みセッション','Saved sessions')+'</h2><label class="outline small">'+t('インポート','Import')+' <input id="import" type="file" accept=".json,.zip" hidden></label></div>'+
    '<div class="list">'+(collection().map(q=>'<div class="row"><span><strong>'+esc(q.name)+'</strong><br><small>'+esc(q.participant)+' · '+new Date(q.start).toLocaleDateString(cfg.language)+'</small></span><div class="bar"><button class="outline" data-open="'+q.id+'">'+t('開く','Open')+'</button>'+
    (!isDemo&&!q.shared?'<button class="outline danger" data-delete="'+q.id+'">'+t('削除','Delete')+'</button>':'')+'</div></div>').join('')||'<p class="small muted">'+t('保存したセッションはここに表示されます。','Saved sessions appear here.')+'</p>')+'</div></section>';
  if($('start')){
    $('sessionForm').onsubmit=e=>{e.preventDefault();start();};
    $('start').onclick=()=>{if($('sessionForm').reportValidity())start();};
  }
  if($('pause')) $('pause').onclick=async()=>{
    if(mediaBusy){notice(t('メディアの記録を先に終了してください','Finish media capture first'));return;}
    if(active.state==='recording'){active.state='paused';mark('pause',Date.now(),{location:geo()});stopSources();}
    else{active.state='recording';mark('resume');startSources();}
    await safeFlush();render();
  };
  if($('finish')) $('finish').onclick=async()=>{
    if(mediaBusy){notice(t('メディアの記録を先に終了してください','Finish media capture first'));return;}
    if(!confirm(t('記録を終了して保存しますか？','Finish recording and save?'))) return;
    const s=active;
    s.state='ended';s.end=Date.now();s.summary=summarize(s);mark('end',s.end);stopSources();
    try{await flush();active=null;saved=[s,...saved.filter(q=>q.id!==s.id)];selected=s.id;render();automatic(()=>saved).catch(fail);}
    catch{active.state='paused';active.end=null;touch();render();}
  };
  for(const el of document.querySelectorAll('[data-capture]')) el.onclick=()=>capturePost(el.dataset.capture);
  for(const el of document.querySelectorAll('[data-open]')) el.onclick=()=>{selected=el.dataset.open;focusSession(currentSession());if(isDemo||!active) navigate('analysis');};
  for(const el of document.querySelectorAll('[data-delete]')) el.onclick=async()=>{
    if(confirm(t('端末内のセッションを削除しますか？','Delete the local session?'))){
      try{await remove(el.dataset.delete);saved=saved.filter(q=>q.id!==el.dataset.delete);render();}catch(error){fail(error);}
    }
  };
  $('import').onchange=async e=>{
    try{const s=await load(e.target.files[0]);await save(s);saved.unshift(s);render();}
    catch(error){fail(error);}
  };
}
async function start(){
  if(active) return;
  const name=$('sessionName').value.trim();
  if(!name){$('sessionName').focus();return;}
  active=createSession(name,$('participant').value.trim(),$('project').value.trim(),cfg);
  latest=null;mapCurrent=null;sensorAt=null;sensorInterrupted=false;orientation={};detector=stepDetector(active.settings);
  mark('start');const started=active;const permissions=askSensors();startSources();
  permissions.then(results=>{
    if(active===started) for(const [api,status] of results) if(status==='denied'||status==='unsupported'){mark('permission_'+status,Date.now(),{api});if(status==='denied')notice(t('一部のセンサーが許可されていません','Some sensor permissions were denied'));}
  });
  safeFlush();render();
}
async function capturePost(type){
  if($('dialog').open||mediaBusy||active?.state!=='recording') return;
  const s=active;
  mediaBusy=true;
  try{
    const result=await capture({type,cfg:s.settings,t,geo,dialog:$('dialog'),body:$('dialogBody')});
    if(!result) return;
    const post=Object.assign(mediaRecord(s,type,result.blob,result.start,result.end,result.first,result.last,result.source),result.metadata);
    s.media.push(post);
    event(s,type+'_start',result.action??Math.max(s.start,result.start),{media_id:post.media_id,media_timestamp:post.start_timestamp});
    if(type==='audio'||type==='video') event(s,type+'_end',result.end,{media_id:post.media_id});
    touch();await safeFlush();render();
  }catch(error){fail(error);}
  finally{mediaBusy=false;}
}
function showPosts(posts){
  const dialog=$('dialog'),body=$('dialogBody');
  if(mediaBusy||dialog.open)return;
  let urls=[];
  body.replaceChildren();
  for(const post of posts){
    const article=document.createElement('article');
    const owned=active?.id===post.session_id?active:saved.find(s=>s.id===post.session_id);
    article.innerHTML='<h2>'+esc(post.title||kind(post.media_type))+'</h2><p class="small muted">'+esc(post.start_timestamp)+' · '+esc(post.location_source)+'</p>';
    if(post.sharedResolver){
      const reveal=document.createElement('button');reveal.className='outline';reveal.textContent=t('共有メディアを開く','Open shared media');
      reveal.onclick=async()=>{try{const url=await post.sharedResolver();const node=document.createElement(post.media_type==='photo'?'img':post.media_type);node.src=url;node.controls=true;node.playsInline=true;reveal.replaceWith(node);}catch(error){fail(error);}};article.append(reveal);
    }
    const url=post.blob instanceof Blob?URL.createObjectURL(post.blob):isDemo&&post.asset?'./'+post.asset:null;
    if(url?.startsWith('blob:'))urls.push(url);
    if(url&&post.media_type!=='note'){
      const node=document.createElement(post.media_type==='photo'?'img':post.media_type);
      node.src=url;node.alt=post.title;node.controls=true;node.playsInline=true;
      if(post.media_type==='photo') {const link=document.createElement('a');link.target='_blank';link.rel='noopener';link.href=url;link.append(node);article.append(link);}
      else article.append(node);
    }
    const note=document.createElement('p');note.textContent=post.comment;article.append(note);
    if((post.media_type==='video'||post.media_type==='audio')&&post.end_position?.latitude!=null){
      const owner=owned??collection().find(s=>s.id===post.session_id);
      const end=owner?(Date.parse(post.end_timestamp)-owner.start)/1000:null;
      const segment=owner?.route.filter(p=>p.elapsed_time>=post.elapsed_time&&p.elapsed_time<=end)??[];
      const jump=document.createElement('button');jump.className='outline full';jump.textContent=t('記録した区間を地図で確認','Show recorded interval on map');
      jump.onclick=()=>{dialog.close();mediaSpan={start:post,end:post.end_position,segment};if(post.latitude!==null)map.focus(post);paintMap();};
      article.append(jump);
    }
    if(post.latitude!==null){
      const a=document.createElement('a');a.target='_blank';a.rel='noopener';a.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(post.latitude+','+post.longitude);
      a.textContent=t('Google マップで開く','Open in Google Maps');article.append(a);
    }
    if(owned&&!isDemo){
      const actions=document.createElement('div');actions.className='bar';
      const edit=document.createElement('button');edit.className='outline';edit.textContent=t('編集','Edit');edit.onclick=()=>{
        const title=prompt(t('タイトル','Title'),post.title);if(title===null)return;
        const comment=prompt(t('コメント','Comment'),post.comment);if(comment===null)return;
        const tags=prompt(t('タグ（カンマ区切り）','Tags (comma separated)'),post.tags.join(', '));if(tags===null)return;
        Object.assign(post,{title,comment,tags:tags.split(',').map(x=>x.trim()).filter(Boolean)});
        persistEdit(owned);dialog.close();
      };
      const move=document.createElement('button');move.className='outline';move.textContent=t('地図で位置指定','Set map position');move.onclick=()=>{
        dialog.close();placing=post;map.pick=p=>{
          if(placing!==post)return;
          Object.assign(post,position(p),{location_source:'manual'});if(post.media_type==='photo'||post.media_type==='note')post.end_position=position(p);placing=null;map.pick=null;persistEdit(owned);
        };notice(t('地図上の位置を押してください','Select a point on the map'));
        if(tab!=='map') navigate('map');
      };
      const del=document.createElement('button');del.className='outline danger';del.textContent=t('削除','Delete');del.onclick=()=>{
        if(!confirm(t('投稿を削除しますか？','Delete this post?'))) return;
        owned.media=owned.media.filter(p=>p!==post);owned.events=owned.events.filter(e=>e.media_id!==post.media_id);
        persistEdit(owned);dialog.close();
      };
      actions.append(edit,move,del);article.append(actions);
    }
    body.append(article);
  }
  const close=document.createElement('button');close.className='outline full';close.textContent=t('閉じる','Close');close.onclick=()=>dialog.close();body.append(close);
  dialog.addEventListener('close',()=>urls.forEach(url=>URL.revokeObjectURL(url)),{once:true});
  dialog.showModal();
}
function persistEdit(s) {
  if(active===s){touch();safeFlush();}
  else {s.summary=summarize(s);save(s).catch(fail);}
  render();
}
async function exportData(s,format){
  try{
    if(format==='zip'){
      const withAssets=s.demo?{...s,media:await Promise.all(s.media.map(async p=>p.asset?{...p,blob:await (await fetch('./'+p.asset)).blob(),file_name:p.asset.split('/').at(-1)}:p))}:s;
      download(s.id+'.zip',await zip(withAssets));return;
    }
    const files=exportsFor(s);
    const key={json:'session.json',csv:'gps_processed.csv',gpx:'route.gpx',kml:'route.kml',geojson:'route.geojson'}[format];
    if(key) download(key,files[key]);
  }catch(error){fail(error);}
}
function browsing(){
  const all=active&&!isDemo&&!sharedSessions.length?[active,...collection()]:collection();
  const list=[...new Set(all.map(s=>s.participant))];
  const options=(items,selected)=>'<option value="">'+t('すべて','All')+'</option>'+items.map(([key,label])=>'<option value="'+esc(key)+'" '+(selected===key?'selected':'')+'>'+esc(label)+'</option>').join('');
  $('panel').innerHTML='<section class="card"><h2>'+t('場所を探す','Find a place')+'</h2><form id="lookup" class="search"><input id="query" type="search" required aria-label="'+t('住所・施設名','Address or place')+'" placeholder="'+t('住所・施設名','Address or place')+'"><button class="outline">'+t('検索','Search')+'</button></form><div id="results" class="list"></div></section>'+
    '<section class="card"><h2>'+t('投稿フィルター','Post filters')+'</h2><div class="fields">'+
    field(t('セッション','Session'),'<select id="filter-session">'+options(all.map(s=>[s.id,s.name]),filter.session)+'</select>')+
    field(t('参加者','Participant'),'<select id="filter-participant">'+options(list.map(p=>[p,p]),filter.participant)+'</select>')+
    field(t('種類','Type'),'<select id="filter-type">'+options(kinds.map(k=>[k,kind(k)]),filter.type)+'</select>')+
    field(t('タグ','Tag'),'<input id="filter-tag" value="'+esc(filter.tag)+'">')+
    field(t('日付','Date'),'<input type="date" id="filter-date" value="'+esc(filter.date)+'">')+'</div></section>'+
    '<section class="card"><h2>'+t('地図レイヤー','Map layers')+'</h2><div class="check-list">'+
    Object.entries({tiles:t('背景地図','Base map'),route:t('ルート','Route'),...Object.fromEntries(kinds.map(k=>[k,kind(k)])),
      stays:t('滞在地点','Stops'),speed:t('速度','Speed'),heat:t('滞在密度','Stop density')}).map(([k,v])=>'<label><input type="checkbox" data-layer="'+k+'" '+(layers[k]?'checked':'')+'>'+v+'</label>').join('')+'</div>'+
    field(t('ルートの色','Route color'),'<select id="routeMode">'+[['single',t('単色','Single')],['participant',t('参加者','Participant')],['speed',t('速度','Speed')],['time',t('時間','Time')]].map(([k,v])=>'<option value="'+k+'" '+(routeMode===k?'selected':'')+'>'+v+'</option>').join('')+'</select>')+
    (list.length?'<div class="check-list">'+list.map((p,index)=>'<label><input type="checkbox" data-person="'+esc(p)+'" '+(!hiddenPeople.has(p)?'checked':'')+'><span style="color:'+people[index%people.length]+'">'+esc(p||'—')+'</span></label>').join('')+'</div><details><summary>'+t('参加者ごとのレイヤー','Layers by participant')+'</summary>'+
      list.map((p,index)=>'<div class="check-list"><strong>'+esc(p||'—')+'</strong>'+
        [['route',t('ルート','Route')],...kinds.map(k=>[k,kind(k)]),['stays',t('滞在地点','Stops')]].map(([k,v])=>
          '<label><input type="checkbox" data-person-index="'+index+'" data-person-layer="'+k+'" '+(personLayers.get(p)?.[k]!==false?'checked':'')+'>'+v+'</label>').join('')+'</div>').join('')+'</details>':'')+'</section>';
  $('below').innerHTML='<section class="card"><h2>'+t('投稿一覧','Posts')+'</h2><div class="list" id="postList"></div></section>';
  function update(){
    paintMap();
    const items=shownMedia(selectedGroups());
    $('postList').innerHTML=items.map((p,i)=>'<button class="outline row" data-post-index="'+i+'"><span>'+glyphs[p.media_type]+' '+esc(p.title||kind(p.media_type))+'</span><small>'+esc(p.latitude===null?t('位置未設定','No location'):p.participant_id)+'</small></button>').join('')||
      '<p class="small muted">'+t('条件に一致する投稿がありません。','No matching posts.')+'</p>';
    for(const el of $('postList').querySelectorAll('button')) el.onclick=()=>{const p=items[Number(el.dataset.postIndex)];if(p.latitude!==null)map.focus(p);showPosts([p]);};
  }
  for(const k of Object.keys(filter)) $('filter-'+k).oninput=e=>{filter[k]=e.target.value;update();};
  for(const el of document.querySelectorAll('[data-layer]')) el.onchange=()=>{layers[el.dataset.layer]=el.checked;paintMap();};
  for(const el of document.querySelectorAll('[data-person]')) el.onchange=()=>{if(el.checked)hiddenPeople.delete(el.dataset.person);else hiddenPeople.add(el.dataset.person);update();};
  for(const el of $('panel').querySelectorAll('[data-person-layer]')) el.onchange=()=>{
    const p=list[Number(el.dataset.personIndex)];
    personLayers.set(p,{...personLayers.get(p),[el.dataset.personLayer]:el.checked});update();
  };
  $('routeMode').onchange=e=>{routeMode=e.target.value;paintMap();};
  $('lookup').onsubmit=async e=>{
    e.preventDefault();
    const query=$('query').value.trim(), output=$('results');
    if(!query)return;
    output.textContent=t('検索中…','Searching…');
    try{
      const items=await searchPlaces(query,cfg.language);output.replaceChildren();
      if(!items.length)output.textContent=t('候補なし','No results');
      for(const item of items){
        const b=document.createElement('button');b.className='outline';b.textContent=item.label;
        b.onclick=()=>{map.zoom=16;map.focus(item);};
        output.append(b);
      }
    }catch(error){output.textContent=t('検索できませんでした','Search unavailable');}
  };
  update();
}
const groups=[
  [t=>t('表示・端末','Display & device'),[
    ['language','言語','Language',{ja:'日本語',en:'English'}],['theme','テーマ','Theme',{light:'Light',dark:'Dark'}],
    ['distance','距離単位','Distance units',{auto:'m / km',m:'m',km:'km'}],['speed','速度単位','Speed units',{'km/h':'km/h','m/s':'m/s'}],
    ['tiles','背景地図を表示','Show base map'],['wake','画面スリープ防止','Prevent screen sleep']]],
  [t=>t('GPS と移動解析','GPS & movement'),[
    ['frequency','GPS 保存間隔（秒）','GPS route interval (s)',[1,2,5,10]],['accuracy','測位精度の上限（m）','Maximum GPS error (m)',[1,200,1]],
    ['smoothing','速度平滑化（秒）','Smoothing window (s)',[1,60,1]],['stopSpeed','停止判定（m/s）','Stop threshold (m/s)',[0,3,.05]]]],
  [t=>t('センサー・歩数推定','Sensors & estimated steps'),[
    ['acceleration','加速度','Acceleration'],['rotation','角速度','Rotation'],['orientation','端末姿勢','Orientation'],['steps','歩数推定','Estimate steps'],
    ['threshold','ピーク閾値','Peak threshold',[.1,8,.1]],['interval','最小ピーク間隔（ms）','Minimum peak interval (ms)',[150,1500,10]],
    ['filter','平滑化係数','Filter coefficient',[.01,1,.01]],['cadence','ケイデンス窓（秒）','Cadence window (s)',[3,90,1]]]],
  [t=>t('メディア','Media'),[
    ['photo','JPEG 画質','JPEG quality',[.1,1,.05]],['video','動画の希望解像度','Preferred video height',{480:'480p',720:'720p',1080:'1080p'}],
    ['audio','録音の希望ビットレート','Preferred audio bitrate',{32000:'32 kbps',64000:'64 kbps',128000:'128 kbps'}],
    ['autoplay','リプレイ時の自動再生','Replay media automatically']]]
];
function settings(){
  $('below').innerHTML='<div class="settings-grid">'+groups.map(([title,fields])=>'<section class="card checks"><h2>'+title(t)+'</h2>'+
    fields.map(([key,ja,en,type])=>{
      const value=cfg[key], disabled=(key==='wake'&&!navigator.wakeLock)||(key==='orientation'&&!window.DeviceOrientationEvent)||(['acceleration','rotation','steps'].includes(key)&&!window.DeviceMotionEvent);
      let input;
      if(typeof value==='boolean') input='<input type="checkbox" '+(value?'checked':'')+'>';
      else if(Array.isArray(type)&&type.length===3) input='<input type="number" min="'+type[0]+'" max="'+type[1]+'" step="'+type[2]+'" value="'+value+'">';
      else input='<select>'+Object.entries(Array.isArray(type)?Object.fromEntries(type.map(v=>[v,v])):type).map(([k,v])=>'<option value="'+k+'" '+(k===String(value)?'selected':'')+'>'+v+'</option>').join('')+'</select>';
      input=input.replace(/^<([a-z]+)/,'<$1 data-setting="'+key+'" '+(disabled?'disabled':''));
      return '<label class="setting field"><span>'+t(ja,en)+(disabled?' · '+t('非対応','Unsupported'):'')+'</span>'+input+'</label>';
    }).join('')+'</section>').join('')+
    '<section class="card"><h2>'+t('端末内ストレージ','Local storage')+'</h2><p class="muted small" id="quota"></p><p class="muted small">'+
    t('ブラウザのデータ消去で記録が失われることがあります。画面消灯・バックグラウンド時の記録は保証されません。センサーと GPS の変更は次回の記録から適用されます。',
      'Browser data clearing can remove recordings. Background and screen-off recording is not guaranteed. GPS and sensor settings apply to the next session.')+'</p>'+button('persist',t('永続保存をリクエスト','Request persistent storage'))+
    ' '+button('reset',t('設定を初期化','Reset settings'))+'</section><section class="card" id="cloud"></section></div>';
  for(const el of document.querySelectorAll('[data-setting]')) el.onchange=()=>{
    const key=el.dataset.setting;
    if(!el.checkValidity()||el.type==='number'&&el.value===''){el.value=cfg[key];return;}
    cfg[key]=el.type==='checkbox'?el.checked:typeof defaults[key]==='number'?Number(el.value):el.value;
    if(key==='tiles')layers.tiles=cfg.tiles;
    localPersist();
    if(key==='theme'||key==='language')render();
  };
  const quota=$('quota');
  navigator.storage?.estimate?.().then(({usage,quota:cap})=>{quota.textContent=t('使用量','Usage')+' '+((usage??0)/1048576).toFixed(1)+' MB / '+((cap??0)/1048576).toFixed(0)+' MB';}).catch(()=>{});
  $('persist').onclick=async()=>{
    try{const keep=await navigator.storage?.persist?.();notice(keep?t('永続保存が許可されました','Persistent storage granted'):t('永続保存を利用できません','Persistent storage unavailable'));}
    catch(error){fail(error);}
  };
  $('reset').onclick=()=>{if(confirm(t('設定を初期化しますか？','Reset settings?'))){cfg={...defaults};layers.tiles=cfg.tiles;localPersist();render();}};
  cloud({host:$('cloud'),t,esc,getSessions:()=>saved,notice,showShared:items=>{sharedSessions=items;if(items.length){isDemo=false;selected=items[0].id;focusSession(items[0]);navigate('map');}}});
}
const switchLang=()=>{cfg.language=cfg.language==='ja'?'en':'ja';localPersist();player?.dispose();player=null;render();};
$('language').onclick=switchLang;
$('demo').onclick=()=>{
  if(active)return;
  player?.dispose();player=null;cursor=null;isDemo=!isDemo;selected=isDemo?demos[0].id:null;
  filter.session='';filter.participant='';filter.type='';filter.tag='';filter.date='';hiddenPeople.clear();personLayers.clear();
  if(isDemo)focusSession(demos[0]);
  if(isDemo&&tab==='record')navigate('map');else render();
};
window.addEventListener('hashchange',()=>{const next=location.hash.slice(1);if(modes[next]&&next!==tab)navigate(next);});
document.addEventListener('visibilitychange',()=>{
  if(active?.state==='recording'){
    mark(document.hidden?'hidden':'visible');
    safeFlush();
    if(document.hidden)notice(t('画面が非表示になりました。計測が途切れることがあります。','The screen was hidden. Recording may be interrupted.'));
    if(!document.hidden){lock();notice(t('画面復帰。休止中に測定が欠損した可能性があります。','Screen resumed. Measurements may have been interrupted.'));}
  }
});
for(const name of ['offline','online'])window.addEventListener(name,()=>{
  mark(name);$('connection').textContent=navigator.onLine?'LOCAL':t('オフライン','OFFLINE');
  if(name==='online')automatic(()=>saved).catch(fail);
  if(name==='offline')notice(t('オフラインです。端末内の記録は継続します。','Offline. Local recording continues.'));
});
setInterval(()=>{
  if(active?.state==='recording'){
    const now=Date.now();
    if(!sensorInterrupted&&sensorAt&&now-sensorAt>5000){sensorInterrupted=true;mark('sensor_interrupted');notice(t('モーションセンサーの記録が中断しました','Motion sensor recording interrupted'));}
    if(gpsStatus==='ok'&&latest&&now-Date.parse(latest.timestamp)>Math.max(20000,active.settings.frequency*3000)){
      gpsStatus='gap';mark('gps_interrupted');notice(t('GPS 測位が中断しました','GPS interrupted'));
    }
  }
  metrics();safeFlush();
},1000);
try{
  const stored=await sessions();
  saved=stored.filter(s=>s.state==='ended').sort((a,b)=>b.start-a.start);
  active=stored.filter(s=>s.state!=='ended').sort((a,b)=>b.start-a.start)[0]??null;
  if(active){
    active.state='paused';mark('restored');detector=stepDetector(active.settings);
    const offset=active.sensor.findLast(p=>Number.isFinite(p.steps))?.steps??0, fresh=detector;
    detector=(...params)=>{const x=fresh(...params);return {...x,steps:x.steps+offset};};
    focusSession(active);safeFlush();
    notice(t('中断したセッションを復元しました。記録を再開できます。','Interrupted session restored. You can resume recording.'));
  }
}catch(error){fail(error);}
const initial=location.hash.slice(1);
if(modes[initial])tab=initial;
render();
if(import.meta.env.PROD&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
