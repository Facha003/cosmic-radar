/* ---------- Dark skies ---------- */
// How bright the night sky is here, and where nearby it's darker.
// Data: David Lorenz's Light Pollution Atlas, a model of the artificial glow straight overhead made from
// VIIRS satellite data. Tiles are 5° x 5° with 600 x 600 cells (about 1 km), from 65°S to 75°N.
const LP_YEAR=2025,LP_TILES=`https://djlorenz.github.io/astronomy/binary_tiles/${LP_YEAR}/binary_tile_`;
const LP_CELLS=120; // per degree
const DARK_KM=5; // how far away to look for a better spot

// Tiles are delta-coded: a 2-byte value in the southwest corner, then the change to each neighbour
function lpDecode(d){
  const g=new Int16Array(360000);
  let row=128*d[0]+d[1];
  for(let r=0;r<600;r++){
    if(r)row+=d[600*r+1];
    let v=g[600*r]=row;
    for(let c=1;c<600;c++)g[600*r+c]=v+=d[600*r+c+1];
  }
  return g;
}
// Which tile a place is in (counted from 1), and which cell of that tile. Null outside the atlas.
function lpCell(lat,lon){
  const x=norm(lon+180),y=lat+65,tx=Math.floor(x/5),ty=Math.floor(y/5);
  if(ty<0||ty>27)return null;
  return {tile:`${tx+1}_${ty+1}`,i:600*Math.floor((y-5*ty)*LP_CELLS)+Math.floor((x-5*tx)*LP_CELLS)};
}
// Artificial glow compared with a natural sky: 0 is untouched, 1 is twice as bright as nature
const lpRatio=v=>5/195*(Math.exp(.0195*v)-1);
// The same in magnitudes per square arcsecond, as a sky quality meter shows it. 22 is a natural sky.
const lpMag=ratio=>22-2.5*Math.log10(1+ratio);

// Limits from the New World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016). This isn't the
// Bortle scale, which is judged by eye at the spot.
const LP_LEVELS=[
  {max:.08,name:"Truly dark sky",cls:"st-good",see:"The Milky Way shows its full shape. It hardly gets better than this."},
  {max:.5,name:"Dark sky",cls:"st-good",see:"The Milky Way is easy to see, with a little glow near the horizon."},
  {max:3.95,name:"Some city glow",cls:"st-fair",see:"The Milky Way is faint and shows best straight up."},
  {max:17.2,name:"Bright sky",cls:"st-poor",see:"The Milky Way is washed out. Planets and brighter stars still show."},
  {max:Infinity,name:"Very bright sky",cls:"st-poor",see:"Your eyes can't fully adapt here. Go for the Moon, planets and the brightest stars."}
];
const lpLevel=ratio=>LP_LEVELS.find(l=>ratio<l.max);

// Rough number of stars above the horizon by eye on a clear night with no Moon.
// Faintest visible star from sky brightness, then how many stars in the whole sky are that bright (magnitude 0 to 7).
const STARS_TO=[4,15,48,171,513,1602,4800,14000];
function starCount(mag){
  const lim=Math.max(0,Math.min(6.99,7.93-5*Math.log10(10**(4.316-mag/5)+1))),i=Math.floor(lim);
  return STARS_TO[i]*(STARS_TO[i+1]/STARS_TO[i])**(lim-i)/2;
}
function starsByEye(mag){
  const n=starCount(mag),step=10**Math.floor(Math.log10(n))/2;
  return Math.round(n/step)*step;
}

