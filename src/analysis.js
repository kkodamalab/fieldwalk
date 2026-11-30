import {duration,nearest,colors} from './domain.ts';
import {download} from './archive.js';
const traces=[
  ['速度','Speed','m/s','route',['speed']],['累積距離','Cumulative distance','m','route',['distance']],
  ['推定歩数','Estimated steps','steps','sensor',['steps']],['ケイデンス','Cadence','steps/min','sensor',['cadence']],
  ['3軸加速度','Acceleration','m/s²','sensor',['acceleration_x','acceleration_y','acceleration_z']],
  ['加速度合成値','Acceleration magnitude','m/s²','sensor',['magnitude']],
  ['3軸角速度','Rotation','°/s','sensor',['rotation_rate_alpha','rotation_rate_beta','rotation_rate_gamma']],
  ['端末姿勢','Orientation','°','sensor',['orientation_alpha','orientation_beta','orientation_gamma']],
  ['測位精度','GPS accuracy','m','raw',['accuracy']]
];
const lines=['#24886d','#b77245','#8759c3'];
export function analysis({panel,below,s,collection,cfg,t,esc,kind,select,sync,show,exportData}) {
  const chooser='<section class="card"><label class="field">'+t('セッション','Session')+
    '<select id="analysisSession"><option value="">'+t('セッションを選択','Choose a session')+'</option>'+
    collection.map(q=>'<option value="'+q.id+'" '+(s?.id===q.id?'selected':'')+'>'+esc(q.name)+'</option>').join('')+'</select></label></section>';
  panel.innerHTML=chooser;
  panel.querySelector('select').onchange=e=>select(e.target.value);
  if(!s){below.innerHTML='<section class="card">'+t('保存済みセッションまたはデモを選んでください。','Choose a saved session or try the demo.')+'</section>';return {dispose(){}};}
  const max=Math.max(1,((s.end??Date.now())-s.start)/1000);
  let time=0,frame=null,previous,zoom=1,offset=0;
  const ordered=[...s.events].sort((a,b)=>a.elapsed_time-b.elapsed_time);
  const posts=new Map(s.media.map(p=>[p.media_id,p]));
  const label=e=>{
    const p=posts.get(e.media_id);
    if(p)return (p.title||kind(p.media_type))+' · '+(e.type.endsWith('_end')?t('終了','End'):t('記録','Capture'));
    const names={moving:t('移動開始','Movement started'),stopped:t('停止','Stopped'),pause:t('一時停止','Paused'),resume:t('再開','Resumed'),
      gps_gap:t('GPS 測位欠損','GPS gap'),sensor_gap:t('センサー欠損','Sensor gap'),
      hidden:t('画面非表示','Screen hidden'),visible:t('画面復帰','Screen visible'),start:t('記録開始','Started'),end:t('記録終了','Finished')};
    return names[e.type]??e.type;
  };
  panel.insertAdjacentHTML('beforeend','<section class="card"><h2>'+t('行動リプレイ','Replay')+'</h2><div class="bar"><button class="primary" id="play">PLAY</button><button class="outline" id="hold">PAUSE</button><button class="outline" id="stop">STOP</button></div>'+
    '<label class="field">'+t('再生位置','Position')+'<input id="seek" class="seek" type="range" min="0" step=".25" max="'+max+'" value="0"></label>'+
    '<label class="field">'+t('再生速度','Playback rate')+'<select id="rate">'+[.5,1,2,5,10].map(r=>'<option value="'+r+'" '+(r===1?'selected':'')+'>'+r+'×</option>').join('')+'</select></label><p id="readout" class="readout"></p><button class="outline full" id="atEvent" hidden></button></section>'+
    '<section class="card"><h2>'+t('データ出力','Export')+'</h2><div class="bar">'+['csv','json','gpx','kml','geojson','zip'].map(k=>'<button class="outline" data-format="'+k+'">'+k.toUpperCase()+'</button>').join('')+'</div></section>');
  below.innerHTML='<section class="card"><h2>'+t('イベントタイムライン','Event timeline')+'</h2><div class="list timeline">'+
    ordered.map((e,i)=>'<button class="outline row" data-event="'+i+'"><span>'+esc(label(e))+'</span><small>'+duration(e.elapsed_time)+'</small></button>').join('')+'</div></section>'+
    '<section class="card"><h2>'+t('時系列グラフ','Time series')+'</h2><div class="bar"><button class="outline" id="zoomOut">'+t('縮小','Zoom out')+'</button><button class="outline" id="zoomIn">'+t('拡大','Zoom in')+'</button></div>'+
    '<label class="field">'+t('表示範囲','Chart window')+'<input id="pan" class="seek" type="range" min="0" max="0" step="1" value="0"></label><div class="check-list">'+
    traces.map(([ja,en],i)=>'<label><input type="checkbox" data-trace="'+i+'" '+(i<3?'checked':'')+'>'+t(ja,en)+'</label>').join('')+'</div>'+
    traces.map(([ja,en,unit,,keys],i)=>'<div id="trace-'+i+'" '+(i<3?'':'hidden')+'><div class="chart-head"><strong>'+t(ja,en)+' ('+unit+')</strong><button class="outline" data-png="'+i+'">PNG</button></div>'+
    '<canvas class="plot" width="920" height="170" aria-label="'+t(ja,en)+'"></canvas>'+(keys.length>1?'<div class="legend">'+keys.map((key,j)=>'<span><i style="background:'+lines[j]+'"></i>'+key.split('_').at(-1)+'</span>').join('')+'</div>':'')+'</div>').join('')+'</section>';
  const $=id=>document.getElementById(id);
  const canvases=[...below.querySelectorAll('canvas')];
  function plot(canvas,i){
    if(canvas.parentElement.hidden)return;
    const [, , ,source,keys]=traces[i], ctx=canvas.getContext('2d');
    const w=canvas.width,h=canvas.height,left=58,right=w-17,top=13,bottom=h-26;
    const window=max/zoom,end=offset+window;
    const rows=s[source].filter(p=>p.elapsed_time>=offset&&p.elapsed_time<=end);
    let lo=Infinity,hi=-Infinity;
    for(const row of rows)for(const k of keys){
      if(Number.isFinite(row[k])){lo=Math.min(lo,row[k]);hi=Math.max(hi,row[k]);}
    }
    ctx.fillStyle=cfg.theme==='dark'?'#172420':'#f3f5ef';ctx.fillRect(0,0,w,h);
    ctx.font='13px system-ui';ctx.strokeStyle='#8ea49c70';ctx.fillStyle=cfg.theme==='dark'?'#b1c7ba':'#50645b';ctx.lineWidth=1;
    const x=value=>left+(value-offset)/window*(right-left);
    if(!Number.isFinite(lo)){ctx.fillText(t('計測値なし','No samples'),left,40);return;}
    if(lo===hi){lo-=1;hi+=1;}
    const y=value=>bottom-(value-lo)/(hi-lo)*(bottom-top);
    for(let j=0;j<=4;j++){
      const gy=top+j*(bottom-top)/4,gx=left+j*(right-left)/4;
      ctx.beginPath();ctx.moveTo(left,gy);ctx.lineTo(right,gy);ctx.stroke();
      ctx.fillText((hi-j*(hi-lo)/4).toFixed(1),5,gy+4);
      ctx.fillText(duration(offset+j*window/4).slice(3),gx-14,h-8);
    }
    keys.forEach((key,k)=>{
      ctx.strokeStyle=lines[k];ctx.lineWidth=2;ctx.beginPath();
      let started=false,last;
      for(const row of rows){
        if(!Number.isFinite(row[key])){started=false;continue;}
        if(!started||row.gap||last!==undefined&&row.elapsed_time-last>20)ctx.moveTo(x(row.elapsed_time),y(row[key]));
        else ctx.lineTo(x(row.elapsed_time),y(row[key]));
        started=true;last=row.elapsed_time;
      }
      ctx.stroke();
    });
    if(time>=offset&&time<=end){
      ctx.strokeStyle='#df6c4d';ctx.beginPath();ctx.moveTo(x(time),top);ctx.lineTo(x(time),bottom);ctx.stroke();
    }
  }
  const redraw=()=>canvases.forEach(plot);
  function update(next,cross=false){
    const before=time;time=Math.max(0,Math.min(max,next));$('seek').value=time;
    const p=nearest(s.route,time), sensor=nearest(s.sensor,time);
    const gap=s.route.findIndex((row,i)=>row.gap&&time> s.route[i-1]?.elapsed_time&&time<row.elapsed_time)!==-1;
    sync(gap?null:p);
    $('readout').textContent=duration(time)+' · '+(gap||p?.speed==null?'—':(p.speed*(cfg.speed==='km/h'?3.6:1)).toFixed(1)+' '+cfg.speed)+
      ' · '+Math.round(p?.distance??0)+' m · '+(sensor?.steps??'—')+' '+t('歩','steps');
    const recent=ordered.findLast(e=>posts.has(e.media_id)&&e.elapsed_time<=time&&(cross?e.elapsed_time>before:time-e.elapsed_time<8));
    if(recent){
      const post=posts.get(recent.media_id), control=$('atEvent');
      control.textContent=label(recent);control.hidden=false;control.onclick=()=>show(post);control.style.borderColor=colors[post.media_type];
      if(cross&&cfg.autoplay&&['audio','video'].includes(post.media_type)&&recent.type.endsWith('_start')){
        pause();show(post);document.querySelector('dialog audio,dialog video')?.play().catch(()=>{});
      }
    }else if(!cross||time-before<0)$('atEvent').hidden=true;
    redraw();
  }
  function pause(){if(frame!==null)cancelAnimationFrame(frame);frame=null;previous=undefined;}
  function tick(at){
    frame=requestAnimationFrame(tick);
    if(previous===undefined){previous=at;return;}
    if(at-previous<65)return;
    const elapsed=Math.min(1000,at-previous);
    previous=at;
    update(time+elapsed/1000*Number($('rate').value),true);
    if(time>=max)pause();
  }
  $('play').onclick=()=>{if(frame!==null)return;if(time>=max)update(0);frame=requestAnimationFrame(tick);};
  $('hold').onclick=pause;
  $('stop').onclick=()=>{pause();update(0);};
  $('seek').oninput=e=>update(Number(e.target.value));
  function resize(newZoom){
    zoom=Math.min(32,Math.max(1,newZoom));const maxOffset=max-max/zoom;
    offset=Math.max(0,Math.min(maxOffset,time-max/zoom/2));$('pan').max=maxOffset;$('pan').value=offset;redraw();
  }
  $('zoomIn').onclick=()=>resize(zoom*2);$('zoomOut').onclick=()=>resize(zoom/2);
  $('pan').oninput=e=>{offset=Number(e.target.value);redraw();};
  for(const canvas of canvases)canvas.onclick=e=>{const rect=canvas.getBoundingClientRect();update(offset+(e.clientX-rect.left)/rect.width*max/zoom);};
  for(const el of below.querySelectorAll('[data-trace]'))el.onchange=()=>{$('trace-'+el.dataset.trace).hidden=!el.checked;redraw();};
  for(const el of below.querySelectorAll('[data-event]'))el.onclick=()=>{
    const e=ordered[el.dataset.event];pause();update(e.elapsed_time);if(posts.has(e.media_id))show(posts.get(e.media_id));
  };
  for(const el of below.querySelectorAll('[data-png]'))el.onclick=()=>canvases[el.dataset.png].toBlob(blob=>{if(blob)download('fieldwalk-'+el.dataset.png+'.png',blob);});
  for(const el of panel.querySelectorAll('[data-format]'))el.onclick=()=>exportData(s,el.dataset.format);
  update(0);
  return {dispose:pause};
}
