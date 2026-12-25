<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Users, Plus, ArrowUpRight } from "lucide-vue-next";
import { useStudio } from "../../store";
import { statuses, type Doc } from "../../service";
import { useRouter } from "vue-router";
const props = defineProps<{ members?: boolean; projectId?: string }>();
const router = useRouter(),
  store = useStudio();
import { demo } from "../../api/client";
import { roster } from "../../api/spaces";
import { user } from "../../api/auth";
import { rights, maySetStatus } from "../../api/projectRoles";
const actor = computed(() => (demo ? "me" : user.value?.id));
const projectOf = (d: Doc) => store.d.projects.find((p) => p.id === d.parent)!;
const canAssign = (d: Doc) => demo || rights(projectOf(d)).manage;
const key = "huijing6b.production";
function date(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
type Team = {
  people: { name: string; job: string; id: string }[];
  tasks: Record<string, { owner: string; reviewer: string; due: string }>;
};
const data = ref<Team>(
  !demo
    ? { people: [], tasks: {} }
    : JSON.parse(localStorage.getItem(key) || "null") || {
        people: [
          { name: "我", job: "项目经理", id: "me" },
          { name: "小满", job: "编剧", id: "writer" },
          { name: "林川", job: "分镜师", id: "artist" },
        ],
        tasks: {
          story: { owner: "writer", reviewer: "me", due: date(1) },
          summer: { owner: "artist", reviewer: "me", due: date(2) },
        },
      },
);
const tab = ref("全部"),
  name = ref(""),
  job = ref("剪辑师"),
  error = ref("");
watch(
  data,
  (value) => {
    if (!demo) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
      error.value = "";
    } catch {
      error.value = "空间不足，分工未保存";
    }
  },
  { deep: true },
);
const docs = computed(() =>
  store.d.docs.filter((d) => {
    if (props.projectId && d.parent !== props.projectId) return false;
    let p = store.d.projects.find((p) => p.id === d.parent);
    if (!p) return false;
    while (p) {
      if (p.archived) return false;
      const parent: string = p.parent;
      p = store.d.projects.find((i) => i.id === parent);
    }
    return true;
  }),
);
watch(
  docs,
  (items) => {
    if (!demo) return;
    for (const d of items)
      data.value.tasks[d.id] ??= { owner: "", reviewer: "", due: "" };
  },
  { immediate: true },
);
const people = computed(() =>
  demo
    ? data.value.people
    : roster.value.map((m) => ({ id: m.id, name: m.displayName, job: m.job })),
);
const task = (d: Doc) =>
  demo
    ? data.value.tasks[d.id]
    : (d.assignment ?? { owner: "", reviewer: "", due: "" });