// The list takes at most one place from each of these distances (km)
const DARK_BANDS=[[.3,1.5],[1.5,2.7],[2.7,3.9],[3.9,DARK_KM]];
// Keep places in order of distance, and only when each one is clearly darker than here and than the closer ones
function worthGoing(places,here){
  const out=[];let need=here+.2;
  for(const p of places.sort((a,b)=>a.d-b.d))if(p.mag>=need){out.push(p);need=p.mag+.12}
  return out;
}
// When nothing nearby is better: how far, and which way, until the sky is at least as dark as `min`
function nearestDarker(lat,lon,magAt,min){
  for(let d=DARK_KM;d<=60;d++)for(let b=0;b<360;b+=15){
    const la=lat+d*Math.cos(b*D2R)/111.2,m=magAt(la,lon+d*Math.sin(b*D2R)/(111.2*Math.max(.05,Math.cos(lat*D2R))));
    if(m!=null&&m>=min)return {d,b};
  }
  return null;
}

// Somewhere you can stop, from OpenStreetMap. Both searches return {stops, places}, where places are
// neighbourhoods and farms used to name the stops that have no name of their own.
const STOP_KIND={viewpoint:"Viewpoint",picnic_site:"Picnic site",beach:"Beach",parking:"Parking"};
// Private, customer and indoor parking is left out. Overpass refuses quick repeats, so the last try waits a moment.
const OVERPASS=[["https://overpass-api.de/api/interpreter",0],["https://overpass.private.coffee/api/interpreter",0],["https://overpass-api.de/api/interpreter",2500]];
async function overpassStops(lat,lon){
  const at=`${lat.toFixed(3)},${lon.toFixed(3)}`,ok='[access!~"^(private|no|customers|permit|military)$"]';
  const data=`[out:json][timeout:15];(nwr[tourism~"^(viewpoint|picnic_site)$"]${ok}(around:${DARK_KM*1000},${at});nwr[natural=beach]${ok}(around:${DARK_KM*1000},${at});`
    +`nwr[amenity=parking]${ok}[parking!~"underground|multi|street|lane|rooftop|garage|carport"](around:${DARK_KM*1000},${at}););out tags center 2500;`
    +`node[place~"^(town|village|hamlet|suburb|quarter|neighbourhood|locality|isolated_dwelling|farm)$"][name](around:${DARK_KM*1000+1000},${at});out 600;`;
  for(const [host,wait] of OVERPASS)try{
    if(wait)await new Promise(r=>setTimeout(r,wait));
    const j=await getJSON(host,18000,{method:"POST",body:new URLSearchParams({data})});
    if(!j.elements.length&&j.remark)continue; // it ran out of time
    const all=j.elements.map(e=>({n:e.tags.name||null,place:!!e.tags.place,kind:STOP_KIND[e.tags.tourism]||STOP_KIND[e.tags.natural]||"Parking",lat:e.lat??e.center.lat,lon:e.lon??e.center.lon,lit:e.tags.lit==="yes"}));
    return {stops:all.filter(x=>!x.place),places:all.filter(x=>x.place)};
  }catch(e){}
  return null;
}
// Backup: Photon, one lookup in each main direction since it slows down when asked too often
async function photonStops(lat,lon){
  const out=DARK_KM*.6,found=await Promise.all([0,90,180,270].map(async b=>{
    const la=lat+out*Math.cos(b*D2R)/111.2,lo=lon+out*Math.sin(b*D2R)/(111.2*Math.max(.05,Math.cos(lat*D2R)));
    try{
      const j=await getJSON(`https://photon.komoot.io/reverse?lat=${la.toFixed(3)}&lon=${lo.toFixed(3)}&limit=40&radius=${out}&osm_tag=tourism:viewpoint&osm_tag=tourism:picnic_site&osm_tag=natural:beach&osm_tag=amenity:parking`,9000);
      return j.features.map(({properties:p,geometry:g})=>({n:p.name||null,near:p.locality||p.district||p.city,kind:STOP_KIND[p.osm_value]||"Parking",lat:g.coordinates[1],lon:g.coordinates[0],lit:false}));
    }catch(e){return null}
  }));
  return found.every(f=>!f)?null:{stops:found.flat().filter(Boolean),places:[]};
}
// "P2" or "Parkering" says nothing, so use the nearest named place instead
const DULL_NAME=/^(p ?\d*|parkering(splass)?|parking( lot)?|car ?park|viewpoint|utsikt(spunkt)?|rasteplass|picnic (site|area)|bord|strand|beach)$/i;
function stopName(s,places){
  if(s.n&&!DULL_NAME.test(s.n.trim()))return s.n;
  const near=places.map(p=>({n:p.n,d:distKm(s.lat,s.lon,p.lat,p.lon)})).sort((a,b)=>a.d-b.d)[0];
  const name=near&&near.d<8?near.n:s.near;
  return name?`${s.kind} near ${name}`:`Unnamed ${s.kind.toLowerCase()}`;
}
// Places that are usually floodlit, busy or awkward to stand in at night
const POOR_STOP=/skole|school|barnehage|kindergarten|sykehus|hospital|kirke|church|idrett|stadion|stadium|arena|innfart|park.?(and|&).?ride|naturist|sent(er|rum)|cent(er|re)\b|mall\b|hotell?|butikk|\b(rema|kiwi|coop|extra|meny|spar)\b/i;
// The best stop in each distance band. Darkness decides, then the open view at a viewpoint, beach or picnic site.
// One of those with no parking within 1 km is probably on an island or a long hike, so it ranks lower.
function bestStops(stops,lat,lon,magAt){
  const parks=stops.filter(s=>s.kind==="Parking"),best=DARK_BANDS.map(()=>null);
  for(const s of stops){
    const d=distKm(lat,lon,s.lat,s.lon),b=DARK_BANDS.findIndex(([lo,hi])=>d>=lo&&d<hi),mag=b<0?null:magAt(s.lat,s.lon);
    if(mag==null)continue;
    const open=s.kind!=="Parking",score=mag-.04*d-(s.n?0:.08)-(s.lit?.2:0)-(POOR_STOP.test(s.n||"")?.4:0)
      +(!open?0:parks.some(p=>distKm(s.lat,s.lon,p.lat,p.lon)<=1)?.12:-.4);
    if(!best[b]||score>best[b].score)best[b]={n:s.n,near:s.near,kind:s.kind,lat:s.lat,lon:s.lon,d,mag,score};
  }
  return best.filter(Boolean);
}

