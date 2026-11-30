import type {Settings, Position, Session, Timed, GeoFix, GeoReading} from './contracts.ts';
export const defaults: Settings = {
  language:'ja', theme:'light', frequency:1, accuracy:35, smoothing:5, stopSpeed:0.45,
  acceleration:true, rotation:true, orientation:true, steps:true, threshold:1.2, interval:300,
  filter:0.22, cadence:15, distance:'auto', speed:'km/h', wake:true, photo:0.85, video:720,
  audio:64000, autoplay:false, tiles:true
};
export const kinds = ['photo','video','audio','note'];
export const colors = {photo:'#f27e62',video:'#946ce6',audio:'#1d997d',note:'#edac38'};
export const glyphs = {photo:'▣',video:'▶',audio:'♫',note:'≡'};
export const people = ['#087c69','#ab62c2','#d57642'];
export const clock = (at:number,start:number)=>({timestamp:new Date(at).toISOString(),elapsed_time:(at-start)/1000});
export const duration = (seconds:number)=>{
  const total=Math.floor(Math.max(0,seconds));
  return [Math.floor(total/3600),Math.floor(total/60)%60,total%60].map(n=>String(n).padStart(2,'0')).join(':');
};
export const meters = (a:Position,b:Position)=>{
  const rad=Math.PI/180;
  const h=Math.sin((b.latitude-a.latitude)*rad/2)**2+
    Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin((b.longitude-a.longitude)*rad/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
};
export function createSession(name:string, participant:string, project:string, settings:Settings, start=Date.now()):Session {
  return {id:crypto.randomUUID(),name,participant,project,start,end:null,state:'recording',
    version:'1.0',agent:globalThis.navigator?.userAgent??'',settings:{...settings},raw:[],route:[],sensor:[],events:[],media:[]};
}
export function event(s:Session,type:string,at=Date.now(),details:Record<string,unknown>={}) {
  s.events.push({...clock(at,s.start),type,...details});
}
export function sample(s:Session,pos:GeoReading) {
  const c=pos.coords, at=pos.timestamp;
  const p={...clock(at,s.start),latitude:c.latitude,longitude:c.longitude,altitude:c.altitude??null,
    accuracy:c.accuracy??null,altitude_accuracy:c.altitudeAccuracy??null,heading:c.heading??null,speed:c.speed??null};
  const previous=s.raw.at(-1);
  if (at<s.start || previous && at<=Date.parse(previous.timestamp)) return;
  s.raw.push(p);
  const last=s.route.at(-1), cfg=s.settings;
  if (!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude)||p.accuracy===null || !Number.isFinite(p.accuracy) || p.accuracy>cfg.accuracy || (last && p.elapsed_time-last.elapsed_time<cfg.frequency)) return;
  const dt=last ? p.elapsed_time-last.elapsed_time : 0;
  const boundary=s.events.findLast(e=>['resume','visible','gps_interrupted','gps_error'].includes(e.type));
  const gap=!!last && (dt>Math.max(20,cfg.frequency*3) || (boundary?.elapsed_time??-1)>last.elapsed_time);
  let distance=last&&!gap ? meters(last,p) : 0;
  if (dt && distance/dt>15) {event(s,'gps_jump',at);return;}
  if (distance<Math.max(2,Math.min(p.accuracy,last?.accuracy??p.accuracy)*0.5)) distance=0;
  const estimated=last&&!gap ? (distance===0 ? 0 : distance/dt) : null;
  const instant=!gap && p.speed!==null && p.speed>=0 ? p.speed : estimated;
  const window=[];
  if (instant!==null) {
    window.push(instant);
    if (!gap) for (let i=s.route.length-1;i>=0;i--) {
      const q=s.route[i];
      if (p.elapsed_time-q.elapsed_time>cfg.smoothing) break;
      if (q.instant_speed!==null) window.push(q.instant_speed);
      if (q.gap) break;
    }
  }
  const speed=window.length ? window.reduce((a,b)=>a+b,0)/window.length : null;
  const moving=instant!==null && instant>=cfg.stopSpeed;
  if (!moving && instant!==null) distance=0;
  if (gap&&last) event(s,'gps_gap',at,{from:last.elapsed_time});
  if (last && !gap && moving!==last.moving) event(s,moving?'moving':'stopped',at);
  s.route.push({...p,speed,instant_speed:instant,distance:(last?.distance??0)+distance,gap,moving,
    moving_time:(last?.moving_time??0)+(last&&!gap&&moving?dt:0),
    stopped_time:(last?.stopped_time??0)+(last&&!gap&&!moving?dt:0)});
}
export function stepDetector(cfg:Settings) {
  let gravity:number|undefined, smooth=0, previous=0, rising=false, last=-Infinity, lastInput:number|undefined;
  let steps=0, peaks:number[]=[];
  return (magnitude:number, at:number, includesGravity=true)=>{
    if (lastInput!==undefined && at-lastInput>2000) {gravity=undefined;smooth=0;previous=0;rising=false;}
    const alpha=lastInput===undefined?.1:1-Math.exp(-Math.max(0,at-lastInput)/700);
    lastInput=at;
    gravity=gravity===undefined?magnitude:gravity+(magnitude-gravity)*alpha;
    const signal=includesGravity?magnitude-gravity:magnitude;
    smooth+=cfg.filter*(signal-smooth);
    if (rising && smooth<previous && previous>=cfg.threshold && at-last>=cfg.interval) {
      peaks.push(at);steps++;last=at;
    }
    rising=smooth>previous;previous=smooth;
    peaks=peaks.filter(t=>t>at-cfg.cadence*1000);
    return {steps,cadence:peaks.length*60/cfg.cadence,magnitude};
  };
}
export function nearest<T extends Timed>(rows:T[],seconds:number) {
  if (!rows.length) return null;
  let low=0,high=rows.length-1;
  while(low<high) {
    const mid=(low+high)>>1;
    if(rows[mid].elapsed_time<seconds) low=mid+1; else high=mid;
  }
  const prev=rows[low-1];
  return prev && seconds-prev.elapsed_time<rows[low].elapsed_time-seconds?prev:rows[low];
}
export function position(p:GeoFix|null|undefined) {
  return p ? {latitude:p.latitude,longitude:p.longitude,gps_accuracy:p.accuracy??p.gps_accuracy??null} :
    {latitude:null,longitude:null,gps_accuracy:null};
}
export function mediaRecord(s:Session,type:string,blob:File|null,start:number,end:number,first:GeoFix|null|undefined,last:GeoFix|null|undefined,source:string) {
  return {media_id:crypto.randomUUID(),session_id:s.id,participant_id:s.participant,media_type:type,
    file_name:blob?.name??'',mime_type:blob?.type??'',start_timestamp:new Date(start).toISOString(),
    end_timestamp:new Date(end).toISOString(),elapsed_time:(start-s.start)/1000,
    ...position(first),end_position:position(last),location_source:first?source:'unavailable',
    title:'',comment:'',tags:[],category:'',storage_url:null,upload_status:'local',blob};
}
