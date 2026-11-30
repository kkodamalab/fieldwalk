import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,createSession,sample,meters,event,stepDetector,mediaRecord,nearest} from '../src/domain.ts';
import {exportsFor,csv,segments,zip,load} from '../src/archive.js';
const start=1735000000000;
const create=(settings={})=>createSession('研究 & 観察','P1','Project',{...defaults,...settings},start);
const fix=(s,sec,lon,extra={})=>sample(s,{timestamp:start+sec*1000,coords:{latitude:0,longitude:lon,accuracy:3,...extra}});

test('new session preserves parameters without sharing mutable arrays',()=>{
  const a=create(),b=create();assert.notEqual(a.id,b.id);assert.notEqual(a.raw,b.raw);assert.equal(a.settings.frequency,1);
});
test('GPS path uses Haversine and real timestamp differences',()=>{
  const s=create();fix(s,0,0);fix(s,10,.0001);
  const p=s.route[1];
  assert.ok(Math.abs(meters(s.route[0],p)-11.12)<.02);
  assert.ok(Math.abs(p.speed-1.112)<.003);assert.equal(p.moving_time,10);
  assert.equal(s.raw[0].speed,null);assert.equal(s.raw[0].altitude,null);
});
test('valid GPS speed takes precedence over estimated speed',()=>{
  const s=create();fix(s,0,0);fix(s,5,.0001,{speed:1.8});
  assert.equal(s.route[1].speed,1.8);
});
test('raw data includes low quality points and jumps, route excludes them',()=>{
  const s=create();fix(s,0,0);fix(s,2,1);fix(s,4,.0004,{accuracy:56});fix(s,8,.00005);
  assert.equal(s.raw.length,4);assert.equal(s.route.length,2);assert.equal(s.events[0].type,'gps_jump');
});
test('stopped drift adds no distance',()=>{
  const s=create();fix(s,0,0);fix(s,4,.000004,{speed:0});
  assert.equal(s.route[1].distance,0);assert.equal(s.route[1].stopped_time,4);
});
test('repeated timestamps never add artificial readings',()=>{
  const s=create({frequency:2});fix(s,0,0);fix(s,0,0);fix(s,1,.00001);fix(s,2,.00002);
  assert.equal(s.raw.length,3);assert.equal(s.route.length,2);
});
test('pause/resume breaks route even with a short GPS outage',()=>{
  const s=create();fix(s,0,0);event(s,'pause',start+1000);event(s,'resume',start+4000);fix(s,5,.001);
  assert.equal(s.route[1].gap,true);assert.equal(s.route[1].distance,0);
});
test('long outages form separate segments and no inferred movement',()=>{
  const s=create();fix(s,0,0);fix(s,30,.001);fix(s,36,.00105);
  assert.equal(s.route[1].gap,true);assert.equal(s.events[0].type,'gps_gap');assert.equal(segments(s.route).length,2);
  assert.equal(s.route[1].distance,0);
});
test('detector counts five synthetic peaks and filters cadence over time',()=>{
  const detect=stepDetector({...defaults,filter:1,threshold:2,cadence:3});
  let result;
  for(let i=0;i<=10;i++){
    const t=i*500;result=detect(i%2?3:0,t,false);
  }
  assert.equal(result.steps,5);assert.equal(result.cadence,60);
});
test('media without location retains null, media preserves endpoints',()=>{
  const s=create();const p=mediaRecord(s,'audio',null,start,start+3000,null,{latitude:0,longitude:0},'current');
  assert.equal(p.latitude,null);assert.equal(p.end_position.longitude,0);assert.equal(p.session_id,s.id);
});
test('nearest returns closest sample and handles no readings',()=>{
  const s=create();fix(s,0,0);fix(s,5,.00001);fix(s,10,.00002);
  assert.equal(nearest(s.route,4).elapsed_time,5);assert.equal(nearest([],4),null);
});
test('exports escape strings and synchronize timestamps and elapsed seconds',()=>{
  const s=create();fix(s,0,0);fix(s,4,.00002);
  const out=exportsFor(s);
  assert.match(out['route.gpx'],/研究 &amp; 観察/);assert.match(out['route.kml'],/LineString/);
  assert.equal(JSON.parse(out['route.geojson']).features.length,1);
  assert.match(out['gps_raw.csv'],/timestamp,elapsed_time/);
  assert.match(csv([{title:'=1+2'}]),/'=1\+2/);
});
test('ZIP round trip restores binary media under a new session id',async()=>{
  const s=create();fix(s,0,0);s.media.push(mediaRecord(s,'audio',new File(['123'],'test.wav',{type:'audio/wav'}),start,start,null,null,'current'));
  const raw=await zip(s);const restored=await load(new File([raw],'test.zip'));
  assert.notEqual(restored.id,s.id);assert.equal(restored.media[0].session_id,restored.id);
  assert.equal(await restored.media[0].blob.text(),'123');assert.equal(restored.raw.length,1);
});
test('JSON imports reject demo and invalid coordinates',async()=>{
  const s=create();s.demo=true;
  await assert.rejects(load(new File([exportsFor(s)['session.json']],'test.json')),/Demo/);
  delete s.demo;fix(s,0,999);
  await assert.rejects(load(new File([exportsFor(s)['session.json']],'test.json')),/coordinates/);
});