function assign(d: Doc, field: "owner" | "reviewer" | "due", event: Event) {
  if (!canAssign(d)) return;
  const el = event.target as HTMLInputElement;
  const value = el.value;
  if (!demo && field !== "due" && value) {
    const p = projectOf(d),
      member = roster.value.find((m) => m.id === value);
    const ids = field === "owner" ? p.participantIds : p.approverIds;
    if (
      member?.role === "MEMBER" &&
      value !== p.leaderId &&
      !ids?.includes(value)
    ) {
      const role = field === "owner" ? "编辑" : "审批";
      if (
        !confirm(
          "分派给" +
            member.displayName +
            "需要同时授予该项目全部文档的" +
            role +
            "权限。是否继续？更换分工不会自动撤销该权限。",
        )
      ) {
        el.value = task(d)[field];
        return;
      }
      if (field === "owner") p.participantIds = [...(ids || []), value];
      else p.approverIds = [...(ids || []), value];
    }
  }
  if (demo) task(d)[field] = value;
  else d.assignment = { ...task(d), [field]: value };
  store.touch(d, "调整分工 · " + d.name);
}
const active = (d: Doc) => d.status !== "已完成";
const filters: Record<string, (d: Doc) => boolean> = {
  全部: () => true,
  我的待办: (d) =>
    active(d) &&
    (d.status === "审阅中" ? task(d).reviewer : task(d).owner) === actor.value,
  待分派: (d) => active(d) && (!task(d).owner || !task(d).reviewer),
  待审阅: (d) => d.status === "审阅中",
  已逾期: (d) => active(d) && !!task(d).due && task(d).due < date(),
};
function add() {
  if (!name.value.trim() || !job.value.trim()) return;
  data.value.people.push({
    id: crypto.randomUUID(),
    name: name.value.trim(),
    job: job.value.trim(),
  });
  name.value = "";
}
function go(d: Doc) {
  router.push(
    "/" +
      (d.type === "脚本" ? "script" : "board") +
      "/" +
      d.id +
      (d.type === "分镜" && d.status === "审阅中" ? "?review=1" : ""),
  );
}
</script>
<template>
  <section class="team6">
    <div class="row">
      <Users /><strong>{{ props.members ? "成员与岗位" : "团队工作台" }}</strong
      ><small
        >{{ demo ? "本机模拟" : "团队成员" }} · {{ people.length }} 人</small
      >
      <div class="grow" />
      <button class="soft" @click="router.push(props.members ? '/0' : '/3')">
        {{ props.members ? "返回分工" : "团队管理" }}
      </button>
    </div>
    <template v-if="props.members">
      <p>
        岗位用于分工，不改变账号权限。添加的成员仅用于本机演示，不发送邀请。
      </p>
      <form class="row" @submit.prevent="add">
        <input
          required
          v-model="name"
          maxlength="20"
          placeholder="成员姓名"
        /><input
          required
          v-model="job"
          maxlength="20"
          placeholder="岗位"
        /><button class="black"><Plus />添加成员</button>
      </form>
      <div class="person" v-for="m in people">
        <b>{{ m.name }}</b
        ><input
          v-model="m.job"
          maxlength="20"
          :aria-label="m.name + '的岗位'"
        /><span
          >负责
          {{ docs.filter((d) => active(d) && task(d).owner === m.id).length }}
          项</span
        ><span
          >待审
          {{
            docs.filter(
              (d) => d.status === "审阅中" && task(d).reviewer === m.id,
            ).length
          }}
          项</span
        >
      </div>
    </template>
    <template v-else>
      <p v-if="!demo && !docs.length">
        先新建项目，再在项目里创建脚本或分镜，就可以在这里分派任务。
      </p>
      <div class="row tabs6">
        <button
          v-for="(filter, k) in filters"
          :class="{ on6: tab === k }"
          @click="tab = String(k)"
        >
          {{ k }} <b>{{ docs.filter(filter).length }}</b>
        </button>
      </div>
      <div class="sheet">
        <div class="line head">
          <span>项目 / 交付物</span><span>负责人</span><span>审阅人</span
          ><span>截止日期</span><span>进度</span>
        </div>
        <div v-for="d in docs.filter(filters[tab])" :key="d.id" class="line">
          <button @click="go(d)" :title="d.name">
            <span
              ><small
                >{{ store.d.projects.find((p) => p.id === d.parent)?.name }} ·
                {{ d.type }}</small
              >{{ d.name }}</span
            ><ArrowUpRight />
          </button>
          <select
            v-for="field in ['owner', 'reviewer'] as const"
            :aria-label="d.name + (field === 'owner' ? '负责人' : '审阅人')"
            :value="task(d)[field]"
            :disabled="!canAssign(d)"
            @change="assign(d, field, $event)"
          >
            <option value="">待分派</option>
            <option v-for="m in people" :value="m.id">
              {{ m.name }} · {{ m.job }}
            </option>
          </select>
          <input
            type="date"
            :aria-label="d.name + '截止日'"
            :value="task(d).due"
            :disabled="!canAssign(d)"
            @change="assign(d, 'due', $event)"
            :class="{ late: filters.已逾期(d) }"
          />
          <select
            :aria-label="d.name + '进度'"
            :class="{ review: d.status === '审阅中' }"
            v-model="d.status"
            @change="store.touch(d, '更新进度 · ' + d.status)"
          >
            <option
              v-for="s in statuses"
              :disabled="!maySetStatus(projectOf(d), s)"
            >
              {{ s }}
            </option>
          </select>
        </div>
        <p v-if="!docs.some(filters[tab])">
          当前没有{{ tab === "全部" ? "任务" : tab + "的任务" }}。
        </p>
      </div>
    </template>
    <p v-if="error">{{ error }}</p>
  </section>
</template>
<style scoped>
.team6 {
  padding: 18px;
  border: 1px solid #dfe4ed;
  border-radius: 12px;
  background: linear-gradient(#f0f5fc, #fff 130px);
  color: #263a54;
}
.team6 strong {
  font-size: 19px;
}
.team6 small {
  font-size: 12px;
  color: #65758c;
}
.team6 .soft {
  background: white;
  border: 1px solid #d9e2ee;
}
.tabs6 {
  margin: 14px 0;
  flex-wrap: wrap;
}
.tabs6 button {
  gap: 10px;
  padding: 6px 12px;
}
.tabs6 .on6 {
  background: #213b62;
  color: white;
}
.sheet {
  overflow: auto;
  max-height: 320px;
}
.line,
.person {
  display: grid;
  grid-template-columns: 1.6fr 1fr 1fr 145px 103px;
  gap: 12px;
  align-items: center;
  min-width: 700px;
  padding: 10px 0;
  border-top: 1px solid #e6eaf0;
}
.line.head {
  font-size: 12px;
  color: #617089;
}
.line button {
  justify-content: flex-start;
  text-align: left;
  padding: 0;
  font-weight: 600;
}
.line button span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.team6 input,
.team6 select {
  min-width: 0;
  border: 1px solid #e1e6ec;
  border-radius: 7px;
  padding: 7px;
  background: white;
  font-size: 13px;
}
.team6 .review {
  color: #925715;
  background: #fff2db;
}
.late {
  color: #b43b30;
}
.person {
  grid-template-columns: 1fr 1.3fr 1fr 1fr;
  min-width: 0;
}
form {
  margin: 15px 0;
  flex-wrap: wrap;
}
.person input {
  width: 100%;
}
@media (max-width: 700px) {
  .line {
    min-width: 0;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .line button {
    grid-column: 1/-1;
  }
  .head {
    display: none;
  }
  .team6 {
    padding: 12px;
  }
  .tabs6 button {
    padding: 4px;
  }
  .person {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
