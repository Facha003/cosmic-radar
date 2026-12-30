/* ---------- Dark skies ---------- */
// How bright the night sky is here, and where nearby it's darker.
// Data: David Lorenz's Light Pollution Atlas, a model of the artificial glow straight overhead made from
// VIIRS satellite data. Tiles are 5° x 5° with 600 x 600 cells (about 1 km), from 65°S to 75°N.
const LP_YEAR=2025,LP_TILES=`https://djlorenz.github.io/astronomy/binary_tiles/${LP_YEAR}/binary_tile_`;
const LP_CELLS=120; // per degree
const DARK_KM=100;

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
function starsByEye(mag){
  const lim=Math.max(0,Math.min(6.99,7.93-5*Math.log10(10**(4.316-mag/5)+1))),i=Math.floor(lim);
  const n=STARS_TO[i]*(STARS_TO[i+1]/STARS_TO[i])**(lim-i)/2,step=10**Math.floor(Math.log10(n))/2;
  return Math.round(n/step)*step;
}

// The darkest cell in each compass direction, for each distance band. Going by direction means open sea
// or a roadless mountain on one side can't hide the good places on the other.
// magAt(lat,lon) gives sky brightness or null; only cells of at least `min` count.
const DARK_BANDS=[[2,15],[15,35],[35,65],[65,DARK_KM]],DARK_WAYS=[8,12,12,12];
function darkCandidates(lat,lon,magAt,min=0){
  const kx=111.2*Math.max(.05,Math.cos(lat*D2R)),out=DARK_BANDS.map(()=>[]);
  for(let a=-DARK_KM/111.2;a<=DARK_KM/111.2;a+=1/60)for(let o=-DARK_KM/kx*1.1;o<=DARK_KM/kx*1.1;o+=1.85/kx){
    const la=lat+a,lo=norm(lon+o+180)-180,d=distKm(lat,lon,la,lo),b=DARK_BANDS.findIndex(([from,to])=>d>=from&&d<to);
    if(b<0)continue;
    const mag=magAt(la,lo);
    if(mag==null||mag<min)continue;
    const way=Math.floor(bearing(lat,lon,la,lo)/360*DARK_WAYS[b]),score=mag-.006*d;
    if(!out[b][way]||score>out[b][way].score)out[b][way]={lat:la,lon:lo,d,mag,score};
  }
  return out.map(b=>b.filter(Boolean).sort((p,q)=>q.score-p.score));
}
// Keep places in order of distance, and only when each one is clearly darker than here and than the closer ones
function worthTheDrive(places,here){
  const out=[];let best=here+.1;
  for(const p of places.filter(Boolean).sort((a,b)=>a.d-b.d))if(p.mag>=best+.2){out.push(p);best=p.mag}
  return out;
}

