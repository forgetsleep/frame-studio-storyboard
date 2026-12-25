"""Compare local Ollama on the studio's Chinese storyboard prompt. Results contain only synthetic briefs."""
import fcntl
import json, pathlib, urllib.request, time, sys
out = pathlib.Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
source = (pathlib.Path(__file__).resolve().parent.parent/'backend/src/main/java/com/videoworkflow/controller/StudioChatController.java').read_text()
system='\n'.join(s.strip() for s in source.split('String instruction = """')[1].split('"""')[0].strip().splitlines()).replace('%d','6')
keys=['title','desc','voice','size','camera']
shot=dict(type='object', additionalProperties=False,required=keys,properties={k:{'type':'string'} for k in keys})
schema=dict(type='object',additionalProperties=False,required=['reply','shots'],properties=dict(reply={'type':'string'},shots=dict(type='array',items=shot,minItems=6,maxItems=6)))
briefs=[
'一人用手机在窗边演示手冲咖啡，面向第一次冲咖啡的人。首镜展示常见错误，第三镜解释怎样闷蒸，末镜给出可照做的总结。每镜旁白不超过16个汉字。',
'拍一条关于毕业告别的无旁白短片。只在一间空教室拍，不能出现人脸。用一张车票贯穿全片，结尾呼应开头，镜头之间要有动作衔接。',
'拍一人出演的短剧，地点只有家中玄关。主角以为朋友忘了生日，直到最后一镜才揭示门口的礼物。前五镜不能出现礼物或包装盒，避免说教。']
def call(path,data=None):
 req=urllib.request.Request('http://127.0.0.1:11434/api/'+path,data=None if data is None else json.dumps(data,ensure_ascii=False).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(req,timeout=240) as r:return json.load(r)
for tag in ['4b','8b']:
 model='qwen3:'+tag
 for _ in range(540):
  if any(m['name']==model for m in call('tags')['models']):break
  time.sleep(5)
 else:raise RuntimeError(model+' missing')
 lock=(out/"run.lock").open("w")
 fcntl.flock(lock,fcntl.LOCK_EX)
 for i,q in enumerate(briefs):
  file=out/(tag+str(i)+'.json')
  if file.exists():continue
  payload=dict(message=q,platform='抖音',count=6,seconds=30,muted=i==1,context='{}')
  body=dict(model=model,stream=False,think=False,format=schema,options=dict(num_ctx=8192,temperature=0.4,seed=42),messages=[dict(role='system',content=system),dict(role='user',content=json.dumps(payload,ensure_ascii=False,separators=(',',':')))])
  start=time.monotonic()
  r=call('chat',body)
  metrics=dict(model=model,case=i+1,wall=round(time.monotonic()-start,2),load=round(r['load_duration']/1e9,2),tokens=r['eval_count'],tps=round(r['eval_count']*1e9/r['eval_duration'],1))
  print(metrics,flush=True)
  file.write_text(json.dumps(dict(metrics=metrics,input=payload,answer=json.loads(r['message']['content'])),ensure_ascii=False,indent=2))

 lock.close()
