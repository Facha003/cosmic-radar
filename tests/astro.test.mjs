// Checks for the astronomy math against known sky events. Run: node tests/astro.test.mjs
import {readFileSync} from "node:fs";
import vm from "node:vm";

const root=new URL("../",import.meta.url);
const code=["js/data.js","js/astro.js","js/events.js","js/aurora.js","js/dark.js"].map(f=>readFileSync(new URL(f,root),"utf8")).join("\n;\n");
const A=vm.runInContext(code+"\n;({STARS,CONS,altaz,planetPos,moonPhase,nightWindow,magLat,kpNeeded,skyVerdict,bestUpcoming,lpDecode,lpCell,lpRatio,lpMag,lpLevel,starsByEye,darkCandidates,worthTheDrive,bestStops,stopName})",vm.createContext({}));

let failed=0;
function check(name,ok,detail){
  console.log(`${ok?"ok  ":"FAIL"} ${name}${detail?` (${detail})`:""}`);
  if(!ok)failed++;
}
const at=iso=>Date.parse(iso);
const OSLO=[59.91,10.75],NYC=[40.71,-74.01],SYD=[-33.87,151.21],TROMSO=[69.65,18.96];

// Polaris sits within a degree of the celestial pole, so its altitude ≈ your latitude
for(const [name,[lat,lon]] of [["Oslo",OSLO],["New York",NYC],["Sydney",SYD]]){
  const p=A.STARS.polaris,alt=A.altaz(p[2]*15,p[3],at("2026-10-20T22:00Z"),lat,lon).alt;
  check(`Polaris altitude ≈ latitude in ${name}`,Math.abs(alt-lat)<1.2,`${alt.toFixed(2)}° vs ${lat}°`);
}

// Orion is a winter constellation
const ori=A.CONS.Ori.c;
const janAlt=A.altaz(ori.ra,ori.dec,at("2027-01-15T03:00Z"),...NYC).alt,julAlt=A.altaz(ori.ra,ori.dec,at("2027-07-15T03:00Z"),...NYC).alt;
check("Orion is up on a January evening in New York",janAlt>30,`${janAlt.toFixed(1)}°`);
check("Orion is down on a July evening in New York",julAlt<0,`${julAlt.toFixed(1)}°`);

// Planets: oppositions and Venus passing the Sun
const el=(p,iso)=>A.planetPos(p,at(iso)).elong;
check("Saturn at opposition, 2026-10-04",el("saturn","2026-10-04T00:00Z")>175,`${el("saturn","2026-10-04T00:00Z").toFixed(1)}°`);
check("Jupiter at opposition, 2026-01-10",el("jupiter","2026-01-10T00:00Z")>175,`${el("jupiter","2026-01-10T00:00Z").toFixed(1)}°`);
check("Venus near the Sun, 2026-10-24",el("venus","2026-10-24T00:00Z")<8,`${el("venus","2026-10-24T00:00Z").toFixed(1)}°`);

// Full Moon of 26 October 2026
const ph=A.moonPhase(at("2026-10-26T04:00Z"));
check("Full Moon on 2026-10-26",ph.illum>.95,`${Math.round(ph.illum*100)}% lit, ${ph.name}`);

// Oslo gets fully dark around 8:15 PM on 20 October
const w=A.nightWindow(at("2026-10-20T12:00Z"),...OSLO,"Europe/Oslo");
const dusk=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Oslo"}).format(new Date(w.dusk));
const [h,m]=dusk.split(":").map(Number);
check("Oslo dark from about 20:15 on 2026-10-20",Math.abs(h*60+m-(20*60+15))<=20,dusk);

// Aurora: Kp needed matches common experience, and never rises as you go north
const need=([lat,lon])=>A.kpNeeded(A.magLat(lat,lon));
// These three are regression checks for the tuned KP_LINE table: they use the same numbers it was
// tuned to, so they catch accidental changes but are not independent validation of the table.
check("Oslo needs about Kp 4",need(OSLO)>=3.5&&need(OSLO)<=5,need(OSLO).toFixed(1));
check("Tromsø needs about Kp 1 or less",need(TROMSO)<=1.5,need(TROMSO).toFixed(1));
check("New York needs about Kp 7–8",need(NYC)>=7&&need(NYC)<=8.5,need(NYC).toFixed(1));
let mono=true;for(let ml=40;ml<75;ml+=.5)if(A.kpNeeded(ml+.5)>A.kpNeeded(ml)+1e-9)mono=false;
check("Kp needed never rises further north",mono);

