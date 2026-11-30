import {parse} from 'exifr';
const options={
  video:['video/mp4','video/webm;codecs=vp8,opus','video/webm'],
  audio:['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus']
};
export function capture({type,cfg,t,geo,dialog,body}) {
  return new Promise((resolve,reject)=>{
    let stream, recorder, timer, audio, blob, url, action=Date.now(), start=action, end=start, first=geo(start), last=first, source='current', result, facing='environment', opening=false, generation=0;
    const fileType={photo:'image/*',video:'video/*',audio:'audio/*'}[type];
    const title={photo:t('写真','Photo'),video:t('動画','Video'),audio:t('録音','Audio'),note:t('メモ','Note')}[type];
    const $=id=>body.querySelector('#'+id);
    body.innerHTML='<h2>'+title+'</h2><p id="capture-status" role="status" class="small muted"></p>'+
      (fileType?'<div class="bar"><button class="outline" id="capture-live">'+(type==='audio'?t('録音開始','Start microphone'):t('カメラを使う','Use camera'))+'</button>'+
      (type==='photo'?'<button class="outline" id="flip">'+t('カメラ切替','Flip camera')+'</button>':'')+
      '</div><label class="field">'+t('ファイルを選択','Select a file')+'<input type="file" id="pick-file" accept="'+fileType+'"></label>'+
      '<video id="live" autoplay playsinline muted hidden></video><div id="preview"></div><div class="bar"><button class="primary" id="take" hidden></button>'+
      '<button class="outline" id="hold-media" hidden></button><button class="outline" id="stop-media" hidden>'+t('終了','Stop')+'</button></div>':'')+
      '<form id="post-form" class="fields"><label class="field">'+t('タイトル','Title')+'<input id="post-title" maxlength="120"></label>'+
      '<label class="field">'+t('コメント','Comment')+'<textarea id="comment" '+(type==='note'?'required':'')+'></textarea></label>'+
      '<div class="form-row"><label class="field">'+t('タグ（カンマ区切り）','Tags (comma separated)')+'<input id="tags"></label>'+
      '<label class="field">'+t('カテゴリ','Category')+'<input id="category"></label></div>'+
      '<div class="bar"><button class="outline" type="button" id="dismiss">'+t('キャンセル','Cancel')+'</button>'+
      '<button class="primary" id="post-save" '+(fileType?'disabled':'')+'>'+t('保存','Save')+'</button></div></form>';
    const note=message=>$('capture-status').textContent=message;
    const stopStream=()=>{
      clearInterval(timer);
      stream?.getTracks().forEach(track=>track.stop());stream=null;
      if(audio) audio.close().catch(()=>{});audio=null;
      if($('live')){$('live').srcObject=null;$('live').hidden=true;}
    };
    function preview(file){
      if(url) URL.revokeObjectURL(url);
      blob=file;url=URL.createObjectURL(file);
      const node=document.createElement(type==='photo'?'img':type);
      node.src=url;node.alt=title;node.controls=true;node.playsInline=true;
      $('preview').replaceChildren(node);$('post-save').disabled=false;
    }
    function stamp(){
      start=Date.now();action=start;end=start;first=geo(start);last=first;source='current';
    }
    async function camera(){
      if(opening||recorder?.state==='recording'||recorder?.state==='paused')return;
      if(!navigator.mediaDevices?.getUserMedia){note(t('端末のカメラ・マイクを利用できません','Camera or microphone unavailable'));return;}
      opening=true;
      const request=++generation;
      stopStream();
      try{
        const video={facingMode:{ideal:facing},height:{ideal:type==='photo'?1600:cfg.video}};
        let acquired;
        if(type==='video'){
          try{acquired=await navigator.mediaDevices.getUserMedia({video,audio:true});}
          catch(error){
            if(!dialog.open||request!==generation)return;
            acquired=await navigator.mediaDevices.getUserMedia({video,audio:false});
            note(t('マイクを使わずに動画を記録します','Video will record without a microphone'));
          }
        }else acquired=await navigator.mediaDevices.getUserMedia(type==='audio'?{audio:true}:{video});
        if(!dialog.open||request!==generation){acquired.getTracks().forEach(track=>track.stop());return;}
        stream=acquired;
        if(type==='audio'){record();return;}
        $('live').srcObject=stream;$('live').hidden=false;
        $('take').hidden=false;$('take').textContent=type==='photo'?t('撮影する','Take photo'):t('撮影開始','Record video');
        if(type!=='video'||stream.getAudioTracks().length)note('');
      }catch(error){
        stopStream();note(t('カメラまたはマイクを利用できません。ファイルは選択できます。','Camera or microphone unavailable. You can select a file.'));
      }finally{opening=false;}
    }
    function record(){
      if(typeof MediaRecorder==='undefined'){stopStream();note(t('このブラウザは録画・録音に非対応です','Media recording unsupported'));return;}
      try{
        const supported=options[type].find(mime=>MediaRecorder.isTypeSupported(mime));
        const settings={...(supported?{mimeType:supported}:{}),...(type==='audio'?{audioBitsPerSecond:cfg.audio}:{})};
        recorder=new MediaRecorder(stream,settings);
        const chunks=[];
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        recorder.onerror=e=>{stopStream();note(e.error?.message??'MediaRecorder error');};
        recorder.onstop=()=>{
          stopStream();if(!dialog.open||!chunks.length)return;
          const mime=recorder.mimeType||chunks[0].type;
          const ext=mime.includes('mp4')?(type==='audio'?'m4a':'mp4'):mime.includes('ogg')?'ogg':'webm';
          preview(new File(chunks,type+'-'+start+'.'+ext,{type:mime}));
          $('stop-media').hidden=true;$('hold-media').hidden=true;$('pick-file').disabled=false;
          note(t('プレビュー','Preview'));
        };
        stamp();recorder.start(1000);
        $('post-save').disabled=true;$('pick-file').disabled=true;$('take').hidden=true;$('stop-media').hidden=false;
        let elapsed=0,lastTick=performance.now(),meter,data;
        if(type==='audio'){
          $('hold-media').hidden=false;$('hold-media').textContent=t('一時停止','Pause');
          try{
            const Audio=window.AudioContext??window.webkitAudioContext;
            audio=new Audio();meter=audio.createAnalyser();meter.fftSize=256;
            audio.createMediaStreamSource(stream).connect(meter);data=new Uint8Array(meter.fftSize);
          }catch{}
        }
        timer=setInterval(()=>{
          const now=performance.now();
          if(recorder.state==='recording')elapsed+=now-lastTick;
          lastTick=now;
          let level='';
          if(meter){meter.getByteTimeDomainData(data);level=' · '+Math.min(100,Math.round(Math.sqrt(data.reduce((v,b)=>v+((b-128)/128)**2,0)/data.length)*230))+'%';}
          note(t('記録時間','Recording time')+' '+Math.floor(elapsed/1000)+' s'+level);
        },150);
      }catch(error){stopStream();note(error.message);}
    }
    if(fileType){
      $('capture-live').onclick=camera;
      if($('flip'))$('flip').onclick=()=>{facing=facing==='environment'?'user':'environment';camera();};
      $('take').onclick=()=>{
        if(type==='video'){record();return;}
        const video=$('live');
        if(!video.videoWidth)return;
        stamp();
        const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;
        canvas.getContext('2d').drawImage(video,0,0);
        canvas.toBlob(file=>{
          if(!file||!dialog.open)return;
          preview(new File([file],'photo-'+start+'.jpg',{type:'image/jpeg'}));stopStream();$('take').hidden=true;
          $('capture-live').textContent=t('撮り直す','Retake');
        },'image/jpeg',cfg.photo);
      };
      $('hold-media').onclick=()=>{
        const paused=recorder.state==='paused';
        if(paused)recorder.resume();else recorder.pause();
        $('hold-media').textContent=paused?t('一時停止','Pause'):t('再開','Resume');
      };
      $('stop-media').onclick=()=>{
        end=Date.now();last=geo(end);if(recorder?.state!=='inactive')recorder.stop();
      };
      $('pick-file').onchange=async e=>{
        const file=e.target.files[0];
        if(!file)return;
        if(!file.type.startsWith(fileType.split('/')[0]+'/')||file.type==='image/svg+xml'){note(t('対応するメディア形式を選択してください','Choose a supported media format'));return;}
        generation++;stopStream();$('take').hidden=true;stamp();source='file_current';
        const stampVersion=generation;
        if(type==='photo'){
          const metadata=await parse(file,{gps:true,pick:['latitude','longitude','DateTimeOriginal','OffsetTimeOriginal']}).catch(()=>null);
          if(!dialog.open||stampVersion!==generation)return;
          if(metadata?.DateTimeOriginal instanceof Date && Number.isFinite(+metadata.DateTimeOriginal)) {
            start=+metadata.DateTimeOriginal;end=start;
          }
          if(Number.isFinite(metadata?.latitude)&&Number.isFinite(metadata?.longitude)){
            first={latitude:metadata.latitude,longitude:metadata.longitude};last=first;source='exif';
          }
        }
        preview(file);note(source==='exif'?t('EXIF の撮影位置を使用','Using EXIF capture location'):t('位置はファイル選択時の現在地です。','Location refers to file selection time.'));
      };
    }
    $('dismiss').onclick=()=>dialog.close();
    $('post-form').onsubmit=e=>{
      e.preventDefault();
      if(fileType&&!blob)return;
      if(!fileType)stamp();
      result={blob,start,end,action,first,last,source,metadata:{title:$('post-title').value.trim(),comment:$('comment').value.trim(),
        tags:$('tags').value.split(',').map(x=>x.trim()).filter(Boolean),category:$('category').value.trim()}};
      dialog.close();
    };
    dialog.addEventListener('close',()=>{
      generation++;
      if(recorder&&recorder.state!=='inactive'){recorder.onstop=null;try{recorder.stop();}catch{}}
      stopStream();if(url)URL.revokeObjectURL(url);resolve(result);
    },{once:true});
    try{dialog.showModal();}catch(error){reject(error);}
  });
}