// Somewhere you can stop, from OpenStreetMap. Both searches return {stops, places}, where places are
// villages and farms used to name the stops that have no name of their own.
const STOP_KIND={viewpoint:"Viewpoint",picnic_site:"Picnic site",parking:"Parking"};
// One Overpass query covers 5 km around every candidate. Private, customer and indoor parking is left out.
// It refuses quick repeats, so the last try waits a moment.
const OVERPASS=[["https://overpass-api.de/api/interpreter",0],["https://overpass.private.coffee/api/interpreter",0],["https://overpass-api.de/api/interpreter",2500]];
async function overpassStops(cells){
  const stop='nwr[~"^(tourism|amenity)$"~"^(viewpoint|picnic_site|parking)$"][access!~"^(private|no|customers|permit|military)$"][parking!~"underground|multi|street|lane|rooftop|garage|carport"]';
  const place='node[place~"^(town|village|hamlet|suburb|locality|isolated_dwelling|farm)$"][name]';
  const data="[out:json][timeout:15];"+cells.map(c=>{
    const at=`${c.lat.toFixed(4)},${c.lon.toFixed(4)}`;
    return `${stop}(around:5000,${at});out tags center 50;${place}(around:6000,${at});out 12;`;
  }).join("");
  for(const [host,wait] of OVERPASS)try{
    if(wait)await new Promise(r=>setTimeout(r,wait));
    const j=await getJSON(host,18000,{method:"POST",body:new URLSearchParams({data})});
    if(!j.elements.length&&j.remark)continue; // it ran out of time
    const all=j.elements.map(e=>({n:e.tags.name||null,place:!!e.tags.place,kind:STOP_KIND[e.tags.tourism]||"Parking",lat:e.lat??e.center.lat,lon:e.lon??e.center.lon,lit:e.tags.lit==="yes"}));
    return {stops:all.filter(x=>!x.place),places:all.filter(x=>x.place)};
  }catch(e){}
  return null;
}
// Backup: Photon, two lookups per distance band since it slows down when asked too often
async function photonStops(bands){
  const found=await Promise.all(bands.flatMap(b=>b.slice(0,2)).map(async c=>{
    try{
      const j=await getJSON(`https://photon.komoot.io/reverse?lat=${c.lat.toFixed(4)}&lon=${c.lon.toFixed(4)}&limit=15&radius=10&osm_tag=tourism:viewpoint&osm_tag=tourism:picnic_site&osm_tag=amenity:parking`,9000);
      return j.features.map(({properties:p,geometry:g})=>({n:p.name||null,near:p.locality||p.district||p.city,kind:STOP_KIND[p.osm_value]||"Parking",lat:g.coordinates[1],lon:g.coordinates[0],lit:false}));
    }catch(e){return null}
  }));
  return found.every(f=>!f)?null:{stops:found.flat().filter(Boolean),places:[]};
}
// "P2" or "Parkering" says nothing, so use the nearest named place instead
const DULL_NAME=/^(p ?\d*|parkering(splass)?|parking( lot)?|car ?park|viewpoint|utsikt(spunkt)?|rasteplass|picnic (site|area))$/i;
function stopName(s,places){
  if(s.n&&!DULL_NAME.test(s.n.trim()))return s.n;
  const near=places.map(p=>({n:p.n,d:distKm(s.lat,s.lon,p.lat,p.lon)})).sort((a,b)=>a.d-b.d)[0];
  const name=near&&near.d<8?near.n:s.near;
  return name?`${s.kind} near ${name}`:`Unnamed ${s.kind.toLowerCase()}`;
}
// Car parks that are lit, private or awkward to stand in at night
const POOR_STOP=/skole|school|barnehage|kindergarten|sykehus|hospital|kirke|church|sent(er|rum)|cent(er|re)\b|mall\b|hotell?\b|butikk|\b(rema|kiwi|coop|extra|meny|spar)\b/i;
// The best stop in each distance band. Darkness decides, then whether you can get there: a viewpoint
// with parking within 1 km is ideal, one without is probably a hike.
function bestStops(stops,lat,lon,magAt){
  const parks=stops.filter(s=>s.kind==="Parking"),best=DARK_BANDS.map(()=>null);
  for(const s of stops){
    const d=distKm(lat,lon,s.lat,s.lon),b=DARK_BANDS.findIndex(([lo,hi])=>d>=lo&&d<hi),mag=b<0?null:magAt(s.lat,s.lon);
    if(mag==null)continue;
    let park=null,walk=0,score=mag-.006*d-(s.n?0:.15)-(s.lit?.2:0)-(POOR_STOP.test(s.n||"")?.4:0);
    if(s.kind!=="Parking"){
      walk=null;
      for(const p of parks){const w=distKm(s.lat,s.lon,p.lat,p.lon);if(w<=1&&(walk==null||w<walk)){walk=w;park={lat:p.lat,lon:p.lon}}}
      score+=park?.15:-.6;
    }
    if(!best[b]||score>best[b].score)best[b]={n:s.n,near:s.near,kind:s.kind,lat:s.lat,lon:s.lon,d,mag,park,walk,score};
  }
  return best.filter(Boolean);
}

