"""Local-only SDXL worker. Read one validated drawing request on stdin."""
import hashlib, base64, io, json, math, re, secrets, sys, time, uuid
from pathlib import Path
from urllib.request import build_opener, ProxyHandler, Request
from urllib.parse import urlencode
from PIL import Image, ImageDraw, ImageFilter, ImageStat, ImageOps

# The worker is started with python -I, which omits the script directory.
sys.path.insert(0,str(Path(__file__).resolve().parent))
import control
import pose
root = Path.home() / "FrameStudioAI/ComfyUI"
client = build_opener(ProxyHandler({}))
base = "http://127.0.0.1:8188/api/"

def request(url, body=None, timeout=12):
    req = Request(url, data=json.dumps(body).encode() if body else None,
                  headers={"Content-Type": "application/json"})
    with client.open(req, timeout=timeout) as response:
        return json.load(response)

def translate(text):
    if not re.search(r'[\u3400-\u9fff]', text):
        return text[:650]
    result = request("http://127.0.0.1:11434/api/generate", {
        "model":"qwen3:4b","stream":False,"think":False,"keep_alive":"2m",
        "options":{"seed":41,"temperature":0,"num_predict":150},
        "system":"Translate visual descriptions to short English SDXL prompt phrases only. Preserve location, color, subject, shot size and style. Prioritize explicitly requested changes. No commentary, no markdown, under 55 words.",
        "prompt":text[:1800]}, 75)["response"].strip()
    result=re.sub(r"[一-鿿]+", " ", result).strip()
    if not re.search("[A-Za-z]",result) or re.search(r'[\u3400-\u9fff]',result):
        raise ValueError("translation")
    return result

def dimensions(ratio):
    ratio=max(.4,min(2.5,ratio))
    if abs(ratio-16/9)<.001: return (896,504)
    if abs(ratio-9/16)<.001: return (504,896)
    return tuple(round(math.sqrt(400000*r)/8)*8 for r in (ratio,1/ratio))

def harmonize(image, reference):
    """Limit contrast and color drift without copying objects into the new shot."""
    stats=ImageStat.Stat(image.convert("RGB"))
    target=ImageStat.Stat(reference.convert("RGB"))
    channels=[]
    for i,channel in enumerate(image.convert("RGB").split()):
        gain=max(.62,min(1.25,target.stddev[i]/max(1,stats.stddev[i])))
        offset=max(-32,min(32,target.mean[i]-stats.mean[i]))
        channels.append(channel.point([max(0,min(255,round(
            stats.mean[i]+(value-stats.mean[i])*(.2+.8*gain)+.7*offset))) for value in range(256)]))
    return Image.merge("RGB",channels).convert("RGBA")

