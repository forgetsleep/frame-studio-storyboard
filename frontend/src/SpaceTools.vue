<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { Check, Plus, Settings2, Inbox, X } from "lucide-vue-next";
import { api } from "./api/client";

import {
  active,
  base,
  canLeave,
  dialog,
  inbox,
  inviteLink,
  issued,
  dateText,
  remaining,
  refreshTeam,
  roleLabel,
  selected,
  showLink,
  spaces,
  switchTo,
  team,
  type Space,
  type Ticket,
  type Role,
} from "./api/spaces";
const router = useRouter();
const jobs = [
  "项目经理",
  "制片人",
  "导演",
  "编剧",
  "分镜师",
  "摄影师",
  "剪辑师",
  "设计师",
  "配音师",
  "运营人员",
  "其他",
];
const name = ref(""),
  description = ref(""),
  avatar = ref(""),
  email = ref(""),
  role = ref<Role>("MEMBER"),
  job = ref("其他"),
  error = ref(""),
  busy = ref(false);
const creating = computed(() => dialog.value === "创建团队");
const readonly = computed(
  () => !creating.value && active.value?.role !== "OWNER",
);
const pasted = ref("");
watch(
  dialog,
  (mode) => {
    error.value = "";
    if (!mode) return;
    name.value = creating.value ? "" : active.value?.name || "";
    description.value = creating.value ? "" : active.value?.description || "";
    avatar.value = creating.value ? "" : active.value?.avatar || "";
    pasted.value = "";
    email.value = "";
    if (mode === "修改成员" && selected.value) {
      role.value = selected.value.role;
      job.value = selected.value.job;
    } else {
      role.value = "MEMBER";
      job.value = "其他";
    }
  },
  { immediate: true },
);
function close() {
  if (busy.value) return;
  dialog.value = "";
  inviteLink.value = "";
  issued.value = undefined;
}
async function run(task: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await task();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
function submit() {
  if (
    !["创建团队", "管理工作空间", "邀请成员", "修改成员"].includes(dialog.value)
  )
    return;
  void run(async () => {
    if (creating.value || dialog.value === "管理工作空间") {
      if (creating.value && !canLeave()) return;
      const data = await api<Space>(
        creating.value ? "/workspaces" : base(),
        creating.value ? "POST" : "PATCH",
        {
          name: name.value,
          description: description.value,
          avatar: avatar.value,
        },
      );
      if (creating.value) switchTo(data.id, true);
      else {
        active.value = data;
        spaces.value = spaces.value.map((s) => (s.id === data.id ? data : s));
        dialog.value = "";
      }
      return;
    }
    const assignment = { job: job.value, role: role.value };
    if (dialog.value === "邀请成员") {
      const ticket = await api<Ticket>(base() + "/invitations", "POST", {
        email: email.value,
        assignment,
      });
      showLink(ticket);
    } else {
      await api(base() + "/members/" + selected.value!.id, "PATCH", assignment);
      dialog.value = "";
    }
    await refreshTeam();
  });
}
function inspect(id: string) {
  const [path, query] = pasted.value.split("?");
  const params = new URLSearchParams(query);
  if (
    !(path.endsWith("#/invite/" + id) || params.get("invite") === id) ||
    !params.get("key")
  ) {
    error.value = "请打开或粘贴该团队的完整专属链接";
    return;
  }
  void router.push({
    path: "/invite/" + id,
    query: { key: params.get("key") },
  });
}
function picture(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  void run(async () => {
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 130000
    )
      throw Error("请选用不超过 130 KB 的 PNG、JPEG 或 WebP 图片");
    const reader = new FileReader();
    avatar.value = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error("无法读取头像"));
      reader.readAsDataURL(file);
    });
  });
}
async function copy() {
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    error.value = "链接已复制";
  } catch {
    error.value = "请选中链接手动复制";
  }
}
</script>
<template>
  <Teleport to="body">
    <div
      class="veil space-overlay"
      v-if="dialog"
      @click.self="close"
      @keydown.esc="close"
      :class="{ transparent: dialog === '切换' }"
    >
      <div class="space-menu" v-if="dialog === '切换'">
        <template v-for="kind in ['PERSONAL', 'TEAM']">
          <small>{{ kind === "TEAM" ? "团队空间" : "个人空间" }}</small>
          <button
            class="space-toggle"
            v-for="s in spaces.filter((s) => s.type === kind)"
            :key="s.id"
            :class="{ active: s.id === active?.id }"
            @click="s.id === active?.id ? close() : switchTo(s.id)"
          >
            <img v-if="s.avatar" :src="s.avatar" /><span v-else>{{
              s.name[0]
            }}</span
            ><strong>{{ s.name }}</strong
            ><Check v-if="s.id === active?.id" />
          </button>
        </template>
        <hr />
        <button @click="dialog = '创建团队'"><Plus />创建团队</button>
        <button @click="dialog = '管理工作空间'">
          <Settings2 />管理工作空间
        </button>
        <button @click="dialog = '收到的邀请'">
          <Inbox />收到的邀请 <b v-if="inbox.length">{{ inbox.length }}</b>
        </button>
      </div>
      <form
        v-else
        class="dialog space-dialog"
        @submit.prevent="submit"
        role="dialog"
        :aria-label="dialog"
      >
        <div class="row">
          <h2 class="grow">{{ dialog }}</h2>
          <button type="button" aria-label="关闭" @click="close"><X /></button>
        </div>
        <template v-if="creating || dialog === '管理工作空间'">
          <label
            >{{ creating || team ? "团队" : "空间" }}名称<input
              required
              maxlength="60"
              :readonly="readonly"
              v-model.trim="name"
              placeholder="输入名称"
          /></label>
          <label v-if="!readonly"
            >头像 · 选填<input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              @change="picture"
          /></label>
          <div v-if="avatar" class="row">
            <img width="42" height="42" :src="avatar" /><button
              type="button"
              v-if="!readonly"
              @click="avatar = ''"
            >
              清除头像
            </button>
          </div>
          <label
            >简介<input
              :readonly="readonly"
              maxlength="240"
              placeholder="选填"
              v-model.trim="description"
          /></label>
          <button v-if="!readonly" class="black" :disabled="busy || !name">
            {{ creating ? "创建团队" : "保存资料" }}
          </button>
          <template v-else
            ><small>仅所有者可以修改团队资料</small
            ><button
              type="button"
              class="soft"
              @click="
                router.push('/3');
                close();
              "
            >
              查看团队成员
            </button></template
          >
        </template>
        <template v-else-if="dialog === '收到的邀请'">
          <p v-if="!inbox.length">暂无待接受邀请</p>
          <template v-else>
            <small
              >请直接打开邀请人发来的专属链接，或在下方粘贴链接后查看并处理。</small
            >
            <input
              v-model.trim="pasted"
              placeholder="粘贴邀请人提供的专属链接"
            />
            <details v-for="i in inbox" :key="i.id" open>
              <summary>
                <img
                  v-if="i.avatar"
                  width="26"
                  height="26"
                  :src="i.avatar"
                /><span v-else class="avatar">{{ i.name[0] }}</span>
                {{ i.name }} · {{ i.inviter }} 邀请
              </summary>
              <p>
                {{ i.job }} · {{ roleLabel[i.role] }} ·
                {{ dateText(i.createdAt) }} 发出
              </p>
              <small
                >{{ dateText(i.expiresAt) }} 到期 ·
                {{ remaining(i.expiresAt) }}</small
              >
              <button type="button" @click="inspect(i.id)">
                查看并处理邀请
              </button>
            </details></template
          ></template
        >
        <template v-else-if="dialog === '邀请已创建' && issued">
          <b>{{ issued.name }}</b>
          <div>
            {{ issued.email }}<br />{{ issued.job }} ·
            {{ roleLabel[issued.role] }}
          </div>
          <small>{{ dateText(issued.expiresAt) }} 失效</small>
          <div>请复制链接并私下发送给对应成员。关闭后需重新生成链接。</div>
          <button type="button" class="black" @click="copy">
            复制邀请链接
          </button>
          <input
            v-if="error.includes('手动')"
            readonly
            :value="inviteLink"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <button
            type="button"
            @click="
              close();
              dialog = '邀请成员';
            "
          >
            继续邀请其他成员
          </button>
          <button type="button" @click="close">完成</button>
        </template>
        <template v-else>
          <label v-if="dialog === '邀请成员'"
            >受邀邮箱<input
              type="email"
              required
              maxlength="254"
              v-model.trim="email"
              placeholder="name@example.com"
          /></label>
          <b v-else>{{ selected?.displayName }}</b>
          <label
            >工作空间权限<select
              v-model="role"
              :disabled="active?.role !== 'OWNER'"
            >
              <option value="MEMBER">普通成员</option>
              <option v-if="active?.role === 'OWNER'" value="ADMIN">
                管理员
              </option>
            </select></label
          >
          <label
            >团队岗位<select v-model="job">
              <option v-for="j in jobs">{{ j }}</option>
            </select></label
          >
          <template v-if="dialog === '邀请成员'">
            <small>{{
              role === "ADMIN"
                ? "可以管理普通成员和团队项目。"
                : "可以参与授权项目及团队协作。"
            }}</small>
            <button type="button" @click="close">取消</button></template
          >
          <button class="black" :disabled="busy">
            {{ dialog === "邀请成员" ? "生成邀请链接" : "保存修改" }}
          </button>
        </template>
        <div role="status" v-if="error">{{ error }}</div>
      </form>
    </div>
  </Teleport>
