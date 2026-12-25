<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {Star, ArrowRight,List,LayoutGrid,Folder,Clock3,Film,MessageSquare,ChevronRight} from 'lucide-vue-next'
import {team,roster,active} from '../../api/spaces'
import {isStarred,toggleStar} from '../../api/stars'
import {user} from '../../api/auth'
import {rights,type Project} from '../../api/projectRoles'
import {useProjectCards,coverFallback} from './projectCards'
import {statuses,type Doc} from '../../service'
import PersonalStart from './PersonalStart.vue'
import TeamStart from './TeamStart.vue'
const props=defineProps<{projects:Project[],view:string,current?:Project}>()
const emit=defineEmits<{create:[string],open:[Doc],assistant:[]}>()
const storeSpace=computed(()=>active.value?.id || '')
const router=useRouter(), route=useRoute()
const q=ref(String(route.query.search || '')), filter=ref(route.query.filter==='active'?'进行中':'全部状态'), sort=ref('最近更新'), list=ref(false)
watch(()=>route.query.search, v=>q.value=String(v || ''))
watch(()=>route.query.filter,v=>filter.value=v==='active'?'进行中':'全部状态')
const date=new Date();date.setDate(date.getDate()+2)
const due=date.toLocaleDateString('sv-SE')
const cards=useProjectCards(()=>props.projects)
const item=computed(()=>cards.value.find(c=>c.p.id===props.current?.id))
const tasks=computed(()=>cards.value.flatMap(c=>c.docs.filter(d=>d.parent===c.p.id)).filter(d=>d.status!=='已完成').sort((a,b)=>(a.assignment?.due||'9999').localeCompare(b.assignment?.due||'9999')))
const pending=computed(()=>tasks.value.filter(d=>(d.status==='审阅中'?d.assignment?.reviewer:d.assignment?.owner)===user.value?.id))
const urgent=computed(()=>tasks.value.filter(d=>d.assignment?.due&&d.assignment.due<=due))
const metrics=computed(()=>[cards.value.filter(c=>c.status!=='已完成').length,tasks.value.filter(d=>d.status==='审阅中').length,urgent.value.length])
const focused=ref(0)
const queue=computed(()=>[pending.value,tasks.value.filter(d=>d.status==='审阅中'),urgent.value][focused.value])
const visible=computed(()=>props.view==='home'?cards.value.slice(0,team.value ? 4 : 3):cards.value.filter(c=>(props.view!=='stars'||isStarred(c.p))&&c.p.name.toLowerCase().includes(q.value.trim().toLowerCase())&&(filter.value==='全部状态'||(filter.value==='进行中'?c.status!=='已完成':filter.value===c.status))).sort((a,b)=>sort.value==='名称'?a.p.name.localeCompare(b.p.name,'zh'):sort.value==='截止日期'?(a.p.deadline||'9999').localeCompare(b.p.deadline||'9999'):b.time-a.time))
function star(p:Project){void toggleStar(p)}
function visit(v:string,query:Record<string,string>={}){router.push({path:'/0',query:{view:v,...query}})}
function metric(i:number){if(i)focused.value=i;else visit('list',{filter:'active'})}
const next=computed(()=>item.value?.docs.find(d=>d.status===item.value?.status))
// 10.2：项目详情进度一览（各状态份数 + 已逾期），供负责人一眼看清进度。
const today=new Date().toLocaleDateString('sv-SE')
const progress=computed(()=>{
 const docs=item.value?.docs||[]
 const counts:Record<string,number>={}
 for(const s of statuses)counts[s]=docs.filter(d=>d.status===s).length
 const overdue=docs.filter(d=>d.status!=='已完成'&&d.assignment?.due&&d.assignment.due<today).length
 return {counts,overdue}
})
</script>
<template>
<div class="hub" :class="{ detail9: !!current, team9: team, personal: view==='home' && !team }">
<template v-if="current">
<div v-if="item" class="spot">
<img v-if="item.image" :src="item.image" alt="" @error="coverFallback($event,item.p)"><div>
<small>下一步</small><p class="projectMeta9">{{[current.platform,current.seconds?current.seconds+' 秒':'',item.owner,current.deadline?current.deadline+' 截止':''].filter(Boolean).join(' · ')||'项目概览'}}</p>
<h3>{{item.docs.length?item.status+' · '+item.docs.length+' 份文档 · '+item.shots+' 镜':'从第一份脚本或分镜开始'}}</h3>
<div v-if="item.docs.length" class="progress9" role="status"><span v-for="s in statuses" v-show="progress.counts[s]">{{s}} {{progress.counts[s]}}</span><span v-if="progress.overdue" class="late">已逾期 {{progress.overdue}}</span></div>
<button class="black" v-if="next" @click="emit('open',next)">{{next.status==='审阅中'?'查看审阅':next.status==='已完成'?'查看作品':'继续创作'}}<ArrowRight/></button>
<button v-else-if="rights(current).edit&&!current.archived" class="black" @click="emit('assistant')">打开绘镜助手 <ArrowRight/></button>
</div></div>
<details v-if="team&&item?.docs.some(d=>d.parent===current?.id)" :open="team"><summary>任务与分工 · {{item.docs.filter(d=>d.parent===current?.id).length}}</summary><TeamStart :project-id="current.id"/></details>
</template>
<template v-else>
<div v-if="view==='home'&&!team" class="hero">
<PersonalStart :key="user?.id + ':' + storeSpace" />
</div>
<template v-if="view==='home'&&team">
<div class="heading teamTitle9"><div><h1>团队工作台</h1><p>一起推进项目，把创意变成作品。</p></div><button @click="router.push('/3')">{{roster.length}} 位成员 <ChevronRight/></button></div>
<div class="metrics"><button v-for="(n,i) in metrics" @click="metric(i)"><component :is="[Film,MessageSquare,Clock3][i]"/>{{['进行中项目','待审文档','三天内到期及逾期'][i]}}<b>{{n}}</b><ChevronRight/></button></div>
<div class="heading"><h3>{{['待我处理','待审文档','临近截止及逾期'][focused]}}</h3><button @click="focused?focused=0:visit('tasks')">{{focused?'返回我的待办':'全部分工'}}<ArrowRight/></button></div>
<div class="queue"><button v-for="d in queue.slice(0,6)" @click="emit('open',d)"><strong>{{d.name}}</strong><small>{{d.status}}</small><span class="grow"/><small>{{ projects.find(p=>p.id===d.parent)?.name }}</small><span :class="{late:d.assignment?.due&&d.assignment.due<today&&d.status!=='已完成'}">{{d.assignment?.due||'未排期'}}</span><ChevronRight/></button><p v-if="!queue.length">暂无待处理任务</p></div>
</template>
<TeamStart v-if="view==='tasks'&&team"/>
<template v-else>
<div class="heading"><h2>{{view==='home'?'最近项目':view==='stars'?'星标项目':'全部项目'}} <small>{{visible.length}}</small></h2><button v-if="view==='home'" @click="visit('list')">查看全部<ArrowRight/></button><button v-else @click="list=!list"><component :is="list?LayoutGrid:List"/>{{list?'网格':'列表'}}</button></div>
<div class="tools9" v-if="view!=='home'"><input v-model="q" placeholder="搜索项目名称"><select aria-label="筛选项目" v-model="filter"><option v-for="s in ['全部状态','进行中',...statuses]">{{s}}</option></select><select v-model="sort" aria-label="项目排序"><option>最近更新</option><option>截止日期</option><option>名称</option></select></div>
<div :class="[list?'compact':'cards', {recentFour:view==='home' && visible.length===4}]">
<article v-for="c in visible" :key="c.p.id" tabindex="0" @keydown.enter.self="router.push('/project/'+c.p.id)" @click="router.push('/project/'+c.p.id)">
<div class="cover9" :class="{fallback:!c.image}"><img v-if="c.image" :src="c.image" alt="" @error="coverFallback($event,c.p)"><div v-else class="coverFallback" aria-hidden="true"><span>{{c.p.platform||'绘镜项目'}}</span><strong>{{c.p.name}}</strong><small>{{c.shots}} 镜 · {{c.status}}</small></div><span v-if="c.p.seconds" class="duration9">{{ c.p.seconds }} 秒</span><button :title="isStarred(c.p)?'取消星标':'添加星标'" @click.stop="star(c.p)"><Star :fill="isStarred(c.p)?'#ffd166':'none'"/></button></div>
<div class="info"><h3>{{c.p.name}}</h3><div class="meta"><small>{{(team?c.owner:c.p.platform)||c.docs.length+' 份文档'}} · {{c.shots}} 镜{{c.p.deadline?' · '+c.p.deadline+' 截止':''}}</small><span>{{c.status}}</span></div><div v-if="c.resume" class="resume">上次：{{c.resume}}</div><button v-if="c.resumeDoc" class="resumeGo" @click.stop="emit('open', c.resumeDoc)">继续创作<ArrowRight/></button></div>
</article></div>
<!-- 10.2：个人首页不再在空状态重复放「新建项目」按钮，顶栏已是唯一入口 -->
<div v-if="!visible.length" class="empty9">{{view==='stars'?'点击项目封面的星标即可收藏':cards.length?'没有匹配的项目':'尚未创建项目，点击右上角「新建项目」开始'}}</div>
</template>
</template>
</div></template>
<style scoped>
.heading small{display:inline;font-weight:400;margin-left:6px}
.hub{max-width:1110px;margin:0 auto;font-size:14px;color:#202123}
.heading,.meta,.metrics,.tools9,.spot,.queue button{display:flex;align-items:center;gap:12px}
.heading,.meta{justify-content:space-between}.heading{margin:26px 0 16px}
.hub h2,.hub h3{margin:0;font-size:19px}.hub h3{font-size:16px}
.hub small,.heading button{font-size:13px;color:#70757c;font-weight:400}
.hero :deep(.idea6){background:transparent;color:#202123;padding:28px 0;margin:auto;position:relative;max-width:790px}
.hero :deep(.idea6>.row:first-child){justify-content:center}
.hero :deep(.intro9){text-align:center;position:relative;margin:18px auto 28px}
.hero :deep(.intro9 h1){font-size:clamp(25px,3vw,36px);margin:0;font-weight:650}
.hero :deep(.intro9 p){font-size:15px;color:#74767d;margin-top:8px}
.hero :deep(.entry),.hero :deep(.conversation){max-width:100%;border:1px solid #dadee7;border-radius:19px;padding:18px;box-shadow:0 5px 18px #25284f08,0 2px 4px #24294905}
.hero :deep(.entry textarea){min-height:90px;font-size:16px}
.hero :deep(.entry button.black){background:#e3e3dc;color:#8f9189;border-radius:12px;padding:11px;opacity:1}
.hero :deep(.entry button.black.ready){background:#315bdb;color:white}
.hero :deep(.entry button.black:disabled){background:#e3e3dc;color:#8f9189;opacity:1}
.hero :deep(.prompts){justify-content:center;flex-wrap:wrap}
.hero :deep(.prompts button){background:transparent;border-radius:22px;border:1px solid #dededa;padding:6px 13px;color:#60636a}
.hero :deep(.entry select){background:#f5f5f3;border:none;border-radius:9px;padding:8px 11px}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}
.hub article,.queue,.metrics button,.spot,.empty9{background:white;border:1px solid #e4e4df;border-radius:15px;overflow:hidden}
.hub article{cursor:pointer;transition:.18s;padding:0;display:block}
.hub article:hover{transform:translateY(-2px);box-shadow:0 7px 18px #211b1210}
.cover9{aspect-ratio:1.82;position:relative;display:grid;place-items:center;background:linear-gradient(135deg,#dfe8ff,#f3ead9 58%,#d9e8dd);color:#536baf;overflow:hidden}
.coverFallback{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;gap:5px;padding:18px;color:#26324a;background:radial-gradient(circle at 82% 18%,rgba(255,255,255,.82),transparent 34%),linear-gradient(135deg,rgba(49,91,219,.16),transparent 55%)}
.coverFallback span{font-size:12px;font-weight:700;letter-spacing:.08em;color:#315bdb}
.coverFallback strong{font-size:20px;line-height:1.25;max-width:88%;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.coverFallback small{color:#5f6b7d}
.cover9>svg{width:44px;height:44px;stroke-width:1.3}
.cover9 img{position:absolute;width:100%;height:100%;object-fit:cover}
.cover9 button{position:absolute;right:10px;top:10px;background:#17191e91;color:white;padding:7px;border-radius:8px}
.info{padding:15px 16px;flex:1;min-width:0}
.info h3,.queue strong,.meta small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta{margin-top:9px}.meta span{background:#edf2ff;color:#345bbc;font-size:12px;padding:4px 9px;border-radius:8px;white-space:nowrap}
.resume{margin-top:8px;font-size:13px;color:var(--accent,#315bdb);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.resumeGo{margin-top:10px;background:#161617;color:#fff;font-weight:600;padding:8px 14px}
.resumeGo:hover{background:#383839}
.compact article{display:flex;align-items:center;margin-bottom:10px}.compact .cover9{width:130px}
.tools9{margin:12px 0 20px;flex-wrap:wrap}.tools9 input,.tools9 select{padding:10px 13px;border-radius:10px;background:white;border:1px solid #deded9}.tools9 input{flex:1;min-width:130px}
.metrics button{flex:1;min-width:0;padding:20px 14px;gap:9px}.metrics b{margin-left:auto;font-size:23px}.metrics svg{color:#305aca}
.queue button{width:100%;padding:17px 20px;border-radius:0}.queue button+button{border-top:1px solid #eee}.queue button:hover,.metrics button:hover{background:#f5f7ff}.queue p,.empty9{padding:22px;text-align:center;color:#72757c}
.spot{margin:14px 0;background:#f8f8f6;gap:24px}.spot img{width:30%;height:145px;object-fit:cover}.spot div{padding:16px}.spot h3{margin:6px 0 12px}.hub summary{cursor:pointer;padding:12px 0;font-weight:600}
.progress9{display:flex;flex-wrap:wrap;gap:6px 14px;margin:2px 0 12px;font-size:13px;color:#4c5a6e}.progress9 .late{color:#b43b30;font-weight:700}
.queue .late{color:#b43b30;font-weight:700}
@media(min-width:1191px){.cards.recentFour{grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.recentFour .info{padding:12px}}
@media(max-width:1190px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.metrics button{font-size:12px;flex-direction:column}.metrics b{margin:auto}}
@media(max-width:680px){.cards{grid-template-columns:1fr}.hero :deep(.entry .row){flex-wrap:wrap}.metrics{gap:5px}.metrics button{padding:12px 4px;white-space:normal}.spot{gap:4px}.queue button{padding:12px;gap:5px}.queue small{white-space:nowrap}}
</style>