const Dark={
  open:false,tiles:new Map(),picks:null,state:"",key:"",clouds:null,lastDraw:0,hits:[],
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
    Object.assign(this,{picks:null,heat:null,clouds:null,state:"",hereState:"loading"});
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
    else this.loadClouds();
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
    // The same search still holds if you've only moved a little
    const saved=store.get("sky-dark1");
    let list=null;
    if(saved&&saved.year===LP_YEAR&&Date.now()-saved.t<30*864e5&&distKm(S.lat,S.lon,saved.lat,saved.lon)<2)list=saved.list;
    else{
      const mag=(a,o)=>this.magAt(a,o),bands=darkCandidates(S.lat,S.lon,mag,here+.3);
      this.toward=bands.flat().filter(c=>c.mag>here+.5).sort((a,b)=>a.d-b.d)[0]||null;
      const found=bands.some(b=>b.length)?await overpassStops(bands.flat())||await photonStops(bands):{stops:[],places:[]};
      if(!mine())return;
      if(!found){this.state="error";this.render();return}
      list=worthTheDrive(bestStops(found.stops,S.lat,S.lon,mag),here).map(p=>({...p,n:stopName(p,found.places)}));
      if(list.length)store.set("sky-dark1",{year:LP_YEAR,t:Date.now(),lat:S.lat,lon:S.lon,list});
    }
    this.picks=worthTheDrive(list.map(p=>({...p,mag:this.magAt(p.lat,p.lon)??p.mag,d:distKm(S.lat,S.lon,p.lat,p.lon),b:bearing(S.lat,S.lon,p.lat,p.lon)})),here);
    this.state="ok";this.render();this.loadClouds();
  },
  // Cloud cover at each place during tonight's dark hours. A dark place under clouds is no use.
  async loadClouds(){
    if(!this.picks?.length||(this.clouds&&Date.now()-this.clouds.t<30*60000))return;
    const key=this.key,p=this.picks;
    try{
      const j=await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${p.map(x=>x.lat.toFixed(3))}&longitude=${p.map(x=>x.lon.toFixed(3))}&hourly=cloud_cover&timeformat=unixtime&timezone=UTC&past_days=1&forecast_days=3`,9000);
      if(key!==this.key)return;
      this.clouds={t:Date.now(),rows:[].concat(j).map(q=>q.hourly.time.map((t,i)=>({t:t*1000,c:q.hourly.cloud_cover[i]})).filter(h=>Number.isFinite(h.c)))};
      this.render();
    }catch(e){}
  },
  cloudAt(i){
    const rows=(this.clouds?.rows[i]||[]).filter(h=>h.t>=S.win.dusk&&h.t<=S.win.dawn);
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
      if(S.label!==HERE||distKm(S.lat,S.lon,la,lo)>.5)setLoc(la,lo,S.label===HERE?S.tz:browserTz,HERE);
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
    $("dRadarNote").textContent=this.heat?(Compass.heading!=null?"The top is the way your phone points. ":"")+"Orange is glow from towns. The darker the area, the more stars."
      +(this.picks?.length?" Numbers match the list.":""):this.state==="loading"?"Loading the light pollution map…":"";
    this.lastDraw=0;
  },
  renderPicks(mag){
    const el=$("dSpots"),wait=t=>`<li class="note">${t}</li>`;
    this.best=-1;$("dBar").classList.remove("two");
    if(this.hereState==="outside"){el.innerHTML=wait("The atlas stops at 75° north and 65° south.");return}
    if(this.state==="error"){
      const t=this.toward;
      el.innerHTML=wait(mag==null?"The light pollution map couldn't load.":"The place search is busy."+(t?` The sky gets clearly darker about ${Math.round(t.d)} km ${dir8(bearing(S.lat,S.lon,t.lat,t.lon))} of here.`:""))
        +'<li><button class="btn small" id="dRetry" type="button">Try again</button></li>';
      $("dRetry").onclick=()=>{if(mag==null)this.loadHere();this.loadPicks()};return;
    }
    if(!this.picks||mag==null){el.innerHTML=wait("Looking for darker places near you…");return}
    if(!this.picks.length){el.innerHTML=wait(mag>=21.4?"You're already somewhere dark. Stay put and give your eyes 20 minutes.":`Nowhere we can point to within ${DARK_KM} km is clearly darker than here.`);return}
    const here=starsByEye(mag),clouds=this.picks.map((_,i)=>this.cloudAt(i));
    // Darker is better, but 10 km more driving costs 0.15 magnitudes and a fully clouded sky costs 1.5
    const value=this.picks.map((p,i)=>p.mag-.015*p.d-.015*(clouds[i]??50));
    this.best=value.indexOf(Math.max(...value));
    $("dBar").classList.add("two");
    $("dBar").style.setProperty("--best",Math.max(1.5,(22-this.picks[this.best].mag)/5*100).toFixed(1)+"%");
    el.innerHTML=this.picks.map((p,i)=>{
      const n=starsByEye(p.mag),x=n/here,more=x>=1.95?`${x>=10?Math.round(x):+x.toFixed(1)}× the stars`:`${Math.round((x-1)*100)}% more stars`;
      const c=clouds[i],to=p.park||p; // drive to the parking when the view is a short walk away
      return `<li class="spot darkSpot${i===this.best?" best":""}" data-i="${i}" tabindex="-1"><span class="num" aria-hidden="true">${i+1}</span>
        <div><span class="spotName">${esc(p.n)}</span>${i===this.best?`<span class="tag">Best pick${clouds.some(q=>q!=null&&q<=70)?" tonight":""}</span>`:""}
        <span class="gain">${more}</span>
        <span class="note way"><svg data-b="${p.b.toFixed(0)}" aria-hidden="true"><use href="#i-arrow"/></svg><span>${Math.round(p.d)} km ${DIRS_S[Math.round(p.b/45)%8*2]} · ${p.kind}${p.kind==="Parking"?"":p.park?`, park ${Math.max(50,Math.round(p.walk*20)*50)} m away`:", no parking mapped"}${c==null?"":` · ${Math.round(c)}% cloud`}</span></span></div>
        <a class="btn small" href="https://www.google.com/maps/dir/?api=1&amp;destination=${to.lat.toFixed(5)},${to.lon.toFixed(5)}" target="_blank" rel="noopener" aria-label="Directions to ${esc(p.n)}">Go</a></li>`;
    }).join("")+(clouds.every(q=>q!=null&&q>70)?wait("It looks cloudy at all of these tonight, so save them for a clear night."):"")+wait("Distances are in a straight line. Check that the place is open and that you can park before you drive.");
    this.turn();
  },
  // Point the list's arrows the way you'd walk when the phone compass is on
  turn(){
    this.lastDraw=0;
    if(this.open)$("dSpots").querySelectorAll("[data-b]").forEach(a=>a.style.transform=`rotate(${Math.round(a.dataset.b-(Compass.heading||0))}deg)`);
  },

  /* radar */
  // City glow around you, north up, painted once per place
  paintHeat(){
    const N=240,cv=document.createElement("canvas");cv.width=cv.height=N;
    const ctx=cv.getContext("2d"),img=ctx.createImageData(N,N);
    const RAMP=[[0,70,74,150,0],[.12,92,72,150,70],[.3,160,82,110,150],[.55,240,140,76,205],[.8,255,205,130,235],[1,255,246,224,250]];
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){
      const e=((x+.5)/N*2-1)*DARK_KM,n=(1-(y+.5)/N*2)*DARK_KM;
      if(Math.hypot(e,n)>DARK_KM*1.01)continue;
      const lat=S.lat+n/111.2,mag=this.magAt(lat,S.lon+e/(111.2*Math.max(.02,Math.cos((S.lat+lat)/2*D2R))));
      if(mag==null)continue;
      const v=Math.max(0,Math.min(1,(22-mag)/4.6));
      let i=1;while(i<RAMP.length-1&&RAMP[i][0]<v)i++;
      const [a,b]=[RAMP[i-1],RAMP[i]],f=(v-a[0])/(b[0]-a[0]);
      for(let k=0;k<4;k++)img.data[4*(y*N+x)+k]=a[k+1]+(b[k+1]-a[k+1])*f;
    }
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
    drawScope(ctx,w,R,{rot,now,rings:[{r:25*k,dash:true,label:"25 km"},{r:50*k,strong:true,label:"50 km"},{r:75*k,dash:true,label:"75 km"}],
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