</template>
<style>
.space-overlay {
  z-index: 300;
}
.space-overlay.transparent {
  background: transparent;
}
.space-menu {
  position: fixed;
  left: 82px;
  top: 62px;
  padding: 8px;
  width: min(266px, 94vw);
  max-height: calc(100dvh - 76px);
  overflow: auto;
  background: white;
  border: 1px solid var(--line);
  box-shadow: 0 8px 28px #18191418;
  border-radius: 12px;
}
.space-menu small {
  margin: 9px 9px 4px;
}
.space-menu button,
.space-toggle {
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
}
.space-toggle {
  flex: 1;
  min-width: 0;
  padding: 5px;
}
.space-toggle span,
.space-toggle img {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  height: 26px;
  object-fit: cover;
  color: #435184;
  background: #e6ebff;
  border-radius: 7px;
}
.space-toggle strong {
  flex: 1;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
}
.space-menu strong {
  font-weight: 500;
}
.space-menu hr {
  border: 0;
  border-top: 1px solid var(--line);
}
.space-dialog {
  width: min(440px, 94vw);
  grid-template-columns: minmax(0, 1fr);
  max-height: 94dvh;
  overflow: auto;
  overflow-wrap: anywhere;
}
.space-dialog label {
  display: grid;
  gap: 6px;
}
.space-dialog h2 {
  font-size: 17px;
}
@media (max-width: 800px) {
  .space-menu {
    left: 12px;
  }
}
</style>