def draw(p, files):
    area=p.get("area") or []
    graph=json.loads(Path(__file__).with_name("medium.json" if area else "cold.json").read_text())
    def params(i): return graph[str(i)]["inputs"]
    def save(img):
        path=root/'input'/('huijing-'+uuid.uuid4().hex+'.png')
        files.append(path)
        img.save(path)
        return path.name
    text=(p.get("edit") or "").strip()
    if not area or not text:
        text=(text+" "+p["prompt"]).strip()
    identity="" if area else (p.get("continuity") or "").strip()
    shared=translate(identity) if identity else ""
    action=translate(text)
    view=control.framing(p) if not area else ""
    kind, cue = ("","") if area or p.get("image") else pose.intent(text)
    if kind:
        action = cue + ", " + action
    params(2)["text"]=", ".join(filter(None,[view,action,shared]))
    params(5)["cfg"]=5.0
    refs=p.get("references") or []
    params(3)["text"]="watermark, logo, letters, blurry, distorted, "+translate(p.get("negative") or "")
    params(5)["seed"]=int.from_bytes(hashlib.sha256(identity.encode()).digest()[:6],"big") if identity and not area else secrets.randbits(48)
    if kind:
        params(3)["text"] += ", extra limbs, duplicate person, split screen, picture frame"
        if kind == "hands":
            params(3)["text"] += ", face, full body, camera lens"
        # Keep character attributes in the first CLIP window across action changes.
        if kind == "hands":
            if identity:
                params(5)["seed"] = int.from_bytes(hashlib.sha256((identity+"|"+kind).encode()).digest()[:6],"big")
    if shared and not area and kind != "hands":
        # Preserve the same appearance tokens and noise seed across pose changes.
        character=shared.strip(" .,").replace("(", "").replace(")", "")[:260]
        params(2)["text"]=", ".join(filter(None,[view, f"({character}:1.12)",action]))
        params(5)["seed"]=int.from_bytes(hashlib.sha256(identity.encode()).digest()[:6],"big")
    if refs and not area:
        data=base64.b64decode(refs[0].split(",",1)[1],validate=True)
        ref=Image.open(io.BytesIO(data),formats=["PNG","JPEG","WEBP"])
        if ref.width*ref.height>16000000: raise ValueError("reference size")
        ref=ImageOps.exif_transpose(ref).convert("RGB")
        ref.thumbnail((1024,1024), Image.Resampling.LANCZOS)
        guide=ImageOps.pad(ref,(640,640),color=tuple(int(x) for x in ImageStat.Stat(ref).mean))
        control.reference(graph,save(guide),"close" in view)
        if kind == "reach":
            graph["14"]["inputs"].update(weight=.51,start_at=.28,end_at=.91)
        elif kind:
            # Allow the composition to form before injecting the reference appearance.
            graph["14"]["inputs"].update(weight=.24 if kind=="hands" else .66,
                                          start_at=.28 if kind=="hands" else .31,end_at=.91 if kind=="hands" else .94)
    if p.get("image"):
        data=base64.b64decode(p["image"].split(",",1)[1],validate=True)
        original=Image.open(io.BytesIO(data),formats=["PNG","JPEG","WEBP"])
        if original.width*original.height>16000000: raise ValueError("size")
        original=original.convert("RGBA")
        # Zoom into the selection with surrounding context for small objects.
        crop=(0,0,*original.size)
        if area:
            l,t,r,b=[x/100 for x in area]
            w,h=original.size
            span=max(64,max((1-l-r)*w,(1-t-b)*h)*2.15)
            cw,ch=min(w,round(span)),min(h,round(span))
            x=max(0,min(w-cw,round((1+l-r)*w/2-cw/2)))
            y=max(0,min(h-ch,round((1+t-b)*h/2-ch/2)))
            crop=(x,y,x+cw,y+ch)
        context=original.crop(crop)
        size=dimensions(context.width/context.height)
        graph["8"]={"class_type":"LoadImage","inputs":{"image":save(context.convert("RGB").resize(size))}}
        if area:
            l,t,r,b=[x/100 for x in area]
            mask=Image.new("L",original.size)
            ImageDraw.Draw(mask).rectangle((round(l*original.width),round(t*original.height),
                round((1-r)*original.width)-1,round((1-b)*original.height)-1),fill=255)
            outline=p.get("outline") or []
            if outline:
                contour=Image.new("L",original.size)
                points=[(round(x*w/100),round(y*h/100)) for x,y in zip(outline[::2],outline[1::2])]
                ImageDraw.Draw(contour).polygon(points,fill=255)
                mask=Image.composite(contour, Image.new("L",original.size),mask)
                if not mask.getbbox(): raise ValueError("empty mask")
            params(4)["grow_mask_by"]=4
            params(9)["image"]=save(mask.crop(crop).resize(size,Image.Resampling.NEAREST))
            control.inpaint(graph,p.get("strength") or .8)
        else:
            if p.get("preserveLayout"): control.layout(graph)
            graph["4"]={"class_type":"VAEEncode","inputs":{"pixels":["8",0],"vae":["1",2]}}
            params(5)["denoise"]=.72
    else:
        a,b=map(int,(p.get("ratio") or "16:9").split(":"))
        w,h=dimensions(a/b)
        params(4).update(width=w,height=h)
        pose.apply(graph,kind,view,w,h,save)
    graph["7"]={"class_type":"PreviewImage","inputs":{"images":["6",0]}}
    graph.pop("10",None)
    uid=request(base+"prompt",{"prompt":graph})["prompt_id"]
    deadline=time.monotonic()+175
    while time.monotonic()<deadline:
        time.sleep(.5)
        record=request(base+"history/"+uid).get(uid)
        if not record: continue
        item=record["outputs"]["7"]["images"][0]
        with client.open(base+"view?"+urlencode(item),timeout=10) as res:
            result=Image.open(io.BytesIO(res.read())).convert("RGBA")
        if p.get("image"):
            patch=result.resize(context.size,Image.Resampling.LANCZOS)
            result=original.copy()
            result.paste(patch,crop[:2])
            if area:
                radius=max(1,min(10,round(min((1-l-r)*w,(1-t-b)*h)*.025)))
                feather=mask.filter(ImageFilter.MinFilter(2*radius+1)).filter(ImageFilter.GaussianBlur(radius))
                result=Image.composite(result,original,Image.composite(feather,Image.new("L",mask.size),mask))
        elif refs and ref.width/ref.height>1.35:
            result=harmonize(result,ref)
        out=io.BytesIO()
        result.save(out,format="PNG")
        print("data:image/png;base64,"+base64.b64encode(out.getvalue()).decode())
        return
    raise TimeoutError()

if __name__=="__main__":
    files=[]
    try:
        draw(json.load(sys.stdin),files)
    finally:
        for f in files: f.unlink(missing_ok=True)
