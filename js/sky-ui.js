/* Shared artwork for the sky, the forecast and the catalogue. */
function seededRandom(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
function surface(id){
  const cv=$(id),w=cv.clientWidth,h=cv.clientHeight,d=Math.min(window.devicePixelRatio||1,2);
  if(!w||!h)return null;
  cv.width=Math.round(w*d);cv.height=Math.round(h*d);
  const ctx=cv.getContext("2d");ctx.scale(d,d);
  return {ctx,w,h};
}
function flecks(ctx,w,h,n,rand){
  for(let i=0;i<n;i++){
    const x=rand()*w,y=rand()*h,z=rand()**5;
    ctx.fillStyle="rgba(210,222,255,"+(.16+.62*z)+")";
    ctx.beginPath();ctx.arc(x,y,.32+z*.76,0,TAU);ctx.fill();
    if(z>.94){ctx.fillStyle="#b6c4ff38";ctx.fillRect(x-.4,y-3,.8,6);ctx.fillRect(x-3,y-.4,6,.8)}
  }
}
function drawBackground(){
  const layer=surface("skyBg");if(!layer)return;
  const {ctx,w,h}=layer;
  flecks(ctx,w,h,Math.min(2200,w*h/970),seededRandom(367));
}
// A phase diagram, with the illuminated fraction taken from the local night.
function drawMoon(ctx,x,y,r,phase){
  ctx.save();ctx.translate(x,y);ctx.scale(phase.waxing?1:-1,1);
  const shine=ctx.createRadialGradient(0,0,r*.7,0,0,r*2.6);
  shine.addColorStop(0,"#fce9ff55");shine.addColorStop(1,"#b8c6ff00");
  ctx.fillStyle=shine;ctx.fillRect(-r*3,-r*3,6*r,6*r);
  ctx.beginPath();ctx.arc(0,0,r,0,TAU);ctx.clip();
  ctx.fillStyle="#eae4fb";ctx.fillRect(-r,-r,r*2,r*2);
  const rnd=seededRandom(237);
  for(let i=0;i<380;i++){
    const X=(rnd()*2-1)*r,Y=(rnd()*2-1)*r;
    ctx.fillStyle=i%3?"#67577922":"#fffee94d";
    ctx.beginPath();ctx.arc(X,Y,(.008+rnd()**5*.17)*r,0,TAU);ctx.fill();
  }
  const k=1-2*phase.illum;
  ctx.beginPath();ctx.arc(0,0,r,-Math.PI/2,Math.PI/2,true);
  for(let j=0;j<=64;j++){
    const a=j*Math.PI/64;
    ctx.lineTo(k*r*Math.sin(a),r*Math.cos(a));
  }
  ctx.fillStyle="#1d2249f2";ctx.fill();ctx.restore();
}
function drawLandscape(){
  if(!S.phase)return;
  const layer=surface("land");if(!layer)return;
  const {ctx,w,h}=layer,rand=seededRandom(1342);
  const bg=ctx.createLinearGradient(0,0,0,h);
  ["#161d41","#373771","#8865ac","#f0a195"].forEach((c,i)=>bg.addColorStop([0,.49,.79,1][i],c));
  ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
  flecks(ctx,w,h,w*.74,rand);
  drawMoon(ctx,.79*w,h*.37,Math.min(h*.216,w*.089),S.phase);
  // Layered ridgelines. Subdivision gives the mountain edges their texture.
  function ridge(points,color,rough,trees){
    const line=[];
    function part(x,y,u,v,n){
      if(n<1){line.push([x,y]);return}
      const mid=(x+u)/2,z=(y+v)/2+(rand()-.5)*rough*Math.pow(.58,5-n);
      part(x,y,mid,z,n-1);part(mid,z,u,v,n-1);
    }
    points.slice(1).forEach(([x,y],i)=>part(points[i][0]*w,points[i][1]*h,x*w,y*h,5));
    line.push([w,points.at(-1)[1]*h]);ctx.beginPath();ctx.moveTo(0,h);
    for(const [x,y] of line){
      ctx.lineTo(x,y);
      if(trees){
        const a=rand()**2*trees*(.2+Math.abs(x/w-.57)*1.7);
        ctx.lineTo(x-a*.17,y);ctx.lineTo(x,y-a);ctx.lineTo(x+a*.17,y);
      }
    }
    ctx.lineTo(w,h);ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }
  ridge([[0,.7],[.33,.82],[.5,.72],[.57,.8],[.72,.62],[.8,.73],[.89,.57],[1,.7]],"#696098",14);
  ridge([[0,.64],[.3,.73],[.44,.83],[.58,.61],[.68,.78],[.75,.73],[.81,.79],[1,.5]],"#433e75",15);
  ridge([[0,.71],[.2,.63],[.4,.85],[.57,.92],[.69,.78],[.75,.84],[1,.61]],"#282851",9,9);
  ridge([[0,.64],[.27,.83],[.5,.93],[.69,.89],[.83,.8],[1,.72]],"#111627",5,26);
  const shade=ctx.createLinearGradient(0,0,.75*w,0);
  shade.addColorStop(0,"#111627f2");shade.addColorStop(.42,"#111627a1");shade.addColorStop(1,"#11162700");
  ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
}
function objectArt(b,i){
  const key="art"+i;
  let art;
  if(b.cat==="sat")return '<svg class="satIcon"><use href="#i-sat"/></svg>';
  if(b.cat==="con"){
    const x=b.pattern?SIGHT[b.sel.id]:CONS[b.sel.id],lines=x.l;
    const positions=new Map(lines.flat().map(id=>{
      const s=STARS[id];return [id,[(norm(s[2]*15-x.c.ra+180)-180)*Math.cos(x.c.dec*D2R),-s[3]]];
    }));
    const points=[...positions.values()],scale=14/Math.max(1,...points.map(([a,d])=>Math.hypot(a,d+x.c.dec)));
    const xy=id=>{const [a,d]=positions.get(id);return [20-a*scale,20+(d+x.c.dec)*scale]};
    art='<path fill="none" stroke-width="1.15" stroke="#af94ff" d="'+lines.map(([a,b])=>'M'+xy(a)+'L'+xy(b)).join("")+'"/>'+
      [...positions.keys()].map(id=>{const [a,d]=xy(id);return '<circle cx="'+a+'" cy="'+d+'" r="1.9" fill="#dfd3ff"/>'}).join("");
  }else if(b.cat==="planet"){
    const saturn=b.sel.id==="saturn",r=saturn?11:14;
    const color=b.color||"#fff2c8";
    const phase=b.moon?moonPhase(S.t):null;
    const shadow=phase?`<path transform="translate(20 20) scale(${phase.waxing?1:-1} 1)" fill="#343955dd" d="M0 -14 A14 14 0 0 0 0 14 A${Math.abs(14-28*phase.illum)} 14 0 0 ${phase.illum>.5?1:0} 0 -14"/>`:"";
    art=`<defs><radialGradient id="${key}" cx=".28" cy=".22" r=".83"><stop stop-color="#fff"/><stop offset=".47" stop-color="${color}"/><stop offset="1" stop-color="${b.moon?"#777c9c":"#94543b"}"/></radialGradient><clipPath id="c${key}"><circle r="${r}" cx="20" cy="20"/></clipPath></defs>
      <g transform="rotate(${b.moon?0:-23} 20 20)"><circle r="${r}" cx="20" cy="20" fill="url(#${key})"/>
      <g clip-path="url(#c${key})">${b.moon?shadow: '<path stroke="#79472344" stroke-width="2" d="M4 14h32M4 20h32M4 23h32M4 29h32"/>'}</g>
      ${saturn?'<path d="M9 16.2C-20 27 61 29 31 16" fill="none" stroke="#f3d4aa" stroke-width="3"/>':""}</g>`;
  }else{
    const c=b.deep?"#adadff":b.color||"#c9daff";
    art=`<defs><radialGradient id="${key}"><stop stop-color="#fff"/><stop offset=".18" stop-color="${c}" stop-opacity=".9"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><circle cx="20" cy="20" r="19" fill="url(#${key})" opacity=".6"/>`;
    if(b.deep){
      const rand=seededRandom(251);
      for(let j=0;j<25;j++)art+='<circle fill="#e2e3ff" cx="'+(7+rand()*26)+'" cy="'+(7+rand()*26)+'" r="'+(.4+rand()*1.2)+'"/>';
    }else art+='<path fill="'+c+'" d="M20 3Q21 19 36 20Q21 21 20 37Q19 21 4 20Q19 19 20 3"/><circle cx="20" cy="20" r="3" fill="white"/>';
  }
  return '<svg viewBox="0 0 40 40" aria-hidden="true">'+art+'</svg>';
}

/* Object list and whole-sky search */
function objectKind(b){
  if(b.moon)return "Moon";
  if(b.cat==="sat")return b.seen?"Sunlit satellite":"Satellite";
  if(b.cat==="planet")return "Planet";
  if(b.sel.type==="sight")return SIGHT[b.sel.id].kind;
  if(b.cat==="con")return "Constellation";
  return b.deep?cap(STARS[b.sel.id][5]):"Star";
}
function renderQuick(){
  const list=$("quick"),query=$("search").value.trim().toLowerCase();
  $("finder").hidden=!S.sel;$("catalog").hidden=!!S.sel;
  const above=[...Radar.blips,...Radar.sats].filter(b=>Radar.shown(b));
  const missing=Radar.filter==="sat"&&!Sats.ready;
  const empty=missing?(Sats.pending?"Loading satellite orbits…":"Satellite orbits unavailable."):"No objects in this filter above the horizon.";
  $("radarNote").textContent=above.length?"":empty;
  if(S.sel)return;
  let rows=above;
  if(query){
    const satellites=Sats.list.map(s=>{
      const pos=Sats.look(s,satTime());
      return pos&&{...pos,cat:"sat",name:s.label||s.name,alias:s.name,sel:{type:"sat",id:s.id}};
    }).filter(Boolean);
    rows=[...Radar.catalog,...satellites].filter(b=>{
      const alias=b.sel.type==="sight"?SIGHT[b.sel.id].n:b.alias||"";
      return (b.name+" "+alias+" "+b.sel.id).toLowerCase().includes(query);
    });
  }
  const score=b=>b.alt<0?500:b.glare?450:b.moon?-2:b.cat==="planet"?-1:b.cat==="sat"?(b.seen?1:250):b.rank;
  rows.sort((a,b)=>score(a)-score(b)||b.alt-a.alt);
  $("catalogTitle").textContent=query?"Search results":"Above horizon";
  $("count").textContent=rows.length;
  const prev=list.querySelector(":focus")?.dataset.key;
  const html=rows.map((b,i)=>{
    const key=esc(b.sel.type+":"+b.sel.id);
    const kind=b.glare?"Near the Sun":b.alt<0?"Below horizon":b.moon?moonPhase(S.t).name:objectKind(b);
    return `<button class="object" type="button" data-key="${key}">
      <span class="objArt" aria-hidden="true">${objectArt(b,i)}</span>
      <span class="objText"><span class="title">${esc(b.name)}</span><span class="kind">${esc(kind)}</span></span>
      <span class="bearing"><svg style="transform:rotate(${Math.round(b.az)}deg)" aria-hidden="true"><use href="#i-arrow"/></svg>${DIRS_S[dirIdx(b.az)]}<span class="alt">${Math.round(b.alt)}°</span></span>
      <svg class="next" aria-hidden="true"><use href="#i-next"/></svg></button>`;
  }).join("")||'<p class="empty">'+(query?"No matches. Try a star, planet or constellation.":empty)+'</p>';
  if(html!==list._html){
    const top=list.scrollTop;
    list.innerHTML=html;list._html=html;
    if(prev)[...list.children].find(b=>b.dataset.key===prev)?.focus({preventScroll:true});
    list.scrollTop=top;
  }
}
function setSearch(open){
  $("searchBox").hidden=!open;
  $("searchBtn").setAttribute("aria-expanded",String(open));
  setTool("searchBtn",open?"Close search":"Search sky objects",open?"close":"search");
  $("search").value="";$("quick").scrollTop=0;
  if(open){Radar.setFilter("all");$("search").focus()}
  else renderQuick();
}
function openObject(type,id){
  if(document.body.classList.contains("focus"))focusRadar(false);
  select(type,id);
  if($("finder").hidden)return;
  $("finder").focus({preventScroll:true});
  if(matchMedia("(max-width:880px)").matches)$("finder").scrollIntoView({block:"start",behavior:reduceMotion()?"auto":"smooth"});
}

/* The timeline represents elapsed time. Always format labels in the observing zone. */
const hourMs=3600000;
function updateClock(){
  const live=S.live&&!(S.mode==="dark"&&S.t>Date.now()+1000);
  $("skyState").textContent=live?"Live":"Preview";
  $("skyState").classList.toggle("preview",!live);
  $("radarTime").textContent=fmt(S.t);
  $("radarTime").dateTime=new Date(S.t).toISOString();
  $("skyDate").textContent=new Intl.DateTimeFormat("en-GB",{timeZone:S.tz,weekday:"short",month:"short",day:"numeric",timeZoneName:"short",hour:"2-digit",minute:"2-digit"})
    .formatToParts(S.t).filter(p=>["weekday","month","day","timeZoneName"].includes(p.type)).map(p=>p.value).join(" ");
  const range=$("timeRange"),start=S.start;
  range.value=String(Math.round((S.t-start)/300000)*5);
  range.style.setProperty("--fill",100*range.value/1440+"%");
  range.setAttribute("aria-valuetext",dayName(S.t)+" "+fmt(S.t));
  $("skyPreview").textContent=fmt(S.t);
  $("timeTicks").innerHTML=Array.from({length:5},(_,i)=>"<span>"+fmt(start+6*i*hourMs)+"</span>").join("");
  const [now,dark]=$("modeSeg").querySelectorAll("button");
  now.setAttribute("aria-pressed",String(live));
  dark.setAttribute("aria-pressed",String(!live&&S.mode==="dark"));
  dark.textContent=Date.now()<S.win.dusk?(S.win.quality==="none"?"Evening":"At dusk"):(S.win.quality==="none"?"Later":"At dawn");
}
function setTool(id,name,icon){
  const b=$(id);b.title=name;b.setAttribute("aria-label",name);
  b.querySelector("use").setAttribute("href","#i-"+icon);
}
function focusRadar(on){
  document.body.classList.toggle("focus",on);
  $("expand").setAttribute("aria-pressed",String(on));
  setTool("expand",on?"Exit expanded radar":"Expand radar",on?"shrink":"expand");
  window.scrollTo(0,0);Radar.lastDraw=0;
}
function setSweep(paused){
  Radar.paused=paused;
  setTool("sweep",paused?"Start sweep":"Pause sweep",paused?"play":"pause");
  Radar.lastDraw=0;
}
function initSkyUI(){
  $("quick").onclick=e=>{
    const b=e.target.closest("[data-key]");if(!b)return;
    openObject(...b.dataset.key.split(":"));
  };
  $("findMobile").onclick=()=>{
    if(document.body.classList.contains("focus"))focusRadar(false);
    if(S.sel)deselect();
    if($("searchBox").hidden)setSearch(true);
    $("catalog").scrollIntoView({block:"start"});$("search").focus();
  };
  $("searchBtn").onclick=()=>setSearch($("searchBox").hidden);
  $("search").oninput=()=>{$("quick").scrollTop=0;renderQuick()};
  $("guide").onclick=()=>$("help").showModal();
  document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>b.closest("dialog").close());
  $("expand").onclick=()=>focusRadar(!document.body.classList.contains("focus"));
  setSweep(reduceMotion());
  $("sweep").onclick=()=>setSweep(!Radar.paused);
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener?.("change",e=>setSweep(e.matches));
  $("timeRange").oninput=e=>{
    S.t=S.start+Number(e.target.value)*60000;S.live=false;S.mode="preview";
    Radar.paints.clear();renderAtTime();
  };
  $("timeRange").onchange=()=>renderSpecial();
  $("modeSeg").querySelectorAll("button").forEach(b=>b.onclick=()=>{
    S.mode=b.dataset.mode;S.live=true;S.start=Math.floor(Date.now()/60000)*60000;
    if(S.mode==="dark"&&Date.now()>=S.win.dusk){
      S.t=S.win.dawn;S.mode="preview";S.live=false;
    }else S.t=nowOrDusk();
    if(S.live)store.set("sky-mode",S.mode);
    Radar.paints.clear();renderAtTime();renderSpecial();
  });
  $("jumpBest").onclick=()=>{
    if(!S.bestTime)return;
    S.t=S.bestTime;S.live=false;S.mode="preview";Radar.paints.clear();
    renderAtTime();renderSpecial();
    $("instrument").scrollIntoView({behavior:reduceMotion()?"auto":"smooth",block:"start"});
  };
  $("weatherRetry").onclick=loadWeather;
  $("auroraRetry").onclick=()=>{loadAurora();Aurora.loadOvation()};
  const resize=()=>{drawBackground();drawLandscape();Radar.lastDraw=Aurora.lastDraw=Dark.lastDraw=0};
  addEventListener("resize",resize);drawBackground();
  if("ResizeObserver" in window)new ResizeObserver(drawLandscape).observe($("land"));
}
