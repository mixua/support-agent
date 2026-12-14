// node mux.cjs <dir> <dest.mp4>   puts <dir>/wav/<id>.wav on <dir>/out/silent.mp4 (OUT=<dir> for a CI artifact). Keep wav/ from the same tts.py run as the recording.
const fs=require('fs'),path=require('path'),os=require('os'),{execFileSync:x}=require('child_process');
const dir=path.resolve(process.argv[2]||'.'),out=path.resolve(process.env.OUT||path.join(dir,'out')),dest=path.resolve(process.argv[3]);
const T=JSON.parse(fs.readFileSync(path.join(out,'timeline.json')));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mux-'));let ins=[],fc='',lab='';
T.sentences.forEach((e,i)=>{const a=path.join(dir,'wav',e.id+'.wav'),w=path.join(tmp,e.id+'.wav');
 x('ffmpeg',['-y','-loglevel','error','-i',a,'-ar','48000','-ac','1',w]);
 const ms=Math.round(e.start*1000);ins.push('-i',w);fc+=`[${i+1}:a]adelay=${ms}|${ms}[a${i}];`;lab+=`[a${i}]`});
fs.writeFileSync(path.join(tmp,'fc.txt'),fc+`${lab}amix=inputs=${T.sentences.length}:normalize=0:duration=longest,loudnorm=I=-16:TP=-1.5,aresample=48000,apad[m]`);
x('ffmpeg',['-y','-loglevel','error','-i',path.join(out,'silent.mp4'),...ins,'-filter_complex_script',path.join(tmp,'fc.txt'),'-map','0:v','-map','[m]','-c:v','copy','-c:a','aac','-b:a','160k','-ar','48000','-t',String(T.total.toFixed(3)),'-movflags','+faststart',dest],{stdio:'inherit'});
console.log('wrote',dest);
