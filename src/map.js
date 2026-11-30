import {colors,glyphs,people} from './domain.ts';
const svgNS='http://www.w3.org/2000/svg';
function svg(name,attributes) {
  const node=document.createElementNS(svgNS,name);
  for(const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
  return node;
}
const mercator=(lat,lon)=>[(lon+180)/360,(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,lat))*Math.PI/180))/Math.PI)/2];
const geographic=(x,y)=>({latitude:Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI,longitude:((x*360%360)+360)%360-180});
export class FieldMap {
  zoom=15;
  center=mercator(35.6901,139.697);
  constructor(host) {
    this.host=host;
    host.innerHTML='<div class="tiles"></div><svg class="overlay"></svg><div class="map-buttons"></div><a class="attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>';
    this.tiles=host.firstElementChild;
    this.overlay=host.querySelector('svg');
    for(const [label,action] of [['+',()=>this.change(1)],['−',()=>this.change(-1)],['◎',()=>this.locate?.()]]) {
      const button=document.createElement('button');
      button.type='button';button.textContent=label;button.onclick=action;
      button.setAttribute('aria-label',label==='◎'?'現在地 / Current location':label==='+'?'拡大 / Zoom in':'縮小 / Zoom out');
      host.querySelector('.map-buttons').append(button);
    }
    let drag=null;
    host.onpointerdown=e=>{
      if(e.target.closest('button,a,[data-pin]')) return;
      drag=[e.clientX,e.clientY,...this.center];host.setPointerCapture(e.pointerId);
    };
    host.onpointermove=e=>{
      if(!drag) return;
      const size=this.scale;
      this.center=[drag[2]-(e.clientX-drag[0])/size,Math.max(0,Math.min(1,drag[3]-(e.clientY-drag[1])/size))];
      this.draw();
    };
    host.onpointerup=e=>{
      if(!drag) return;
      if(Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<5 && this.pick) {
        const box=host.getBoundingClientRect();
        this.pick(geographic(this.center[0]+(e.clientX-box.left-box.width/2)/this.scale,
          this.center[1]+(e.clientY-box.top-box.height/2)/this.scale));
      }
      drag=null;
    };
    host.onpointercancel=()=>{drag=null;};
    host.onwheel=e=>{e.preventDefault();this.change(e.deltaY<0?1:-1);};
    this.observer=new ResizeObserver(()=>this.draw());this.observer.observe(host);
  }
  get scale(){return 256*2**this.zoom;}
  change(delta){this.zoom=Math.max(3,Math.min(19,this.zoom+delta));this.draw();}
  focus(p){this.center=mercator(p.latitude,p.longitude);this.draw();}
  keepInView(p){
    const [x,y]=mercator(p.latitude,p.longitude);
    if(Math.abs(x-this.center[0])*this.scale>this.host.clientWidth*.42||Math.abs(y-this.center[1])*this.scale>this.host.clientHeight*.41)this.focus(p);
  }
  render(data){this.data=data;this.draw();}
  draw() {
    const w=this.host.clientWidth,h=this.host.clientHeight;
    if(!w||!h) return;
    const {groups=[],media=[],layers={},current,cursor,mediaSpan,mode='participant',personLayers,onPost}=this.data??{};
    const left=this.center[0]*this.scale-w/2,top=this.center[1]*this.scale-h/2;
    const existing=new Map([...this.tiles.children].map(tile=>[tile.dataset.key,tile]));
    const count=2**this.zoom;
    if(layers.tiles!==false) for(let x=Math.floor(left/256);x<=Math.floor((left+w)/256);x++) {
      for(let y=Math.max(0,Math.floor(top/256));y<=Math.min(count-1,Math.floor((top+h)/256));y++){
        const key=[this.zoom,x,y].join('/');
        let tile=existing.get(key);
        if(tile) existing.delete(key);
        else {
          tile=document.createElement('img');tile.alt='';tile.draggable=false;tile.dataset.key=key;
          tile.src='https://tile.openstreetmap.org/'+[this.zoom,(x%count+count)%count,y].join('/')+'.png';
          this.tiles.append(tile);
        }
        tile.style.transform='translate('+Math.round(x*256-left)+'px,'+Math.round(y*256-top)+'px)';
      }
    }
    for(const tile of existing.values()) tile.remove();
    const xy=p=>{
      const [x,y]=mercator(p.latitude,p.longitude);
      return [(x+Math.round(this.center[0]-x))*this.scale-left,y*this.scale-top];
    };
    const overlay=this.overlay;
    overlay.replaceChildren();
    const dot=(p,r,fill,other={})=>{
      const [cx,cy]=xy(p);
      const shape=svg('circle',{cx,cy,r,fill,...other});overlay.append(shape);return shape;
    };
    for(const [index,s] of groups.entries()) {
      const path=s.route;
      const toggles=personLayers?.get(s.participant);
      const routeOn=layers.route!==false&&toggles?.route!==false;
      if(routeOn||((layers.stays||layers.heat)&&toggles?.stays!==false)) for(let i=1;i<path.length;i++){
        const p=path[i],q=path[i-1];
        const [x1,y1]=xy(q),[x2,y2]=xy(p);
        const speed=mode==='speed'||layers.speed;
        const stroke=p.gap?'#6c7884':speed?'hsl('+Math.max(0,170-(p.speed??0)*70)+' 73% 38%)':
          mode==='time'?'hsl('+Math.round(175+i/path.length*155)+' 72% 43%)':mode==='single'?'#087c69':s.color??people[index%people.length];
        if(routeOn)overlay.append(svg('line',{x1,y1,x2,y2,stroke,'stroke-width':p.gap?2:4,'stroke-dasharray':p.gap?'6 6':'none','stroke-linecap':'round'}));
        if(toggles?.stays!==false&&(layers.stays||layers.heat)&&!p.gap&&!p.moving) dot(p,layers.heat?22:4,layers.heat?'#eb744522':'#e6a64b');
      }
      if(path.length&&routeOn){
        dot(path[0],6,'#078974',{stroke:'white','stroke-width':2});
        if(s.end) dot(path.at(-1),6,'#d46458',{stroke:'white','stroke-width':2});
        for(const pause of s.events.filter(e=>e.type==='pause'&&e.location)) dot(pause.location,5,'#ecaf42',{stroke:'white','stroke-width':2});
      }
    }
    if(mediaSpan){
      const track=mediaSpan.segment;
      for(let i=1;i<track.length;i++){
        if(track[i].gap)continue;
        const [x1,y1]=xy(track[i-1]),[x2,y2]=xy(track[i]);
        overlay.append(svg('line',{x1,y1,x2,y2,stroke:'#ac5dc5','stroke-width':7,'stroke-linecap':'round'}));
      }
      for(const [point,color] of [[mediaSpan.start,'#196b56'],[mediaSpan.end,'#ac5dc5']]){
        if(point?.latitude!=null)dot(point,8,color,{stroke:'white','stroke-width':2});
      }
    }
    if(current){
      const r=(current.accuracy??0)*this.scale/(40075017*Math.cos(current.latitude*Math.PI/180));
      if(r) dot(current,r,'#2476f322',{stroke:'#2476f380'});
      dot(current,6,'#2476f3',{stroke:'white','stroke-width':2});
    }
    if(cursor) dot(cursor,9,'#263b40',{stroke:'#fff','stroke-width':3});
    const clusters=new Map();
    for(const post of media){
      if(post.latitude===null || layers[post.media_type]===false) continue;
      const [x,y]=xy(post);
      if(x<-20||x>w+20||y<-20||y>h+20) continue;
      const key=[Math.round(x/28),Math.round(y/28)].join('/');
      if(!clusters.has(key)) clusters.set(key,[]);
      clusters.get(key).push(post);
    }
    for(const posts of clusters.values()) {
      const post=posts[0],[x,y]=xy(post);
      const marker=svg('g',{'data-pin':post.media_id,tabindex:0,role:'button','aria-label':post.title||post.media_type});
      marker.append(svg('circle',{cx:x,cy:y,r:12,fill:posts.length>1?'#243d3a':colors[post.media_type],stroke:'white','stroke-width':2}));
      const label=svg('text',{x,y:y+4,'text-anchor':'middle',fill:'white','font-size':13,'font-weight':700});
      label.textContent=posts.length>1?posts.length:glyphs[post.media_type];
      marker.append(label);overlay.append(marker);
      marker.onclick=()=>onPost?.(posts);
      marker.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();marker.onclick();}};
    }
  }
}
