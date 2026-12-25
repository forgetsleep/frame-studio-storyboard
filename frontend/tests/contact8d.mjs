import {chromium} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
const dir=os.homedir()+'/FrameStudioAI/results/8D'
const b=await chromium.launch({channel:'chrome'})
const p=await b.newPage({viewport:{width:1200,height:670}})
for(const name of ['before','after']){
 if(!fs.existsSync(dir+'/'+name))continue
 const shots=fs.readdirSync(dir+'/'+name).filter(f=>/^1.*png$/.test(f))
 const html='<meta charset="utf-8"><style>body{margin:0;display:grid;align-content:start;grid-template-columns:1fr 1fr 1fr;gap:6px;background:#ffffff}img{width:100%}</style>'+shots.slice(0,6).map(f=>'<img src="'+name+'/'+f+'">').join('')
 fs.writeFileSync(dir+'/'+name+'.html',html)
 await p.goto('file://'+dir+'/'+name+'.html')
 await p.screenshot({path:dir+'/'+name+'.png',clip:{x:0,y:0,width:1200,height:452}})
}
await b.close()
