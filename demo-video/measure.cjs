// Mac only: node measure.cjs  -> fills "dur" (seconds) in sentences.json from the Samantha TTS. Re-run after editing any text.
const fs=require('fs'),{execFileSync:x}=require('child_process'),os=require('os'),path=require('path');
const f=path.join(__dirname,'sentences.json'),L=JSON.parse(fs.readFileSync(f)),t=fs.mkdtempSync(path.join(os.tmpdir(),'meas-'));
for(const s of L){const a=path.join(t,s.id+'.aiff');x('say',['-v','Samantha','-r','180','-o',a,s.say||s.caption]);
 s.dur=+(+x('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',a])).toFixed(3)}
fs.writeFileSync(f,JSON.stringify(L,null,1));console.log('total audio',L.reduce((a,s)=>a+s.dur,0).toFixed(1),'s')
