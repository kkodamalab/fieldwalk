import {createSession,defaults,event,mediaRecord,sample,clock} from './domain.ts';
const stops=[8,17,24];
const names=['中央公園フィールドワーク','街路と緑地の観察','歩行環境の比較'];
const titles=['公園入口','並木道','広場の観察','遊歩道','街角の緑','歩行区間 A','歩行区間 B','交差点の環境音','公園の環境音','広場の環境音','スタート前のメモ','休憩時の観察','調査のまとめ'];
const waypoints=[[35.6872,139.6945],[35.6885,139.6952],[35.6881,139.6972],[35.6895,139.6967],[35.6902,139.6982],[35.6913,139.6974],[35.6919,139.6948],[35.6906,139.6943],[35.6908,139.6928],[35.6894,139.6921]];
export function makeDemos(){
  const start=Date.parse('2026-10-18T00:30:00Z');
  return names.map((name,index)=>{
    const s=createSession(name,['A01','B02','C03'][index],'新宿まち歩き調査',defaults,start+index*120000);
    s.id='demo-'+index;s.demo=true;
    let accumulated=0;
    for(let t=0;t<=1800;t+=3){
      const stopped=stops.some(min=>t>=min*60&&t<min*60+75);
      if(!stopped) accumulated+=3;
      if(t>=1080&&t<1110) continue;
      const travel=Math.min(8.999,accumulated/175), i=Math.floor(travel), f=travel-i;
      const a=waypoints[i],b=waypoints[i+1], at=s.start+t*1000;
      sample(s,{timestamp:at,coords:{latitude:a[0]+(b[0]-a[0])*f+index*.00029,longitude:a[1]+(b[1]-a[1])*f+index*.00031,
        accuracy:5+2*Math.sin(t/40),speed:stopped?0:1.1+.28*Math.sin(t/32)}});
    }
    let steps=0;
    for(let t=0;t<=1800;t+=0.25) {
      const stopped=stops.some(min=>t>=min*60&&t<min*60+75);
      if(!stopped&&Math.round(t*4)%2===0) steps++;
      const wave=stopped?0:Math.sin(t*11.8);
      s.sensor.push({...clock(s.start+t*1000,s.start),acceleration_x:wave*.7,acceleration_y:Math.cos(t*9)*wave*.3,
        acceleration_z:wave*1.6,rotation_rate_alpha:wave*10,rotation_rate_beta:wave*5,rotation_rate_gamma:wave*7,
        orientation_alpha:92+Math.sin(t/70)*14,orientation_beta:17+wave*3,orientation_gamma:wave*8,
        magnitude:9.8+wave*1.6,steps,cadence:stopped?0:120,sample_hz:4});
    }
    const kindList=['photo','photo','photo','photo','photo','video','video','audio','audio','audio','note','note','note'];
    const times=[170,360,650,1000,1480,450,1300,240,780,1560,65,960,1730];
    for(const [i,type] of kindList.entries()){
      if(index!==0&&i%3!==index-1) continue;
      const elapsed=times[i]+index*14;
      const at=s.start+elapsed*1000,p=s.route.find(p=>p.elapsed_time>=elapsed);
      const timed=type==='video'||type==='audio', end=timed?at+12000:at;
      const post=mediaRecord(s,type,null,at,end,p,timed?s.route.find(p=>p.elapsed_time>=elapsed+12):p,'synthetic');
      post.title=titles[i];post.comment='デモ用の架空の観察記録 / Synthetic field note';post.tags=['demo'];
      if(type!=='note') post.asset='assets/demo-'+type+(type==='photo'?'-'+i+'.jpg':type==='video'?'-'+(i-5)+'.mp4':'-'+(i-7)+'.wav');
      post.media_id=s.id+'-'+i;
      s.media.push(post);
      event(s,type+'_start',at,{media_id:post.media_id});
      if(timed) event(s,type+'_end',end,{media_id:post.media_id});
    }
    s.end=s.start+1800000;s.state='ended';return s;
  });
}
