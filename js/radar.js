/* The scan highlights real positions. Faint targets and labels stay visible between passes. */
const SWEEP_MS=8500,RG="113,255,194";
const TAU=Math.PI*2,FRAME_MS=33;
const reduceMotion=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function watchOnScreen(scope,cv){
  scope.onScreen=true;
  if("IntersectionObserver" in window)new IntersectionObserver(es=>{
    scope.onScreen=es[0].isIntersecting;if(scope.onScreen)scope.lastDraw=0;
  }).observe(cv);
}
function sizeCanvas(cv){
  const w=Math.max(100,cv.clientWidth),dpr=Math.min(2,window.devicePixelRatio||1);
  if(cv._w!==w||cv._dpr!==dpr){cv.width=cv.height=Math.round(w*dpr);cv._w=w;cv._dpr=dpr}
  const ctx=cv.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
  return {ctx,w};
}
const canvasAngle=a=>a-Math.PI/2;
const glow=(sweep,a)=>sweep==null?.65:.28+.72*Math.exp(-((sweep-a+TAU*2)%TAU)*1.6);
const faceRadius=w=>w/2-(w<440?29:38);
function circle(ctx,x,y,r,fill){
  ctx.fillStyle=fill;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
}
function strokeCircle(ctx,x,y,r,color){
  ctx.strokeStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.stroke();
}
function drawScope(ctx,w,R,o){
  const c=w/2,small=w<440,aur=!!o.aur,ink=aur?RG:"164,147,255";
  const tint=(a)=>'rgba('+ink+','+a+')';
  ctx.clearRect(0,0,w,w);
  const bg=ctx.createRadialGradient(c,c,R*.1,c,c,R);
  bg.addColorStop(0,aur?"#0b2930":"#181f42");
  bg.addColorStop(.78,aur?"#0a1d29":"#111831");
  bg.addColorStop(1,aur?"#0e2932":"#191d3a");
  circle(ctx,c,c,R,bg);
  o.under?.(); // a map between the face and the rings
  ctx.lineWidth=1;
  // Altitude rings, compass spokes, and outer bearing ticks
  for(const ring of o.rings){
    ctx.setLineDash(ring.dash?[3,5]:[]);
    strokeCircle(ctx,c,c,ring.r,tint(ring.strong?.65:.31));
    if(ring.label){
      ctx.font=(small?"9":"11")+"px monospace";ctx.textAlign="left";
      if(o.under){ctx.strokeStyle="#0b112acc";ctx.lineWidth=3;ctx.strokeText(ring.label,c+5,c-ring.r-4);ctx.lineWidth=1}
      ctx.fillStyle=aur?"#abdecd":o.under?"#dfe3fa":"#97a0c8";ctx.fillText(ring.label,c+5,c-ring.r-4);
    }
  }
  ctx.setLineDash([]);
  for(let a=0;a<360;a+=45){
    const A=(a-o.rot)*D2R,dx=Math.sin(A),dy=-Math.cos(A);
    ctx.strokeStyle=tint(a%90===0?.24:.15);
    ctx.beginPath();ctx.moveTo(c,c);ctx.lineTo(c+dx*R,c+dy*R);ctx.stroke();
  }
  strokeCircle(ctx,c,c,R,tint(.67));strokeCircle(ctx,c,c,R+11,tint(.19));
  for(let a=0;a<360;a+=2){
    const A=(a-o.rot)*D2R,dx=Math.sin(A),dy=-Math.cos(A),L=a%30===0?10:a%10===0?7:4;
    ctx.strokeStyle=tint(a%30===0?.85:a%10===0?.56:.29);
    ctx.beginPath();ctx.moveTo(c+dx*(R+2),c+dy*(R+2));ctx.lineTo(c+dx*(R+L),c+dy*(R+L));ctx.stroke();
  }
  ctx.textAlign="center";ctx.textBaseline="middle";
  for(let a=0;a<360;a+=45){
    const t=(a-o.rot)*D2R,L=R+(small?21:26),major=a%90===0;
    ctx.font=(major?(small?"600 13":"600 15"):(small?"10":"11"))+"px Inter, sans-serif";
    ctx.fillStyle=a===0?tint(1):major?"#d6d8f0":"#8f97bb";
    ctx.fillText(DIRS_S[a/22.5],c+Math.sin(t)*L,c-Math.cos(t)*L);
  }
  ctx.textBaseline="alphabetic";
  if(o.now==null)return null;
  const s=o.now%SWEEP_MS/SWEEP_MS*TAU,span=1.35;
  ctx.save();
  if(ctx.createConicGradient){
    const beam=ctx.createConicGradient(canvasAngle(s)-span,c,c);
    beam.addColorStop(0,tint(0));beam.addColorStop(span*.64/TAU,tint(.1));
    beam.addColorStop(span/TAU,tint(.39));beam.addColorStop((span+.001)/TAU,tint(0));
    circle(ctx,c,c,R,beam);
  }else{
    for(let i=0;i<56;i++){
      ctx.fillStyle=tint(.38*(1-i/56)**2);ctx.beginPath();ctx.moveTo(c,c);
      ctx.arc(c,c,R,canvasAngle(s-(i+1)*span/56),canvasAngle(s-i*span/56));ctx.fill();
    }
  }
  ctx.shadowColor=tint(1);ctx.shadowBlur=9;ctx.strokeStyle=aur?"#9bffda":"#d5c9ff";ctx.lineWidth=1.6;
  ctx.beginPath();ctx.moveTo(c,c);ctx.lineTo(c+Math.sin(s)*R,c-Math.cos(s)*R);ctx.stroke();ctx.restore();
  return s;
}
/* ---------- Cosmic Radar ---------- */
const Radar={
  filter:"all",blips:[],lines:[],sats:[],paints:new Map(),lastSweep:null,hits:[],lastSat:0,lastDraw:0,
  init(){
    this.cv=$("radar");watchOnScreen(this,this.cv);
    this.cv.addEventListener("click",e=>this.tap(e));
    $("filters").querySelectorAll("button").forEach(b=>b.onclick=()=>{
      if(!$("searchBox").hidden)setSearch(false);
      if(S.sel)deselect();
      this.setFilter(b.dataset.f);
    });
    requestAnimationFrame(t=>this.frame(t));
  },
  setFilter(f){
    this.filter=f;
    $("filters").querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",String(f===x.dataset.f)));
    this.lastDraw=0;$("quick").scrollTop=0;renderQuick();
  },
  // Everything except satellites, placed for the time on show
  rebuild(){
    const t=S.t,out=[],lines=[],pos={};
    const fame=new Map(SIGHTS.map((x,i)=>[x.id,i]));
    const single=new Map(SIGHTS.filter(x=>!x.planet&&x.s.length===1).map(x=>[x.s[0],x]));
    for(const id in STARS){const s=STARS[id];pos[id]=altaz(s[2]*15,s[3],t,S.lat,S.lon)}
    for(const k in CONS)for(const [a,b] of CONS[k].l)if(pos[a].alt>-3||pos[b].alt>-3)lines.push({k,a:pos[a],b:pos[b]});
    for(const id in STARS){
      const s=STARS[id],p=pos[id],deep=isDeep(id),sg=single.get(id);
      out.push({cat:"star",faint:!deep&&s[4]>3.2&&!sg,alt:p.alt,az:p.az,deep,mag:deep?3:s[4],color:deep?"#9fb3d9":SPC[s[5][0]]||"#ffffff",
        name:sg?sg.n.replace(/,.*$/,""):s[0].replace(/ \(M\d+\)/,""),rank:sg?fame.get(sg.id):99,sel:sg?{type:"sight",id:sg.id}:{type:"star",id}});
    }
    for(const x of SIGHTS)if(!x.planet&&x.s.length>1){const p=altaz(x.c.ra,x.c.dec,t,S.lat,S.lon);out.push({cat:"con",pattern:true,alt:p.alt,az:p.az,name:x.n,rank:fame.get(x.id),sel:{type:"sight",id:x.id}})}
    for(const k in CONS){const c=CONS[k],p=altaz(c.c.ra,c.c.dec,t,S.lat,S.lon);out.push({cat:"con",alt:p.alt,az:p.az,name:c.n,rank:300,sel:{type:"con",id:k}})}
    for(const x of SIGHTS)if(x.planet){
      const pp=planetPos(x.planet,t);
      const p=altaz(pp.ra,pp.dec,t,S.lat,S.lon);
      out.push({cat:"planet",alt:p.alt,az:p.az,name:x.n,glare:pp.elong<12,rank:fame.get(x.id),color:PCOL[x.planet],sel:{type:"sight",id:x.id}});
    }
    const m=moonAltAz(t,S.lat,S.lon);
    out.push({cat:"planet",moon:true,alt:m.alt,az:m.az,name:"Moon",rank:-1,color:"#efe7cf",sel:{type:"moon",id:"moon"}});
    this.catalog=out;this.blips=out.filter(b=>b.alt>=0&&!b.glare&&(!b.faint||isSel(b.sel.type,b.sel.id)));this.lines=lines;this.lastDraw=0;
  },
  // Satellites move fast, so they're placed every second
  updateSats(){
    if(!Sats.ready){this.sats=[];return}
    const t=satTime(),sun=sunAltAt(t),dark=sun<-6,out=[];
    for(const s of Sats.list){
      const p=Sats.look(s,t);if(!p||p.alt<=0)continue;
      const seen=dark&&p.lit&&p.alt>=10;
      out.push({cat:"sat",alt:p.alt,az:p.az,name:s.label||s.name,named:!!s.label,seen,sel:{type:"sat",id:s.id}});
    }
    this.sats=out;
    if(S.sel&&S.sel.type==="sat")updateSatLive();
  },
  shown(b){
    const f=this.filter;
    if(f==="all")return !(b.cat==="con"&&!b.pattern)||isSel(b.sel.type,b.sel.id);
    return b.cat===f;
  },
  labeled(b,topIds){
    if(this.filter==="all")return b.cat==="planet"||(b.cat==="sat"?b.named:topIds.has(b));
    if(b.cat==="star")return b.rank<99||b.mag<1.2;
    if(b.cat==="sat")return b.named||b.seen;
    return true;
  },
  frame(now){
    requestAnimationFrame(t=>this.frame(t));
    if(document.hidden||$("paneSky").hidden||!this.onScreen)return;
    if(now-this.lastSat>1000&&S.live&&satTime()!==S.win.dusk){
      const hadSats=this.sats.length>0;
      this.lastSat=now;this.updateSats();
      if(this.paused)this.lastDraw=0;
      if(!S.sel&&(this.sats.length||hadSats)&&(hadSats&&!this.sats.length||now-(this.lastList||0)>4000)){
        this.lastList=now;renderQuick();
      }
    }
    if(this.paused?this.lastDraw:now-this.lastDraw<FRAME_MS)return;
    this.lastDraw=now;this.draw(this.paused?null:now);
  },
  draw(now){
    const {ctx,w}=sizeCanvas(this.cv),c=w/2,R=faceRadius(w),rot=Compass.heading||0,small=w<440;
    const sweep=drawScope(ctx,w,R,{rot,now,rings:[
      {r:R/3,label:"60°"},{r:2*R/3,label:"30°"},{r:R*.5,dash:true},{r:5*R/6,dash:true}
    ]});
    const xy=(alt,az)=>{const t=(az-rot)*D2R,r=(90-alt)/90*R;return [c+Math.sin(t)*r,c-Math.cos(t)*r,t]};
    ctx.save();ctx.beginPath();ctx.arc(c,c,R,0,TAU);ctx.clip();
    if(this.filter==="all"||this.filter==="con"){
      ctx.lineWidth=this.filter==="con"?1.35:1;
      for(const line of this.lines){
        const [x,y]=xy(line.a.alt,line.a.az),[u,v]=xy(line.b.alt,line.b.az);
        ctx.strokeStyle=line.k===selCon()?"#ffcf8d":this.filter==="con"?"#b6a8ffad":"#a2abf55e";
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
        if(this.filter==="con"){circle(ctx,x,y,1.8,"#e5ddff");circle(ctx,u,v,1.8,"#e5ddff")}
      }
    }
    const all=[...this.blips,...this.sats].filter(b=>this.shown(b));
    const top=new Set(all.filter(b=>b.cat!=="planet"&&b.cat!=="sat"&&b.rank<99)
      .sort((a,b)=>a.rank-b.rank).slice(0,small?6:11));
    const labels=[],satIds=new Set();
    this.hits=[];
    for(const b of all){
      const [x,y,ang]=xy(b.alt,b.az),g=glow(sweep,ang);
      const sel=isSel(b.sel.type,b.sel.id),marked=sel||this.labeled(b,top);
      const hit={x,y,b,sel};this.hits.push(hit);
      if(marked)labels.push(hit);
      const k=small?.8:1;
      if(b.cat==="sat"){
        satIds.add(b.sel.id);
        let trail=this.paints.get(b.sel.id)||[];
        if(sweep!=null&&S.live&&S.mode==="now"){
          if(!trail.length||now-trail.at(-1).time>1500)trail.push({time:now,alt:b.alt,az:b.az});
          trail=trail.filter(p=>now-p.time<8000);
          this.paints.set(b.sel.id,trail);
          for(const p of trail){const [a,d]=xy(p.alt,p.az);circle(ctx,a,d,1.2,"#71f5d964")}
        }
        ctx.fillStyle=b.seen?"#80ffe7":"#72cfbeab";ctx.fillRect(x-2,y-2,4,4);
      }else if(b.cat==="con"){
        ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);
        ctx.strokeStyle="#c6a3ff";ctx.lineWidth=1.4;ctx.strokeRect(-3,-3,6,6);ctx.restore();
      }else{
        const planet=b.cat==="planet",r=k*(b.moon?7:planet?5:b.deep?3.6:Math.max(1.1,2.85-.55*b.mag));
        const tint=b.color;
        ctx.globalAlpha=.64+.36*g;
        if(marked||planet||b.mag<1.6){
          const beam=ctx.createRadialGradient(x,y,0,x,y,r*4.6);
          beam.addColorStop(0,tint+"aa");beam.addColorStop(.34,tint+"40");beam.addColorStop(1,tint+"00");
          circle(ctx,x,y,r*4.6,beam);
        }
        ctx.globalAlpha=1;
        if(b.deep){
          for(let j=0;j<8;j++)circle(ctx,x+Math.sin(j*7)*r,y+Math.cos(j*9)*r,1,"#cfd8ff");
        }else if(b.moon){
          drawMoon(ctx,x,y,r,moonPhase(S.t));
        }else{
          circle(ctx,x,y,r,tint);
          if(marked||b.mag<1.5)circle(ctx,x,y,r*.62,"#fffefa");
          if(planet)strokeCircle(ctx,x,y,r+2.7,tint+"a0");
          else if(b.mag<1.25){
            ctx.strokeStyle="#ffffff99";ctx.lineWidth=.85;ctx.beginPath();
            ctx.moveTo(x-r*2.35,y);ctx.lineTo(x+r*2.35,y);ctx.moveTo(x,y-r*2.35);ctx.lineTo(x,y+r*2.35);ctx.stroke();
          }
        }
      }
    }
    ctx.restore();
    for(const id of this.paints.keys())if(!satIds.has(id))this.paints.delete(id);
    circle(ctx,c,c,3,"#f7f4ff");strokeCircle(ctx,c,c,6,"#baaeffad");
    this.drawLabels(ctx,w,R,labels);
  },
  drawLabels(ctx,w,R,labels){
    const c=w/2,small=w<440;
    // Leave the two altitude labels clear, even near the North Star.
    const placed=[R/3,2*R/3].map(r=>({x:c+5,y:c-r-4,w:19}));
    ctx.textAlign="left";ctx.lineJoin="round";ctx.lineWidth=3.4;
    const priority=l=>l.sel?-10:l.b.cat==="planet"?-5:l.b.rank??90;
    for(const hit of labels.sort((a,b)=>priority(a)-priority(b))){
      const {x,y,b,sel}=hit,planet=b.cat==="planet",important=sel||planet;
      const size=(small?11:12)+(important?1:0);
      ctx.font=(important?"600 ":"500 ")+size+"px Inter, sans-serif";
      const text=b.name,tw=ctx.measureText(text).width,offset=(important?13:8);
      const spots=[[x+offset,y+4],[x-tw-offset,y+4],[x-tw/2,y-offset],[x-tw/2,y+offset+size]];
      for(const s of [-1,1])for(const t of [-1,1])spots.push([x+(s===1?offset:-tw-offset),y+4+15*t]);
      const fits=(a,d)=>Math.hypot(Math.abs(a+tw/2-c)+tw/2,Math.abs(d-size/2+2-c)+size/2)<=R-2;
      const free=(a,d)=>!placed.some(r=>a<r.x+r.w+6&&a+tw+6>r.x&&Math.abs(d-r.y)<size+4);
      const clear=(a,d)=>!this.hits.some(h=>h!==hit&&h.x>a-3&&h.x<a+tw+3&&h.y>d-size-3&&h.y<d+6);
      let pos=spots.find(([a,d])=>fits(a,d)&&free(a,d)&&clear(a,d))||spots.find(([a,d])=>fits(a,d)&&free(a,d));
      if(!pos&&!important)continue;
      if(!pos)pos=[Math.min(Math.max(3,x-tw/2),w-tw-3),y+(y<c?23:-14)];
      const [a,d]=pos;
      hit.box={x:a,y:d,w:tw};placed.push(hit.box);
      ctx.strokeStyle="#0b112ad9";ctx.strokeText(text,a,d);
      ctx.fillStyle=sel?"#ffda9d":planet?"#ffe3ae":b.cat==="con"?"#d7c6ff":b.cat==="sat"?"#8cf5dd":"#ecf1ff";
      ctx.fillText(text,a,d);
      if(sel){ctx.lineWidth=1.5;strokeCircle(ctx,x,y,10,"#ffda9d");ctx.lineWidth=3.4}
    }
  },
  tap(e){
    const r=this.cv.getBoundingClientRect(),px=e.clientX-r.left,py=e.clientY-r.top;
    let best=null,bd=18;
    for(const h of this.hits){
      const box=h.box;
      if(box&&px>=box.x-2&&px<=box.x+box.w+2&&py>=box.y-13&&py<=box.y+4){best=h;break}
      const d=Math.hypot(h.x-px,h.y-py)-(h.b.cat==="planet"?5:0)-(h.b.rank<99?2:0);
      if(d<bd){bd=d;best=h}
    }
    if(!best)return;
    const {type,id}=best.b.sel;
    if(isSel(type,id))deselect();else openObject(type,id);
  }
};
function sunAltAt(t){const s=sunPos(t);return altaz(s.ra,s.dec,t,S.lat,S.lon).alt}
const satTime=()=>S.live?nowOrDusk():S.t;