// Tonight's verdict: never promise a good night without a cloud forecast
const dark={quality:"full",moonIllum:0,moonUp:0};
const unknown=A.skyVerdict({...dark,avgCloud:null}).label;
check("No cloud forecast: not called a great or good night",unknown!=="Great night for stars"&&unknown!=="Good night for stars",unknown);
const twilight=A.skyVerdict({quality:"nautical",moonIllum:0,moonUp:0,avgCloud:null}).label;
check("No cloud forecast, never fully dark: not called dark enough",!twilight.includes("Dark enough"),twilight);
const clear=A.skyVerdict({...dark,avgCloud:0}).label;
check("Clear, dark, Moon down: great night",clear==="Great night for stars",clear);
const overcast=A.skyVerdict({...dark,avgCloud:100}).label;
check("Overcast, dark, Moon down: poor or fair night",overcast==="Poor night"||overcast==="Fair night",overcast);
const RANK=["Great night for stars","Good night for stars","Fair night","Poor night"];
const moonlit=A.skyVerdict({quality:"full",moonIllum:1,moonUp:1,avgCloud:0}).label;
check("Bright Moon up all night is worse than the Moon down",RANK.indexOf(moonlit)>RANK.indexOf(clear),`${moonlit} vs ${clear}`);

// A rolling night should follow the observer's sky, including either side of 06:00.
const winter=A.nightWindow(at("2026-12-13T05:15Z"),...OSLO,"Europe/Oslo");
check("Oslo at 06:15 in December still belongs to the previous night",winter.dusk<at("2026-12-13T05:15Z")&&winter.dawn>at("2026-12-13T05:15Z"));
const summer=A.nightWindow(at("2026-06-13T09:45Z"),...NYC,"America/New_York");
check("New York after dawn but before 06:00 points to tonight",summer.dusk>at("2026-06-13T09:45Z"));
const polar=A.nightWindow(at("2026-06-21T11:00Z"),...TROMSO,"Europe/Oslo");
check("Midnight sun in Tromsø cannot get a good sky rating",polar.quality==="none"&&A.skyVerdict({...dark,quality:polar.quality,avgCloud:0}).cls==="st-poor");
const track=[{t:1,alt:88},{t:2,alt:43},{t:3,alt:55},{t:4,alt:10}];
check("Preview targets the highest remaining point",A.bestUpcoming(track,2)===3);
check("No jump when only low targets remain",A.bestUpcoming(track,4)===null);

