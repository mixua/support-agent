// Mac: node mux.cjs <out dir> <dest.mp4>  -> narration (say, Samantha) at timeline offsets over silent.mp4
const fs=require('fs'),path=require('path'),os=require('os'),{execFileSync:x}=require('child_process');
const out=path.resolve(process.argv[2]||'out'),dest=path.resolve(process.argv[3]);
const S=JSON.parse(fs.readFileSync(path.join(__dirname,'sentences.json'))),byId=Object.fromEntries(S.map(s=>[s.id,s]));
const T=JSON.parse(fs.readFileSync(path.join(out,'timeline.json')));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mux-'));let ins=[],fc='',lab='';
T.sentences.forEach((e,i)=>{const s=byId[e.id]||e,a=path.join(tmp,e.id+'.aiff'),w=path.join(tmp,e.id+'.wav');
 x('say',['-v','Samantha','-r','180','-o',a,s.say||s.caption||e.caption]);
 x('ffmpeg',['-y','-loglevel','error','-i',a,'-ar','48000','-ac','1',w]);
 const ms=Math.round(e.start*1000);ins.push('-i',w);fc+=`[${i+1}:a]adelay=${ms}|${ms}[a${i}];`;lab+=`[a${i}]`});
fs.writeFileSync(path.join(tmp,'fc.txt'),fc+`${lab}amix=inputs=${T.sentences.length}:normalize=0:duration=longest,apad[m]`);
x('ffmpeg',['-y','-loglevel','error','-i',path.join(out,'silent.mp4'),...ins,'-filter_complex_script',path.join(tmp,'fc.txt'),'-map','0:v','-map','[m]','-c:v','copy','-c:a','aac','-b:a','160k','-ar','48000','-t',String(T.total.toFixed(3)),'-movflags','+faststart',dest],{stdio:'inherit'});
console.log('wrote',dest);
