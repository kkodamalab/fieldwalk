import * as drive from './drive.js';
import * as shared from './shared.js';
let config={client:'',root:'root',url:'',key:''}, uploaded={};
try{Object.assign(config,JSON.parse(localStorage.getItem('fieldwalk-cloud')??'{}'));
  uploaded=JSON.parse(localStorage.getItem('fieldwalk-uploads')??'{}');}catch{}
let autoBusy=false, driveBusy=false;
const driveKey=s=>config.client+'|'+config.root+'|'+s.id;
export async function automatic(s){
  if(!config.auto||!drive.token||!navigator.onLine||autoBusy||driveBusy)return;
  autoBusy=true;
  try{
    for(const item of s().filter(item=>!item.demo&&!uploaded[driveKey(item)])){
      await uploadDrive(item,()=>{});
    }
  }finally{autoBusy=false;}
}
async function uploadDrive(item,progress){
  if(driveBusy)throw Error('Upload already running');
  driveBusy=true;
  const key=driveKey(item),root=config.root||'root';
  try{
    const result=await drive.upload(item,root,progress);
    uploaded[key]=result.id;localStorage.setItem('fieldwalk-uploads',JSON.stringify(uploaded));
    return result;
  }finally{driveBusy=false;}
}
export function cloud({host,t,esc,getSessions,notice,showShared}) {
  const sessionOptions=()=>getSessions().map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('');
  const button=(id,text)=>'<button class="outline" type="button" id="'+id+'">'+text+'</button>';
  const field=(label,id,opts='')=>'<label class="field">'+label+'<input id="'+id+'" '+opts+'></label>';
  const select=(id,label,options)=>'<label class="field">'+label+'<select id="'+id+'">'+options+'</select></label>';
  const $=id=>host.querySelector('#'+id);
  const write=()=>{
    Object.assign(config,{client:$('driveClient').value.trim(),root:$('driveRoot').value.trim()||'root',
      auto:$('autoDrive').checked,url:$('supabaseUrl').value.trim(),key:$('supabaseKey').value.trim()});
    localStorage.setItem('fieldwalk-cloud',JSON.stringify(config));
  };
  function handle(id,fn){
    $(id).onclick=async()=>{
      try{await fn();}
      catch(error){notice(error.message);if($('driveStatus'))$('driveStatus').textContent=drive.token?t('接続中','Connected'):t('未接続 · LOCAL','Disconnected · LOCAL');}
    };
  }
  let selected='';
  function render(){
    const options=sessionOptions();
    host.innerHTML='<h2>'+t('クラウド保存と共有','Cloud storage & sharing')+'</h2><h3>Google Drive</h3><p class="small muted" id="driveStatus">'+
      (drive.token?t('接続中','Connected'):t('未接続 · LOCAL','Disconnected · LOCAL'))+'</p><div class="fields">'+
      field('OAuth Client ID','driveClient','value="'+esc(config.client)+'" placeholder="…apps.googleusercontent.com"')+
      field(t('保存先フォルダ ID（初期値 root）','Destination folder ID (default root)'),'driveRoot','value="'+esc(config.root)+'"')+
      '<label><input id="autoDrive" type="checkbox" '+(config.auto?'checked':'')+'> '+t('接続時に自動アップロード','Auto-upload while connected')+'</label></div>'+
      '<div class="bar">'+button('driveLogin',t('Google に接続','Connect Google'))+button('driveLogout',t('接続解除','Disconnect'))+'</div>'+
      (options?select('driveSession',t('保存済みセッション','Saved session'),options)+'<p class="small muted" id="pendingDrive"></p><p id="progress" role="status"></p><div class="bar">'+
      button('upload',t('アップロード／再試行','Upload / retry'))+button('openDrive',t('Drive で開く','Open in Drive'))+'</div><div class="bar">'+
      button('shareDrive',t('共有する','Share'))+button('unshareDrive',t('共有を解除','Revoke share'))+button('trashDrive',t('Drive のコピーを削除','Delete Drive copy'))+'</div>':'')+
      '<details><summary>'+t('Google Cloud の設定','Google Cloud setup')+'</summary><ol><li>'+t('Google Cloud Console で Drive API を有効化','Enable Drive API in Google Cloud Console')+
      '</li><li>'+t('OAuth 同意画面を設定し、テスト利用者を追加','Configure OAuth consent and add test users')+'</li><li>'+
      t('ウェブアプリのクライアントを作成し、承認済み JavaScript 生成元に次の値を追加','Create a web client and add this authorized JavaScript origin')+' <code>'+esc(location.origin)+'</code></li></ol></details><hr>'+
      '<h3>'+t('共同プロジェクト','Shared project')+'</h3><p class="small muted">'+(shared.sharedUser()?esc(shared.sharedUser().email):t('未接続 · LOCAL','Disconnected · LOCAL'))+'</p><div class="fields">'+
      field('Supabase URL','supabaseUrl','type="url" value="'+esc(config.url)+'" placeholder="https://….supabase.co"')+
      field(t('公開可能キー','Publishable key'),'supabaseKey','value="'+esc(config.key)+'" placeholder="sb_publishable_…"')+
      field(t('メール','Email'),'email','type="email" autocomplete="username"')+field(t('パスワード','Password'),'password','type="password" autocomplete="current-password"')+'</div>'+
      '<div class="bar">'+button('login',t('ログイン','Sign in'))+button('signup',t('アカウント登録','Sign up'))+button('logout',t('ログアウト','Sign out'))+'</div>'+
      '<details><summary>'+t('Supabase の設定','Supabase setup')+'</summary><p>'+t('Supabase でプロジェクトを作成し、SQL Editor で supabase/schema.sql を実行します。Auth の Email を有効にして、URL と公開可能キーを入力します。',
        'Create a project in Supabase, run supabase/schema.sql in SQL Editor, enable Email auth and enter your URL and publishable key.')+'</p></details>'+
      '<div id="projectControls"></div>';
    for(const id of ['driveClient','driveRoot','autoDrive','supabaseUrl','supabaseKey'])$(id).onchange=write;
    if(config.client)drive.preload().catch(()=>{});
    handle('driveLogin',async()=>{
      write();if(!config.client.endsWith('.apps.googleusercontent.com'))throw Error(t('OAuth Client ID を入力してください','Enter an OAuth Client ID'));
      await drive.signIn(config.client);render();
    });
    handle('driveLogout',async()=>{await drive.signOut();render();});
    const chosen=()=>getSessions().find(s=>s.id===$('driveSession')?.value);
    if(options){
      $('pendingDrive').textContent=t('未アップロード','Pending uploads')+' · '+(getSessions().filter(s=>!uploaded[driveKey(s)]).map(s=>s.name).join(', ')||'0');
      handle('upload',async()=>{
        write();const s=chosen();
        $('progress').textContent=t('アップロード中…','Uploading…');
        try{await uploadDrive(s,(n,total)=>{$('progress').textContent=n+' / '+total;});render();}
        catch(error){$('progress').textContent=t('中断。再試行できます。','Interrupted. Retry is available.');throw error;}
      });
      const folder=async()=>{
        write();const result=await drive.locateDrive(chosen(),config.root);
        if(!result)throw Error(t('アップロード済みフォルダがありません','No uploaded folder'));return result;
      };
      handle('openDrive',async()=>{
        const dest=await folder(), link=document.createElement('a');
        link.href='https://drive.google.com/drive/folders/'+encodeURIComponent(dest.id);link.target='_blank';link.rel='noopener';link.textContent=t('フォルダを開く','Open folder');
        $('progress').replaceChildren(link);
      });
      handle('shareDrive',async()=>{
        if(config.root!=='root'&&!confirm(t('保存先の継承権限を確認済みですか？','Have you checked inherited folder permissions?')))return;
        const email=prompt(t('閲覧を許可するメールアドレス','Email address to grant read access'));
        if(email){await drive.shareDrive((await folder()).id,email.trim());notice(t('共有しました','Sharing granted'));}
      });
      handle('unshareDrive',async()=>{
        const dest=await folder(), data=await drive.drivePermissions(dest.id);
        const candidates=data.permissions.filter(p=>p.role!=='owner'&&p.type==='user');
        const key=prompt(candidates.map((p,i)=>(i+1)+'. '+p.emailAddress).join('\n'));
        if(candidates[Number(key)-1])await drive.unshareDrive(dest.id,candidates[Number(key)-1].id);
      });
      handle('trashDrive',async()=>{
        if(!confirm(t('Drive にあるコピーをゴミ箱に移動しますか？','Move the Drive copy to trash?')))return;
        const s=chosen();await drive.trashDrive((await folder()).id);delete uploaded[driveKey(s)];
        localStorage.setItem('fieldwalk-uploads',JSON.stringify(uploaded));render();
      });
    }
    const auth=async signup=>{
      write();const email=$('email').value.trim(),password=$('password').value;$('password').value='';
      if(!email||!password)throw Error(t('メールとパスワードを入力してください','Enter email and password'));
      const logged=await shared.loginShared(config,email,password,signup);
      if(!logged)notice(t('確認メールを開いてからログインしてください','Confirm your email, then sign in'));
      render();
    };
    handle('login',()=>auth(false));handle('signup',()=>auth(true));handle('logout',()=>{shared.logoutShared();showShared?.([]);render();});
    if(shared.sharedUser())projectControls().catch(error=>notice(error.message));
  }
  async function projectControls(){
    const region=$('projectControls'), rows=await shared.projects(config);
    const invite=new URL(location.href).searchParams.get('join');
    region.innerHTML='<div class="bar">'+button('newProject',t('新規プロジェクト','New project'))+button('joinProject',t('参加を申請','Request membership'))+'</div>'+
      (rows.length?select('pickProject',t('プロジェクト','Project'),rows.map(p=>'<option value="'+p.id+'" '+(selected===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')):'')+'<div id="projectDetail"></div>';
    handle('newProject',async()=>{const name=prompt(t('プロジェクト名','Project name'));if(name){selected=await shared.rpc(config,'field_create',{p_name:name});await projectControls();}});
    handle('joinProject',async()=>{
      const code=prompt(t('参加コード','Invitation code'),invite??'');
      if(!code)return;
      const label=prompt(t('参加者名','Participant name'))??'';
      await shared.rpc(config,'field_join',{p_code:code,p_label:label});notice(t('管理者の承認をお待ちください','Waiting for administrator approval'));
    });
    if(!$('pickProject'))return;
    selected=$('pickProject').value;
    $('pickProject').onchange=()=>{selected=$('pickProject').value;detail().catch(e=>notice(e.message));};
    await detail();
  }
  async function detail(){
    const id=selected, host=$('projectDetail');
    const [members,records]=await Promise.all([shared.members(config,id),shared.records(config,id)]);
    if(id!==selected||!host.isConnected)return;
    const user=shared.sharedUser()?.id, role=members.find(p=>p.user_id===user)?.role;
    const admin=role==='admin', editor=admin||role==='editor', options=sessionOptions();
    host.innerHTML=(admin?'<div class="bar">'+button('invite',t('参加リンク','Invitation link'))+button('rotate',t('旧リンクを無効化','Invalidate invitation'))+'</div>':'')+
      '<div class="bar">'+button('viewProject',t('共同地図を表示','Open shared map'))+button('hideProject',t('共同地図を閉じる','Close shared map'))+'</div>'+
      (editor&&options?select('shareSession',t('共有するセッション','Session to share'),options)+
      '<label><input id="approx" type="checkbox" checked> '+t('位置を約 100 m 単位に丸める','Round location to about 100 m')+'</label><br>'+
      '<label><input id="strip" type="checkbox" checked> '+t('写真の EXIF を除去','Strip photo EXIF')+'</label>'+button('shareSessionButton',t('共有する','Share')):'')+
      '<h3>'+t('参加者','Members')+'</h3><div class="list">'+members.map((p,i)=>'<div class="row"><span>'+esc(p.label||p.user_id.slice(0,8))+'</span>'+
      (admin?'<input type="color" value="'+esc(p.color)+'" id="color-'+i+'"><select id="role-'+i+'">'+['pending','viewer','editor','admin','remove'].map(r=>'<option '+(p.role===r?'selected':'')+'>'+r+'</option>').join('')+'</select>'+button('member-'+i,t('更新','Update')):'<small>'+esc(p.role)+'</small>')+'</div>').join('')+'</div>'+
      '<h3>'+t('共有セッション','Shared sessions')+'</h3><div class="list">'+records.map((p,i)=>'<div class="row"><span>'+esc(p.payload.name)+'</span>'+
      (admin||editor&&p.owner===user?button('delete-shared-'+i,t('共有解除・削除','Remove shared copy')):'')+'</div>').join('')+'</div>';
    handle('viewProject',async()=>{
      const items=records.map(row=>({...row.payload,shared:true,color:members.find(p=>p.user_id===row.owner)?.color,
        media:row.payload.media.map(p=>({...p,sharedResolver:p.shared_path?()=>shared.mediaUrl(config,p.shared_path):null}))}));
      showShared?.(items);
    });
    handle('hideProject',()=>showShared?.([]));
    if(admin){
      handle('invite',async()=>{const code=await shared.rpc(config,'field_code',{p_id:id,p_rotate:false});const url=new URL(location.href);
        url.searchParams.set('join',code);url.hash='settings';prompt(t('招待リンク','Invitation link'),url.href);});
      handle('rotate',async()=>{if(confirm(t('現在の参加リンクを無効化しますか？','Invalidate the current invitation link?')))await shared.rpc(config,'field_code',{p_id:id,p_rotate:true});});
      members.forEach((p,i)=>handle('member-'+i,async()=>{await shared.rpc(config,'field_member',{p_id:id,p_user:p.user_id,p_role:$('role-'+i).value,p_color:$('color-'+i).value});await detail();}));
    }
    if(editor&&options)handle('shareSessionButton',async()=>{
      const s=getSessions().find(x=>x.id===$('shareSession').value), approximate=$('approx').checked, stripExif=$('strip').checked;
      if(!confirm(t('承認済みの共同プロジェクト参加者に記録を共有しますか？','Share this recording with approved project members?')))return;
      await shared.shareSession(config,id,s,{approximate,stripExif});await detail();
    });
    records.forEach((r,i)=>{if($('delete-shared-'+i))handle('delete-shared-'+i,async()=>{
      if(confirm(t('共同プロジェクトのコピーを削除しますか？','Delete the shared project copy?'))){await shared.removeShared(config,r);showShared?.([]);await detail();}
    });});
  }
  render();
}