// Light pollution: pack a made-up tile the way the atlas does, then read it back
const grid=new Int16Array(360000);
for(let row=0;row<600;row++)for(let c=0;c<600;c++)grid[600*row+c]=Math.round(200+90*Math.sin(row/37)*Math.cos(c/53));
const packed=new Int8Array(360001);
packed[0]=grid[0]>>7;packed[1]=grid[0]&127;
for(let row=0;row<600;row++){
  if(row)packed[600*row+1]=grid[600*row]-grid[600*(row-1)];
  for(let c=1;c<600;c++)packed[600*row+c+1]=grid[600*row+c]-grid[600*row+c-1];
}
const unpacked=A.lpDecode(packed);
check("Light pollution tile survives packing and unpacking",grid.every((v,i)=>v===unpacked[i]));
// Tile numbers and cells follow the atlas's own viewer
const osloCell=A.lpCell(59.913,10.752),sydCell=A.lpCell(...SYD);
check("Oslo and Sydney are in the right tiles",osloCell.tile==="39_25"&&sydCell.tile==="67_7",`${osloCell.tile}, ${sydCell.tile}`);
check("Oslo is in the right cell",osloCell.i===600*Math.floor(4.913*120)+Math.floor(.752*120));
check("Svalbard is outside the atlas",A.lpCell(78.2,15.6)===null);
check("Both sides of the date line stay on the map",A.lpCell(-17,179.99).tile==="72_10"&&A.lpCell(-17,-179.99).tile==="1_10");
check("A natural sky is 22 mag/arcsec²",A.lpMag(A.lpRatio(0))===22);
// 2025 atlas readings: Oslo center 45.8 times natural, Hardangervidda 0.045
const city=A.starsByEye(A.lpMag(45.8)),wild=A.starsByEye(A.lpMag(.045));
check("A few hundred stars at most in central Oslo, thousands on Hardangervidda",city>50&&city<400&&wild>3000&&wild<5000,`${city} vs ${wild}`);
check("Levels: Oslo very bright, Hardangervidda truly dark",A.lpLevel(45.8).name==="Very bright sky"&&A.lpLevel(.045).name==="Truly dark sky");
let fewer=true;for(let m=16;m<22;m+=.1)if(A.starsByEye(m+.1)<A.starsByEye(m))fewer=false;
check("A darker sky never shows fewer stars",fewer);
// A lone city whose glow fades with distance: go outward, and never past the limit
const glowAt=(la,lo)=>18+Math.min(4,Math.hypot((la-60)*111,(lo-11)*55)/25);
const bands=A.darkCandidates(60,11,glowAt);
check("Dark places come from all four distance bands",bands.length===4&&bands.every(b=>b.length>=8&&b.length<=12));
check("Candidates get darker with distance",bands.every((b,i)=>!i||b[0].mag>bands[i-1][0].mag),bands.map(b=>b[0].mag.toFixed(1)).join(", "));
check("Nothing suggested beyond 100 km",bands.flat().every(c=>c.d<=100));
check("No data gives no suggestions",A.darkCandidates(60,11,()=>null).every(b=>b.length===0));
// Perfectly dark open sea to the east must not crowd out the land to the west
const coast=A.darkCandidates(60,11,(la,lo)=>lo>11?22:glowAt(la,lo));
check("Dark sea on one side still leaves places on the other",coast.every(b=>b.some(c=>c.lon<11)));
const kept=A.worthTheDrive([{d:50,mag:20.9},{d:10,mag:19.2},{d:30,mag:19.3},{d:20,mag:20.2},{d:5,mag:18.1}],18).map(p=>p.d);
check("Farther places are kept only when they're clearly darker",kept.join()==="10,20,50",kept.join(", "));
const spot=(n,kind,north,east=0,lit=false)=>({n,kind,lat:60+north/111.2,lon:11+east/55.6,lit});
const names=list=>A.bestStops(list,60,11,glowAt).map(s=>s.n).join(", ");
check("A trailhead beats a school car park",names([spot("Skar","Parking",25),spot("Hurdal skole","Parking",26)])==="Skar");
check("A viewpoint you can park at beats the car park below it",names([spot("Utsikten","Viewpoint",25.5),spot("Skar","Parking",25)])==="Utsikten");
check("A viewpoint with no parking loses to a car park",names([spot("Toppen","Viewpoint",28),spot("Skar","Parking",25)])==="Skar");
check("Directions go to the parking near a viewpoint",Math.abs(A.bestStops([spot("Utsikten","Viewpoint",25.5),spot("Skar","Parking",25)],60,11,glowAt)[0].park.lat-(60+25/111.2))<1e-9);
check("Each distance band gets its own stop",names([spot("A","Parking",10),spot("B","Parking",30),spot("C","Parking",60),spot("D","Parking",90),spot("Too far","Parking",120)])==="A, B, C, D");
check("A dull or missing name uses the nearest village",A.stopName(spot("P2","Parking",25),[spot("Far","",40),spot("Skar","",26)])==="Parking near Skar"&&A.stopName(spot(null,"Viewpoint",25),[])==="Unnamed viewpoint");

console.log(failed?`\n${failed} check(s) failed`:"\nAll checks passed");
process.exit(failed?1:0);
