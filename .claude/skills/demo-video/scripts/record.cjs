// node record.cjs <dir>   (BASE_URL, GAP=0.8)   <dir> has sentences.json + scenes.cjs  -> <dir>/out/{silent.mp4,timeline.json,png/,run.log}
// Exit 1 when a scene check failed (the video is still written).
const {chromium}=require('playwright-core');
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process');
const BASE=process.env.BASE_URL||'http://localhost:3000';
const GAP=+(process.env.GAP||.8);
const DIR=path.resolve(process.argv[2]||'.'),SC=require(path.join(DIR,'scenes.cjs'));
const OUT=path.join(DIR,'out'),FR=path.join(OUT,'.frames');
const S=JSON.parse(fs.readFileSync(path.join(DIR,'sentences.json')));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const asserts=[];const logLines=[];
const log=m=>{logLines.push(m);console.log(m)};
const check=(ok,msg)=>{if(!ok){asserts.push(msg);log('ASSERT '+msg)}};
(async()=>{
if(SC.before)await SC.before(BASE);
fs.rmSync(OUT,{recursive:true,force:true});fs.mkdirSync(FR,{recursive:true});fs.mkdirSync(path.join(OUT,'png'));
const b=await chromium.launch({...(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'chrome'}),args:['--no-sandbox','--disable-dev-shm-usage']});
const c=await b.newContext({viewport:{width:1920,height:1080},deviceScaleFactor:1,bypassCSP:true});
await c.addInitScript({path:path.join(__dirname,'overlay.js')});
const p=await c.newPage();
const cdp=await c.newCDPSession(p);const frames=[];
cdp.on('Page.screencastFrame',f=>{const i=frames.length;fs.writeFileSync(path.join(FR,String(i).padStart(6,'0')+'.jpg'),Buffer.from(f.data,'base64'));frames.push(f.metadata.timestamp);cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})});
await p.goto(BASE);if(SC.ready)await p.waitForSelector(SC.ready);await sleep(300);
await cdp.send('Page.startScreencast',{format:'jpeg',quality:92,maxWidth:1920,maxHeight:1080,everyNthFrame:1});
await sleep(900);

let mx=960,my=560;
const ease=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;
async function moveTo(x,y,steps=25){const x0=mx,y0=my;for(let i=1;i<=steps;i++){const t=ease(i/steps);await p.mouse.move(x0+(x-x0)*t,y0+(y-y0)*t);await sleep(18)}mx=x;my=y}
const eh=l=>l.first().elementHandle({timeout:15000});
async function scrollTo(l,ms){const h=await eh(l);return p.evaluate(([e,m])=>__ov.scroll(e,m),[h,ms||600])}
async function hl(l){const h=await eh(l);await p.evaluate(e=>__ov.hl(e),h)}
async function show(l){await scrollTo(l);await sleep(150);await hl(l)}
async function click(l){await scrollTo(l,500);const bx=await l.first().boundingBox();await moveTo(bx.x+bx.width/2,bx.y+bx.height/2);await sleep(120);await p.mouse.down();await sleep(70);await p.mouse.up()}
const frac=(dur,f)=>sleep(dur*1000*f);
const {actions:A={},beforeBeat:PRE={}}=await SC.scenes({p,BASE,log,check,sleep,moveTo,eh,scrollTo,hl,show,click,frac});
const tl=[];let prevBeat=0;
for(const s of S){
  if(s.beat!==prevBeat&&prevBeat){await sleep(900);if(PRE[s.beat])await PRE[s.beat]().catch(e=>{check(false,`pre-beat ${s.beat}: ${e.message.split('\n')[0]}`)});await sleep(300)}
  prevBeat=s.beat;
  await p.evaluate(()=>__ov.hl(null));
  const start=Date.now()/1000;tl.push({id:s.id,beat:s.beat,caption:s.caption,start,dur:s.dur});
  await Promise.all([sleep((s.dur+(/[,:]$/.test(s.caption)?.35:GAP))*1000),(async()=>{try{if(A[s.id])await A[s.id](s.dur)}catch(e){check(false,`${s.id}: ${e.message.split('\n')[0]}`)}})()]);
  await p.screenshot({path:path.join(OUT,'png',s.id+'.png')}).catch(()=>{});
}
const end=Date.now()/1000;await sleep(1000);
await cdp.send('Page.stopScreencast');await b.close();

const t0=frames[0],last=tl[tl.length-1];
const total=Math.max(end+1,last.start+last.dur+1.5)-t0;
let l='ffconcat version 1.0\n';
for(let i=0;i<frames.length;i++){const nx=i+1<frames.length?frames[i+1]:t0+total;l+=`file '.frames/${String(i).padStart(6,'0')}.jpg'\nduration ${Math.max(.001,nx-frames[i]).toFixed(4)}\n`}
l+=`file '.frames/${String(frames.length-1).padStart(6,'0')}.jpg'\n`;
fs.writeFileSync(path.join(OUT,'list.txt'),l);
execFileSync('ffmpeg',['-y','-loglevel','error','-f','concat','-safe','0','-i',path.join(OUT,'list.txt'),'-vf','fps=30,format=yuv420p','-c:v','libx264','-profile:v','high','-preset','medium','-crf','16','-r','30','-movflags','+faststart','-t',total.toFixed(3),path.join(OUT,'silent.mp4')],{stdio:'inherit'});
fs.writeFileSync(path.join(OUT,'timeline.json'),JSON.stringify({total,sentences:tl.map(e=>({...e,start:+(e.start-t0).toFixed(3)}))},null,1));
fs.writeFileSync(path.join(OUT,'run.log'),logLines.join('\n')+'\n');
fs.rmSync(FR,{recursive:true,force:true});fs.rmSync(path.join(OUT,'list.txt'));
console.log(`done: ${frames.length} frames, ${total.toFixed(1)} s, ${asserts.length} assertion(s) failed`);
process.exit(asserts.length?1:0);
})().catch(e=>{console.error(e);process.exit(2)});
