"""8D local conditioning graphs. Paths and node types are fixed on the server."""
from pathlib import Path
import re

MODELS=Path.home()/"FrameStudioAI/ComfyUI/models"
ADAPTER="ip-adapter-plus_sdxl_vit-h.safetensors"
VISION="huijing-vit-h.safetensors"
CANNY="control-lora-canny-rank128.safetensors"
HEAD="fooocus_inpaint_head.pth"
PATCH="inpaint_v26.fooocus.patch"

def node(kind, **inputs):
    return {"class_type":kind,"inputs":inputs}

def framing(p):
    # An explicit direction in the shot takes precedence over an auto-filled size.
    sizes={"大特写":"extreme close-up","特写":"close up, tight crop","近景":"close medium shot","中景":"waist-up medium shot","全景":"full body, head to toe","极远景":"extreme wide establishing shot","远景":"long shot"}
    angles={"低位仰拍":"ground-level low angle","正面":"front view","右前方":"three-quarter view from right","右侧":"right profile","右后方":"rear right angle","背面":"rear view","左后方":"rear left angle","左侧":"left profile","左前方":"three-quarter view from left","俯拍":"high angle","鸟瞰":"overhead view","仰拍":"low angle","平视":"eye level"}
    text=p["prompt"]
    match=re.search("|".join(sizes),text)
    size=sizes.get(match[0] if match else p.get("framing"),"")
    direction=(p.get("angle") or "").split(" · ")
    return ", ".join(filter(None,[size]+[angles.get(v) for v in direction]))

def reference(graph,filename,detail=False):
    if not (MODELS/'ipadapter'/ADAPTER).is_file() or not (MODELS/'clip_vision'/VISION).is_file():
        raise SystemExit(12)
    graph["11"]=node("LoadImage",image=filename)
    graph["12"]=node("IPAdapterModelLoader",ipadapter_file=ADAPTER)
    graph["13"]=node("CLIPVisionLoader",clip_name=VISION)
    graph["14"]=node("IPAdapterAdvanced",model=["1",0],image=["11",0],ipadapter=["12",0],
                     clip_vision=["13",0],weight=.48 if detail else .72,weight_type="linear",
                     start_at=.08,end_at=.85,combine_embeds="concat",embeds_scaling="V only")
    graph["5"]["inputs"]["model"]=["14",0]

def layout(graph):
    if not (MODELS/'controlnet'/CANNY).is_file(): raise SystemExit(13)
    graph["15"]=node("Canny",image=["8",0],low_threshold=.23,high_threshold=.52)
    graph["16"]=node("ControlNetLoader",control_net_name=CANNY)
    graph["17"]=node("ControlNetApplyAdvanced",positive=["2",0],negative=["3",0],
                     control_net=["16",0],image=["15",0],strength=.63,start_percent=0.,end_percent=.77)
    graph["5"]["inputs"].update(positive=["17",0],negative=["17",1])

def inpaint(graph,strength):
    graph["5"]["inputs"]["denoise"]=strength
    # Feed Fooocus the masked latent; at lower strength retain source detail in the sampler.
    if (MODELS/'inpaint'/HEAD).is_file() and (MODELS/'inpaint'/PATCH).is_file():
        graph["18"]=node("INPAINT_LoadFooocusInpaint",head=HEAD,patch=PATCH)
        graph["19"]=node("INPAINT_ApplyFooocusInpaint",model=["1",0],patch=["18",0],latent=["4",0])
        graph["5"]["inputs"]["model"]=["19",0]
    if strength<.95:
        graph["20"]=node("VAEEncode",pixels=["8",0],vae=["1",2])
        graph["21"]=node("SetLatentNoiseMask",samples=["20",0],mask=["9",0])
        graph["5"]["inputs"]["latent_image"]=["21",0]