const Dark={
  open:false,tiles:new Map(),picks:null,state:"",key:"",lastDraw:0,hits:[],
  init(){
    this.cv=$("darkRadar");watchOnScreen(this,this.cv);
    this.cv.addEventListener("click",e=>this.tap(e));
    $("glow").onclick=()=>{showTab("dark");window.scrollTo({top:0,behavior:reduceMotion()?"auto":"smooth"})};
    $("dLocate").onclick=()=>this.locate();
    // Browsers block location inside the claude.ai copy
    $("dLocate").hidden=!navigator.geolocation||window.self!==window.top;
    requestAnimationFrame(t=>this.frame(t));
  },

  /* atlas */
  loadTile(id){
    if(!this.tiles.has(id))this.tiles.set(id,{grid:null,ready:this.fetchTile(id).then(g=>{this.tiles.get(id).grid=g},e=>{this.tiles.delete(id);throw e})});
    return this.tiles.get(id).ready;
  },
  // Kept on the device, so the map still works at a dark place with no signal
  async fetchTile(id){
    const url=LP_TILES+id+".dat.gz";
    let box=null,res=null;
    try{box=await caches.open("sky-lp-"+LP_YEAR);res=await box.match(url)}catch(e){}
    if(!res){
      const ctrl=new AbortController(),to=setTimeout(()=>ctrl.abort(),15000);
      try{
        res=await fetch(url,{signal:ctrl.signal});
        if(!res.ok)throw new Error(res.status);
        res=new Response(await res.arrayBuffer());
      }finally{clearTimeout(to)}
      try{await box?.put(url,res.clone())}catch(e){}
    }
    const raw=await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    if(raw.byteLength!==360001)throw new Error("Unexpected light pollution tile");
    return lpDecode(new Int8Array(raw));
  },
  ratioAt(lat,lon){
    const c=lpCell(lat,lon),g=c&&this.tiles.get(c.tile)?.grid;
    return g?lpRatio(g[c.i]):null;
  },
  magAt(lat,lon){const r=this.ratioAt(lat,lon);return r==null?null:lpMag(r)},
  // Every tile the radar's circle touches
  area(){
    const dLat=DARK_KM/111.2,dLon=Math.min(5,DARK_KM/(111.2*Math.max(.05,Math.cos(S.lat*D2R)))*1.1),ids=new Set();
    for(const a of [-dLat,0,dLat])for(const o of [-dLon,0,dLon]){const c=lpCell(S.lat+a,S.lon+o);if(c)ids.add(c.tile)}
    return [...ids];
  },

  /* a new observing place */
  move(){
    this.key=`${S.lat},${S.lon}`;
    Object.assign(this,{picks:null,heat:null,state:"",hereState:"loading"});
    this.render();this.loadHere();
    if(this.open)this.show();
  },
  async loadHere(){
    const key=this.key,c=lpCell(S.lat,S.lon);
    if(!c){this.hereState="outside";this.render();return}
    this.hereState="loading";
    try{await this.loadTile(c.tile);if(key===this.key)this.hereState="ok"}
    catch(e){if(key===this.key)this.hereState="error"}
    if(key===this.key)this.render();
  },
  async show(){
    this.open=true;this.render();this.locate(true);
    if(this.hereState==="error")this.loadHere();
    if(!this.picks&&this.state!=="loading")await this.loadPicks();
  },
  async loadPicks(){
    const key=this.key,mine=()=>key===this.key;
    if(!lpCell(S.lat,S.lon))return;
    this.state="loading";this.render();
    await Promise.all(this.area().map(id=>this.loadTile(id).catch(()=>{})));
    if(!mine())return;
    const here=this.magAt(S.lat,S.lon);
    if(here==null){this.state="error";this.render();return}
    this.heat=this.paintHeat();this.render(); // the map is ready before the places are
    this.toward=nearestDarker(S.lat,S.lon,(a,o)=>this.magAt(a,o),here+.5);
    // The same search still holds if you've only moved a little
    const saved=store.get("sky-dark2");
    let list=null;
    if(saved&&saved.year===LP_YEAR&&saved.km===DARK_KM&&Date.now()-saved.t<30*864e5&&distKm(S.lat,S.lon,saved.lat,saved.lon)<.4)list=saved.list;
    else{
      const found=await overpassStops(S.lat,S.lon)||await photonStops(S.lat,S.lon);
      if(!mine())return;
      if(!found){this.state="error";this.render();return}
      list=worthGoing(bestStops(found.stops,S.lat,S.lon,(a,o)=>this.magAt(a,o)),here).map(p=>({...p,n:stopName(p,found.places)}));
      if(list.length)store.set("sky-dark2",{year:LP_YEAR,km:DARK_KM,t:Date.now(),lat:S.lat,lon:S.lon,list});
    }
    this.picks=list.map(p=>({...p,d:distKm(S.lat,S.lon,p.lat,p.lon),b:bearing(S.lat,S.lon,p.lat,p.lon)}));
    this.state="ok";this.render();
  },
  // Cloud cover here during tonight's dark hours, or null. Within a few km it's the same everywhere.
  cloud(){
    const rows=(S.wx||[]).filter(h=>h.t>=S.win.dusk&&h.t<=S.win.dawn);
    return rows.length?rows.reduce((a,h)=>a+h.c,0)/rows.length:null;
  },

  /* where the phone is */
  // Quiet: follow along only when you already chose your own location and the browser still allows it
  async locate(quiet=false){
    if($("dLocate").hidden||this.locating)return;
    if(quiet){
      if(S.label!==HERE||Date.now()-(this.fixAt||0)<5*60000)return;
      try{if((await navigator.permissions.query({name:"geolocation"})).state!=="granted")return}catch(e){return}
    }
    const token=++locationRequest,note=$("dLocNote"),button=$("dLocate");
    this.locating=true;button.disabled=true;if(!quiet)note.textContent="Finding you…";
    navigator.geolocation.getCurrentPosition(p=>{
      this.locating=false;button.disabled=false;
      if(token!==locationRequest)return;
      note.textContent="";this.fixAt=Date.now();
      const {latitude:la,longitude:lo}=p.coords;
      if(S.label!==HERE||distKm(S.lat,S.lon,la,lo)>.2)setLoc(la,lo,S.label===HERE?S.tz:browserTz,HERE);
      else if(!quiet)note.textContent="You're up to date.";
    },err=>{
      this.locating=false;button.disabled=false;
      if(!quiet)note.textContent=err.code===1?"Location is off for this site. Allow it in your browser, or pick a city at the top.":"Couldn't get a fix. Try again.";
    },{enableHighAccuracy:true,timeout:15000,maximumAge:30000});
  },

  /* text */
  render(){
    if(!S.win)return;
    const ratio=this.ratioAt(S.lat,S.lon),mag=ratio==null?null:lpMag(ratio),level=ratio==null?null:lpLevel(ratio);
    const missing=this.hereState==="outside"?"No light pollution data this close to the pole":this.hereState==="error"?"Light pollution data couldn't load":"Checking light pollution…";
    const at=m=>Math.max(1.5,Math.min(98.5,(22-m)/5*100)).toFixed(1)+"%";
    // strip on the Sky radar tab
    $("glowLevel").textContent=level?level.name:missing;
    $("glowLevel").className=level?level.cls:"";
    $("glowHint").textContent=level?`About ${starsByEye(mag).toLocaleString("en")} stars by eye. ${ratio<.5?"See the map.":"Find darker places."}`:"Open the dark sky radar";
    $("glowBar").toggleAttribute("hidden",!level);
    if(level)$("glowBar").style.setProperty("--at",at(mag));
    if(!this.open)return;

    $("dWhere").textContent=S.label;
    $("dLocate").lastElementChild.textContent=S.label===HERE?"Update":"Locate me";
    $("dLocate").classList.toggle("primary",S.label!==HERE);
    $("dLevel").textContent=level?level.name:missing;
    $("dLevel").className="chanceLbl "+(level?level.cls:"");
    $("dStars").textContent=level?starsByEye(mag).toLocaleString("en"):"–";
    $("dSee").textContent=level?level.see:"";
    $("dBar").toggleAttribute("hidden",!level);
    $("dMag").textContent=level?`${mag.toFixed(1)} mag/arcsec². A natural sky is 22.`:"";
    if(level)$("dBar").style.setProperty("--at",at(mag));
    // What tonight's Moon and season do to it
    const w=S.win,mp=Math.round(S.phase.illum*100);
    const moon=S.moonSet&&(!S.moonRise||S.moonSet<S.moonRise)?`until ${fmt(S.moonSet)}`:S.moonRise?`from ${fmt(S.moonRise)}`:"all night";
    $("dMoon").textContent=w.quality==="none"?"The sky doesn't get dark tonight, so even dark places won't show many stars."
      :mp>=40&&S.moonUp>=.05?`The Moon is ${mp}% lit and up ${moon}. It hides faint stars everywhere while it's up.`:"";

    this.renderPicks(mag);
    $("dRadarNote").textContent=this.heat?(Compass.heading!=null?"The top is the way your phone points. ":"")+"Brighter means more city glow. Head for the darker side."
      +(this.picks?.length?" Numbers match the list.":""):this.state==="loading"?"Loading the light pollution map…":"";
    this.lastDraw=0;
  },
  renderPicks(mag){
    const el=$("dSpots"),wait=t=>`<li class="note">${t}</li>`;
    this.best=-1;$("dBar").classList.remove("two");
    if(this.hereState==="outside"){el.innerHTML=wait("The atlas stops at 75° north and 65° south.");return}
    const t=this.toward,hint=t?` The sky gets clearly darker about ${t.d} km ${dir8(t.b)} of here.`:"";
    if(this.state==="error"){
      el.innerHTML=wait(mag==null?"The light pollution map couldn't load.":"The place search is busy."+hint)
        +'<li><button class="btn small" id="dRetry" type="button">Try again</button></li>';
      $("dRetry").onclick=()=>{if(mag==null)this.loadHere();this.loadPicks()};return;
    }
    if(!this.picks||mag==null){el.innerHTML=wait("Looking for darker places near you…");return}
    if(!this.picks.length){el.innerHTML=wait(mag>=21.4?"You're already somewhere dark. Stay put and give your eyes 20 minutes.":`Nowhere within ${DARK_KM} km is clearly darker than here.`+hint);return}
    // Darker is better, but each extra km costs 0.08 magnitudes
    const value=this.picks.map(p=>p.mag-.08*p.d),cloud=this.cloud();
    this.best=value.indexOf(Math.max(...value));
    $("dBar").classList.add("two");
    $("dBar").style.setProperty("--best",Math.max(1.5,(22-this.picks[this.best].mag)/5*100).toFixed(1)+"%");
    el.innerHTML=this.picks.map((p,i)=>{
      const x=starCount(p.mag)/starCount(mag),more=x>=1.95?`${x>=10?Math.round(x):+x.toFixed(1)}× the stars`:`${Math.round((x-1)*20)*5}% more stars`;
      return `<li class="spot darkSpot${i===this.best?" best":""}" data-i="${i}" tabindex="-1"><span class="num" aria-hidden="true">${i+1}</span>
        <div><span class="spotName">${esc(p.n)}</span>${i===this.best?'<span class="tag">Best pick</span>':""}
        <span class="gain">${more}</span>
        <span class="note way"><svg data-b="${p.b.toFixed(0)}" aria-hidden="true"><use href="#i-arrow"/></svg><span>${p.d.toFixed(1)} km ${DIRS_S[Math.round(p.b/45)%8*2]} · ${p.kind}</span></span></div>
        <a class="btn small" href="https://www.google.com/maps/dir/?api=1&amp;destination=${p.lat.toFixed(5)},${p.lon.toFixed(5)}" target="_blank" rel="noopener" aria-label="Directions to ${esc(p.n)}">Go</a></li>`;
    }).join("")+(cloud>70?wait(`Tonight looks ${Math.round(cloud)}% cloudy, so save these for a clear night.`):"")+wait("Distances are in a straight line. Check that the place is open before you go.");
    this.turn();
  },
  // Point the list's arrows the way you'd walk when the phone compass is on
  turn(){
    this.lastDraw=0;
    if(this.open)$("dSpots").querySelectorAll("[data-b]").forEach(a=>a.style.transform=`rotate(${Math.round(a.dataset.b-(Compass.heading||0))}deg)`);
  },

  /* radar */
  // Cells are about 1 km, so blend between them to avoid a blocky map
  smoothMag(lat,lon){
    const y=lat*LP_CELLS-.5,x=lon*LP_CELLS-.5,r=Math.floor(y),c=Math.floor(x),fy=y-r,fx=x-c;
    const at=(a,b)=>this.magAt((r+a+.5)/LP_CELLS,(c+b+.5)/LP_CELLS),m=[at(0,0),at(0,1),at(1,0),at(1,1)];
    return m.includes(null)?this.magAt(lat,lon):(m[0]*(1-fx)+m[1]*fx)*(1-fy)+(m[2]*(1-fx)+m[3]*fx)*fy;
  },
  // City glow around you, north up, painted once per place. The colour is mostly how a spot compares with the rest
  // of the circle, since a few km only changes the glow a little, and it stays dim enough to use outside at night.
  paintHeat(){
    const N=160,cv=document.createElement("canvas");cv.width=cv.height=N;
    const ctx=cv.getContext("2d"),img=ctx.createImageData(N,N),mags=new Float32Array(N*N).fill(NaN);
    const RAMP=[[0,70,74,150,0],[.12,92,72,150,70],[.3,160,82,110,150],[.55,240,140,76,205],[.8,255,205,130,235],[1,255,246,224,250]];
    let dark=0,bright=99;
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){
      const e=((x+.5)/N*2-1)*DARK_KM,n=(1-(y+.5)/N*2)*DARK_KM;
      if(Math.hypot(e,n)>DARK_KM*1.02)continue;
      const lat=S.lat+n/111.2,mag=this.smoothMag(lat,S.lon+e/(111.2*Math.max(.02,Math.cos((S.lat+lat)/2*D2R))));
      if(mag==null)continue;
      mags[y*N+x]=mag;dark=Math.max(dark,mag);bright=Math.min(bright,mag);
    }
    const span=Math.max(1,dark-bright);
    mags.forEach((mag,p)=>{
      if(Number.isNaN(mag))return;
      const v=Math.max(0,Math.min(1,.28*(22-mag)/4.6+.5*(dark-mag)/span));
      let i=1;while(i<RAMP.length-1&&RAMP[i][0]<v)i++;
      const [a,b]=[RAMP[i-1],RAMP[i]],f=(v-a[0])/(b[0]-a[0]);
      for(let k=0;k<4;k++)img.data[4*p+k]=a[k+1]+(b[k+1]-a[k+1])*f;
    });
    ctx.putImageData(img,0,0);return cv;
  },
  frame(now){
    requestAnimationFrame(t=>this.frame(t));
    if(document.hidden||$("paneDark").hidden||!this.onScreen)return;
    const still=reduceMotion()||Radar.paused;
    if(still?this.lastDraw:now-this.lastDraw<FRAME_MS)return;
    this.lastDraw=now;this.draw(still?null:now);
  },
  draw(now){
    const {ctx,w}=sizeCanvas(this.cv),c=w/2,R=faceRadius(w),k=R/DARK_KM,rot=Compass.heading||0;
    drawScope(ctx,w,R,{rot,now,rings:[1,2,3,4].map(n=>({r:n*k,dash:n%2>0,strong:n===2,label:n%2?"":n+" km"})),
      under:()=>{
        if(!this.heat)return;
        ctx.save();ctx.beginPath();ctx.arc(c,c,R,0,TAU);ctx.clip();
        ctx.translate(c,c);ctx.rotate(-rot*D2R);ctx.imageSmoothingQuality="high";
        ctx.drawImage(this.heat,-R,-R,2*R,2*R);ctx.restore();
      }});
    this.hits=[];
    ctx.textAlign="center";ctx.textBaseline="middle";
    (this.picks||[]).forEach((p,i)=>{
      const t=(p.b-rot)*D2R,r=Math.min(p.d,DARK_KM)*k,x=c+Math.sin(t)*r,y=c-Math.cos(t)*r,best=i===this.best;
      ctx.lineWidth=2;circle(ctx,x,y,best?13:11,best?"#67eac0":"#0d1226");strokeCircle(ctx,x,y,best?13:11,best?"#e7fff7":"#67eac0");
      ctx.font=`700 ${best?14:12}px Inter, sans-serif`;ctx.fillStyle=best?"#062219":"#9ff5da";ctx.fillText(i+1,x,y+.5);
      this.hits.push({x,y,i});
    });
    ctx.textBaseline="alphabetic";ctx.lineWidth=3;
    circle(ctx,c,c,5,"#fff");strokeCircle(ctx,c,c,6.5,"#0b112ae0");
  },
  tap(e){
    const r=this.cv.getBoundingClientRect(),near=this.hits.map(h=>({i:h.i,d:Math.hypot(h.x-e.clientX+r.left,h.y-e.clientY+r.top)})).sort((a,b)=>a.d-b.d)[0];
    if(!near||near.d>26)return;
    const row=$("dSpots").querySelector(`[data-i="${near.i}"]`);
    row.focus({preventScroll:true});row.scrollIntoView({block:"center",behavior:reduceMotion()?"auto":"smooth"});
  }
};
