<script setup lang="ts">
import { computed, ref } from "vue";
import { Users, X } from "lucide-vue-next";
import { roster, refreshRoster, roleLabel } from "./api/spaces";
import { pending, flush } from "./api/workspace";
import { rights, type Project } from "./api/projectRoles";
import { useStudio } from "./store";
const props = defineProps<{ project: Project }>();
const store = useStudio();
const panel = ref<HTMLDialogElement>();
const leader = ref("");
const editors = ref<string[]>([]);
const approvers = ref<string[]>([]);
const saving = ref(false);
const error = ref("");
const permission = computed(() => rights(props.project));
const fixed = (id: string, role: string) =>
  id === leader.value || role !== "MEMBER";
async function open() {
  error.value = "";
  leader.value = props.project.leaderId;
  editors.value = [...(props.project.participantIds || [])];
  approvers.value = [...(props.project.approverIds || [])];
  panel.value?.showModal();
  try {
    await refreshRoster();
  } catch {
    error.value = "无法刷新成员列表，请关闭后重试";
  }
}
async function save() {
  if (!leader.value || saving.value || pending.value) return;
  saving.value = true;
  const p = props.project;
  const prior = {
    leaderId: p.leaderId,
    participantIds: p.participantIds,
    approverIds: p.approverIds,
  };
  const selected = (ids: string[]) =>
    roster.value.filter((m) => ids.includes(m.id)).map((m) => m.id);
  try {
    p.leaderId = leader.value;
    p.participantIds = [...new Set([...selected(editors.value), leader.value])];
    p.approverIds = selected(approvers.value);
    await flush(store.d);
    panel.value?.close();
  } catch (e) {
    Object.assign(p, prior);
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <div class="access-row">
    <button class="soft" @click="open"><Users />成员与权限</button>
    <span>我的权限 · {{ permission.label }}</span>
    <span
      >负责人 ·
      {{
        roster.find((m) => m.id === project.leaderId)?.displayName || "待指派"
      }}</span
    >
  </div>
  <Teleport to="body">
    <dialog
      ref="panel"
      aria-label="项目成员与权限"
      @cancel="saving && $event.preventDefault()"
    >
      <form @submit.prevent="save">
        <header class="row">
          <strong class="grow">成员与权限</strong
          ><button
            type="button"
            aria-label="关闭"
            :disabled="saving"
            @click="panel?.close()"
          >
            <X />
          </button>
        </header>
        <p>{{ project.name }} · 团队成员均可查看和评论，分工仅对本项目生效。</p>
        <label
          >项目负责人
          <select
            v-model="leader"
            required
            :disabled="!permission.manage || saving"
          >
            <option v-for="m in roster" :key="m.id" :value="m.id">
              {{ m.displayName }}
            </option>
          </select>
        </label>
        <div class="people">
          <div class="person headings">
            <span>成员 / 岗位</span><span>编辑</span><span>审批</span>
          </div>
          <div v-for="m in roster" :key="m.id" class="person">
            <div>
              <b>{{ m.displayName }}</b
              ><small
                >{{ m.job || roleLabel[m.role] }}
                {{ fixed(m.id, m.role) ? " · 管理" : "" }}</small
              >
            </div>
            <template v-if="fixed(m.id, m.role)"
              ><span>✓</span><span>✓</span></template
            >
            <template v-else>
              <input
                type="checkbox"
                v-model="editors"
                :value="m.id"
                :aria-label="m.displayName + ' 编辑'"
                :disabled="!permission.manage || saving"
              />
              <input
                type="checkbox"
                v-model="approvers"
                :value="m.id"
                :aria-label="m.displayName + ' 审批'"
                :disabled="!permission.manage || saving"
              />
            </template>
          </div>
        </div>
        <p>
          编辑可制作脚本和分镜、提交审阅。审批可要求修改或确认完成。负责人和空间管理员拥有全部项目权限。
        </p>
        <p role="alert" v-if="error">{{ error }}</p>
        <footer class="row">
          <span class="grow" /><button
            type="button"
            :disabled="saving"
            @click="panel?.close()"
          >
            关闭</button
          ><button
            v-if="permission.manage"
            class="black"
            :disabled="saving || pending || !!error"
          >
            {{ saving ? "正在保存…" : "保存分工" }}
          </button>
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>
<style scoped>
.access-row {
  display: flex;
  align-items: center;
  gap: 6px 16px;
  flex-wrap: wrap;
  color: #636564;
  font-size: 13px;
  margin: 8px 0;
}
dialog {
  border: none;
  border-radius: 15px;
  padding: 22px;
  width: min(500px, 94vw);
  max-height: 92dvh;
  overflow: auto;
  color: #202123;
}
dialog::backdrop {
  background: #10152259;
}
header.row {
  border: 0;
  padding: 0;
  height: auto;
}
header strong {
  font-size: 18px;
}
p,
small {
  color: #6d7074;
  font-size: 13px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
p {
  margin: 12px 0;
}
small {
  display: block;
}
label {
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: 14px;
}
select {
  flex: 1;
  min-width: 0;
  border: 1px solid #ddd;
  border-radius: 8px;
  padding: 8px;
}
.people {
  max-height: 38dvh;
  overflow: auto;
  margin-top: 14px;
}
.person {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 52px 52px;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  border-bottom: 1px solid #eee;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.person > :not(:first-child) {
  justify-self: center;
}
input[type="checkbox"] {
  width: 17px;
  height: 17px;
  accent-color: #333;
}
.headings {
  position: sticky;
  top: 0;
  background: #f6f6f3;
  color: #666;
  font-size: 12px;
}
[role="alert"] {
  color: #ae3232;
}
</style>
