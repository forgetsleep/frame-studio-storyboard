"""Local, optional OpenPose body guides in COCO-18 joint order."""
import re
from PIL import Image, ImageDraw
from control import MODELS, node

MODEL = "control-lora-openposeXL2-rank256.safetensors"
# Each rig uses shoulder-centred coordinates. Missing face landmarks imply a rear view.
RIGS = {
    "reach": [(17,0),(0,7),(-7,10),(-4,32),(17,40),(7,5),(16,24),(26,35),(-22,48),(-20,85),(-26,122),(-10,46),(4,83),(6,119),(14,-3),None,(6,-3),None],
    "shoot": [(0,0),(0,19),(-19,20),(-31,44),(-10,3),(19,20),(31,44),(10,3),(-13,68),(-13,102),(-13,140),(13,68),(13,102),(13,140),(-4,-3),(4,-3),(-10,0),(10,0)],
    "sit": [(10,0),(0,17),(-6,19),(-3,45),(24,61),(6,17),(14,44),(34,57),(-6,65),(30,66),(23,103),(5,62),(42,61),(52,100),(7,-3),None,(-2,-1),None],
    "walk": [None,(0,17),(15,19),(18,45),(23,64),(-15,19),(-19,42),(-19,62),(10,64),(13,98),(20,132),(-10,64),(-13,95),(-8,119),None,None,(7,1),(-7,1)],
    "profile": [(10,0),(0,17),(-5,18),(-8,45),(-4,70),(5,17),(9,43),(16,65),(-5,66),(-6,99),(-8,134),(5,65),(9,98),(11,133),(7,-3),None,(-2,-1),None],
}
EDGES = [(1,2),(1,5),(2,3),(3,4),(5,6),(6,7),(1,8),(8,9),(9,10),(1,11),(11,12),(12,13),(1,0),(0,14),(14,16),(0,15),(15,17)]
COLORS = [(255,0,0),(255,85,0),(255,170,0),(255,255,0),(170,255,0),(85,255,0),(0,255,0),(0,255,85),(0,255,170),(0,255,255),(0,170,255),(0,85,255),(0,0,255),(85,0,255),(170,0,255),(255,0,255),(255,0,170),(255,0,85)]

def intent(text):
    if re.search(r'多人|两人|人群|双人|无人|空镜|不要|避免|不再', text):
        return "", ""
    if re.search(r'双手特写|手部特写|hands? close.up', text, re.I):
        return "hands", "first-person POV, close-up of two hands" + (", (holding a printed instant photograph with white border:1.4)" if "拍立得" in text else "")
    if re.search(r'俯身|弯腰|bending over', text, re.I):
        return "reach", "side view, (bending forward, hands reaching down:1.25)" + (", (taking a camera out of an open backpack:1.35)" if "背包" in text and re.search(r"取出.*相机",text) else "")
    if re.search(r'举.*相机|拍照|taking a photo', text, re.I):
        return "shoot", "(camera held at eye level with both hands:1.3)"
    if not re.search(r"猫|狗|犬|熊|婴儿|骑|盘腿|地上|地面", text) and re.search(r'坐在|坐下|坐姿|坐着|sitting', text, re.I):
        return "sit", "(seated with bent knees:1.3)" + (", (sitting on a wooden bench:1.35)" if "木长椅" in text else "")
    if re.search(r'背对.*走|背影.*行走|walking away', text, re.I):
        return "walk", "rear view, walking away" + (", (orange sunset sky and sun on horizon:1.35)" if "夕阳" in text else "")
    if re.search(r'侧面|侧身', text) and re.search(r'望向|站立|站在', text):
        return "profile", "side profile looking into distance"
    return "", ""

def guide(kind, view, width, height):
    span = 180 if "long shot" in view else 157
    if kind == "sit": span = 130
    if "medium" in view: span = 94
    if "close" in view: span = 62
    scale = min(height/span, width/78)
    cx = width * (.39 if kind in ("profile","sit") else .5)
    top = height*.06 + 16*scale
    points = [None if v is None else (round(cx+scale*v[0]),round(top+scale*v[1])) for v in RIGS[kind]]
    im = Image.new("RGB",(width,height))
    draw = ImageDraw.Draw(im)
    radius = max(2,round(height/128))
    for i,(a,b) in enumerate(EDGES):
        if points[a] and points[b]:
            draw.line([points[a],points[b]],tuple(round(c*.6) for c in COLORS[i]),2*radius)
    for pt,color in zip(points,COLORS):
        if pt:
            x,y=pt
            draw.ellipse((x-radius,y-radius,x+radius,y+radius),fill=color)
    return im

def apply(graph,kind,view,w,h,save):
    if kind not in RIGS or not (MODELS/"controlnet"/MODEL).is_file():
        return False
    graph["22"]=node("LoadImage",image=save(guide(kind,view,w,h)))
    graph["23"]=node("ControlNetLoader",control_net_name=MODEL)
    graph["24"]=node("ControlNetApplyAdvanced",positive=["2",0],negative=["3",0],
                     control_net=["23",0],image=["22",0],strength=.92,start_percent=0.,end_percent=.8)
    graph["5"]["inputs"].update(positive=["24",0],negative=["24",1])
    return True
