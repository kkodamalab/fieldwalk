const encoder=new TextEncoder(), decoder=new TextDecoder();
const xml=value=>String(value).replace(/[<>&"']/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[x]));
const clean=p=>Object.fromEntries(Object.entries(p).filter(([key])=>key!=='blob'));
export function csv(rows) {
  const keys=[...new Set(rows.flatMap(row=>Object.keys(row)))];
  const cell=value=>{
    let text=value==null?'':typeof value==='object'?JSON.stringify(value):String(value);
    if(typeof value==='string'&&/^[=+\-@\t\r]/.test(text)) text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  };
  return [keys.join(','),...rows.map(row=>keys.map(k=>cell(row[k])).join(','))].join('\r\n');
}
export function segments(route){
  const result=[];
  for(const item of route) {
    if(!result.length||item.gap) result.push([]);
    result.at(-1).push(item);
  }
  return result;
}
export function summarize(s) {
  const last=s.route.at(-1);
  const distance=last?.distance??0,moving=last?.moving_time??0;
  return {distance_m:distance,moving_s:moving,stopped_s:last?.stopped_time??0,
    avg_m_s:moving?distance/moving:null,max_m_s:s.route.reduce((max,p)=>p.speed==null?max:Math.max(max??0,p.speed),null),
    steps:s.sensor.findLast(p=>Number.isFinite(p.steps))?.steps??null,posts:s.media.length,algorithm:s.version};
}
export function exportsFor(s) {
  const paths=segments(s.route),summary=summarize(s);
  return {
    'session.json':JSON.stringify({...s,summary,media:s.media.map(clean)}),
    'gps_raw.csv':csv(s.raw),'gps_processed.csv':csv(s.route),'sensor.csv':csv(s.sensor),'events.csv':csv(s.events),
    'media.csv':csv(s.media.map(clean)),'summary.csv':csv([summary]),
    'route.gpx':'<?xml version="1.0"?><gpx version="1.1" creator="Fieldwalk" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>'+xml(s.name)+'</name>'+paths.map(path=>'<trkseg>'+path.map(p=>'<trkpt lat="'+p.latitude+'" lon="'+p.longitude+'"><time>'+xml(p.timestamp)+'</time></trkpt>').join('')+'</trkseg>').join('')+'</trk></gpx>',
    'route.kml':'<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>'+xml(s.name)+'</name>'+paths.filter(p=>p.length>1).map(path=>'<Placemark><LineString><coordinates>'+path.map(p=>p.longitude+','+p.latitude).join(' ')+'</coordinates></LineString></Placemark>').join('')+s.media.filter(p=>p.latitude!==null).map(p=>'<Placemark><name>'+xml(p.title)+'</name><Point><coordinates>'+p.longitude+','+p.latitude+'</coordinates></Point></Placemark>').join('')+'</Document></kml>',
    'route.geojson':JSON.stringify({type:'FeatureCollection',features:[
      ...paths.filter(p=>p.length>1).map(path=>({type:'Feature',properties:{session:s.id},geometry:{type:'LineString',coordinates:path.map(p=>[p.longitude,p.latitude])}})),
      ...s.media.filter(p=>p.latitude!==null).map(p=>({type:'Feature',properties:clean(p),geometry:{type:'Point',coordinates:[p.longitude,p.latitude]}}))
    ]})
  };
}
function crc32(data) {
  let crc=-1;
  for(const byte of data){
    crc^=byte;
    for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return (crc^-1)>>>0;
}
function header(size,words,shorts) {
  const bytes=new Uint8Array(size), view=new DataView(bytes.buffer);
  for(const [i,v] of words) view.setUint32(i,v,true);
  for(const [i,v] of shorts) view.setUint16(i,v,true);
  return bytes;
}
const places={photo:'photos',video:'videos',audio:'audio',note:'notes'};
export function mediaPath(post) {
  return places[post.media_type]+'/'+post.media_id+'-'+(post.file_name||'note.txt').replace(/[^\p{L}\p{N}._-]/gu,'_');
}
export async function zip(s) {
  const files=Object.entries(exportsFor(s));
  for(const post of s.media) if(post.blob||post.media_type==='note') files.push([mediaPath(post),post.blob??post.comment]);
  const body=[],central=[];
  let offset=0,length=0;
  for(const [key,file] of files) {
    const name=encoder.encode(key);
    const data=typeof file==='string'?encoder.encode(file):new Uint8Array(await file.arrayBuffer());
    const crc=crc32(data);
    body.push(header(30,[[0,0x04034b50],[14,crc],[18,data.length],[22,data.length]],[[4,20],[6,2048],[26,name.length]]),name,data);
    central.push(header(46,[[0,0x02014b50],[16,crc],[20,data.length],[24,data.length],[42,offset]],[[4,20],[6,20],[8,2048],[28,name.length]]),name);
    offset+=30+name.length+data.length;length+=46+name.length;
  }
  return new Blob([...body,...central,header(22,[[0,0x06054b50],[12,length],[16,offset]],[[8,files.length],[10,files.length]])],{type:'application/zip'});
}
export async function load(file) {
  let data, files=new Map();
  if(file.name.toLowerCase().endsWith('.zip')) {
    const bytes=new Uint8Array(await file.arrayBuffer()), view=new DataView(bytes.buffer);
    let offset=0;
    while(offset+30<=bytes.length&&view.getUint32(offset,true)===0x04034b50) {
      const size=view.getUint32(offset+18,true), n=view.getUint16(offset+26,true), extra=view.getUint16(offset+28,true);
      const begin=offset+30+n+extra;
      if(view.getUint16(offset+8,true)!==0||begin+size>bytes.length) throw Error('Unsupported ZIP');
      const payload=bytes.subarray(begin,begin+size);
      if(crc32(payload)!==view.getUint32(offset+14,true)) throw Error('Corrupt ZIP');
      files.set(decoder.decode(bytes.subarray(offset+30,offset+30+n)),payload);
      offset=begin+size;
    }
    data=JSON.parse(decoder.decode(files.get('session.json')));
  } else data=JSON.parse(await file.text());
  if(!data||typeof data.name!=='string'||!Number.isFinite(data.start)||!['route','raw','sensor','media','events'].every(k=>Array.isArray(data[k]))) throw Error('Invalid session');
  if(data.demo) throw Error('Demo data stays separate');
  for(const p of data.media){
    if(!p||!Object.hasOwn(places,p.media_type)||typeof p.media_id!=='string'||typeof p.file_name!=='string'||
      typeof p.start_timestamp!=='string'||!Array.isArray(p.tags)||!p.tags.every(tag=>typeof tag==='string'))throw Error('Invalid media');
  }
  for(const p of [...data.raw,...data.route,...data.media]) {
    if(!p||!Number.isFinite(p.elapsed_time)||!(p.latitude===null||Math.abs(p.latitude)<=90&&typeof p.latitude==='number')||
       !(p.longitude===null||Math.abs(p.longitude)<=180&&typeof p.longitude==='number')) throw Error('Invalid coordinates');
  }
  if(!data.events.every(e=>e&&typeof e.type==='string'&&Number.isFinite(e.elapsed_time))||
    !data.sensor.every(e=>e&&Number.isFinite(e.elapsed_time)))throw Error('Invalid time series');
  const id=crypto.randomUUID();
  return {...data,id,state:'ended',end:data.end??Date.now(),media:data.media.map(p=>{
    const payload=files.get(mediaPath(p));
    return {...p,session_id:id,storage_url:null,upload_status:'local',blob:payload?new File([payload],p.file_name,{type:/^(image\/(?!svg)|audio\/|video\/)/i.test(p.mime_type)?p.mime_type:'application/octet-stream'}):null};
  })};
}
export function download(name,content,type='text/plain'){
  const url=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
