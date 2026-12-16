<script setup lang="ts">
import {
  discussionOptions,
  displayOptions,
  countModes,
  type Appearance,
} from "./appearance";
import { Eye, Mail, ChevronDown } from "lucide-vue-next";
import { computed, ref, onMounted } from "vue";
import { Link2, Copy, LockKeyhole, RefreshCw } from "lucide-vue-next";
import { api } from "../api/client";
import { versions, type Snapshot } from "../history";
import type { Doc } from "../service";
const { doc, activityOnly } = defineProps<{
  doc: Doc;
  activityOnly?: boolean;
}>();
type ResponseRow = {
  shotKey?: string;
  parentKey?: string;
  resolved: boolean;
  id: string;
  guestName: string;
  message: string;
  decision: string;
  revisionNo: number;
  createdAt: string;
};
type Link = {
  id: string;
  ticket?: string;
  label: string;
  pinned?: number;
  expires: number;
  commenting: boolean;
  approval: boolean;
  downloads: boolean;
  protectedByPassword: boolean;
  revoked: boolean;
  responses: ResponseRow[];
  appearance: Appearance;
};
const activeId = ref(""),
  newPassword = ref(""),
  email = ref(""),
  editingPassword = ref(false);
const active = computed(
  () =>
    links.value.find((l) => l.id === activeId.value) ??
    links.value.find((l) => l.ticket) ??
    links.value[0],
);
const permissions = {
  commenting: "允许评论",
  approval: "允许审批",
  downloads: "允许下载镜头表",
};
const replying = ref(""),
  answer = ref("");
const events: Record<string, string> = {
  approve: "通过",
  changes: "要求修改",
  comment: "私密反馈",
  discussion: "访客评论",
  resolve: "已解决",
  reopen: "重新打开",
  reply: "团队回复",
};
function moderate(link: Link, r: ResponseRow, action: string) {
  return run(async () => {
    await api(path + "/" + link.id + "/threads/" + r.id, "POST", {
      action,
      message: answer.value,
    });
    replying.value = answer.value = "";
    await reload();
  });
}
function select(id: string) {
  replying.value = answer.value = "";
  activeId.value = id;
  newPassword.value = email.value = message.value = "";
  editingPassword.value = false;
}
function update(link: Link, key: string, value: boolean | string) {
  if (
    key === "password" &&
    !value &&
    !confirm("移除密码后，持有链接即可访问。确定移除？")
  )
    return;
  return run(async () => {
    await api(path + "/" + link.id, "PUT", { key, value });
    if (key === "password") {
      link.protectedByPassword = !!value;
      newPassword.value = "";
      editingPassword.value = false;
    } else if (key in permissions) Object.assign(link, { [key]: value });
    else Object.assign(link.appearance, { [key]: value });
    message.value = "设置已保存";
  });
}
function draft(link: Link) {
  location.href =
    "mailto:" +
    encodeURIComponent(email.value.trim()) +
    "?subject=" +
    encodeURIComponent("请审阅分镜 · " + doc.name) +
    "&body=" +
    encodeURIComponent(
      "请打开以下链接查看分镜《" + doc.name + "》\n" + url(link),
    );
}
const path = "/frame/documents/" + encodeURIComponent(doc.id) + "/links";
const links = ref<Link[]>([]),
  history = ref<Snapshot[]>([]),
  label = ref(""),
  password = ref(""),
  days = ref(7),
  pinned = ref<number | null>(null),
  commenting = ref(false),
  approval = ref(false),
  downloads = ref(false),
  message = ref(""),
  busy = ref(false),
  ready = ref(false),
  expanded = ref(false);
const url = (link: Link) =>
  location.origin + location.pathname + "#/guest/" + link.ticket;
async function run(job: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try {
    await job();
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function reload() {
  links.value = await api<Link[]>(path);
}
const timeline = computed(() =>
  links.value
    .flatMap((link) => link.responses.map((row) => ({ row, link })))
    .sort((a, b) => b.row.createdAt.localeCompare(a.row.createdAt)),
);
function load() {
  return run(async () => {
    await reload();
    if (activityOnly) return;
    history.value = await versions(doc.id);
    if (!ready.value) {
      pinned.value = history.value[0]?.data.version ?? null;
      expanded.value = !links.value.length;
    }
    ready.value = true;
  });
}
onMounted(load);
function create() {
  return run(async () => {
    if (
      !pinned.value &&
      !confirm("客户将看到此后保存的所有草稿修改。确认分享当前稿？")
    )
      return;
    const created = await api<{ id: string }>(path, "POST", {
      label: label.value,
      pinned: pinned.value,
      password: password.value,
      days: days.value,
      commenting: commenting.value,
      approval: !!pinned.value && approval.value,
      downloads: downloads.value,
    });
    password.value = label.value = "";
    commenting.value = approval.value = downloads.value = false;
    expanded.value = false;
    await reload();
    select(created.id);
    message.value = "已创建，请复制链接";
  });
}
function revoke(link: Link) {
  if (!confirm("撤销「" + link.label + "」？该链接将永久失效。")) return;
  return run(async () => {
    await api(path + "/" + link.id, "DELETE");
    await reload();
    message.value = "链接已撤销";
  });
}
async function copy(link: Link) {
  try {
    await navigator.clipboard.writeText(url(link));
    message.value = "链接已复制";
  } catch {
    message.value = "请选择地址并手动复制";
  }
}
</script>
<template>
  <section v-if="activityOnly" class="client-events">
    <h3>客户审阅活动</h3>
    <p role="status" v-if="busy || message">
      {{ busy ? "正在读取…" : message }}
    </p>
    <p v-else-if="!timeline.length">暂无客户反馈</p>
    <div v-for="{ row, link } in timeline" class="event" :key="row.id">
      <b>{{ row.guestName }}</b> · {{ events[row.decision] }} ·
      {{ link.label }} · v{{ row.revisionNo }}
      <small>{{ new Date(row.createdAt).toLocaleString("zh-CN") }}</small>
      <p v-if="row.message">{{ row.message }}</p>
      <a
        v-if="
          link.ticket &&
          link.commenting &&
          row.decision === 'discussion' &&
          (link.pinned || doc.version === row.revisionNo) &&
          !(
            link.appearance.hideResolved &&
            link.responses.some(
              (r) => r.id === (row.parentKey || row.id) && r.resolved,
            )
          )
        "
        :href="url(link) + '?thread=' + (row.parentKey || row.id)"
        target="_blank"
        rel="noopener noreferrer"
        >查看讨论 ↗</a
      >
    </div>
  </section>
  <section v-else class="share-links">
    <div class="row">
      <Link2 /><strong class="grow">免登录审阅</strong
      ><button title="刷新链接与反馈" :disabled="busy" @click="load">
        <RefreshCw /></button
      ><button
        class="soft"
        :disabled="!ready || busy"
        @click="
          expanded = !expanded;
          select(activeId);
        "
      >
        {{ expanded ? "收起" : "新建链接" }}
      </button>
    </div>
    <form v-if="expanded" @submit.prevent="create">
      <label
        >链接名称<input
          v-model.trim="label"
          placeholder="例如，客户初审"
          maxlength="60"
      /></label>
      <label
        >分享版本<select
          v-model="pinned"
          aria-label="分享版本"
          @change="approval = false"
        >
          <option
            v-for="h in history"
            :value="h.data.version"
            :key="h.data.version"
          >
            v{{ h.data.version }} · {{ h.name || h.note || "历史稿" }}
          </option>
          <option :value="null">跟随当前稿（包括后续修改）</option>
        </select></label
      >
      <p v-if="!pinned" class="warning">
        客户可以看到未定稿的内容。需要审批时，请先在「版本」中保存固定版本。
      </p>
      <label
        >有效期<select v-model="days">
          <option v-for="d in [1, 3, 7, 14, 30, 90]" :value="d">
            {{ d }} 天
          </option>
        </select></label
      >
      <label
        >访问密码<input
          v-model="password"
          type="password"
          autocomplete="new-password"
          minlength="8"
          maxlength="72"
          placeholder="可选，至少 8 个字符"
      /></label>
      <div class="permissions">
        <label><input type="checkbox" checked disabled />查看</label>
        <label><input type="checkbox" v-model="commenting" />评论</label>
        <label
          ><input
            type="checkbox"
            v-model="approval"
            :disabled="!pinned"
          />审批</label
        >
        <label><input type="checkbox" v-model="downloads" />下载镜头表</label>
      </div>
      <button class="black create" :disabled="busy">创建审阅链接</button>
    </form>
    <template v-if="active && !expanded">
      <select
        v-if="links.length > 1"
        aria-label="选择客户链接"
        :value="active.id"
        :disabled="busy"
        @change="select(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="l in links" :key="l.id" :value="l.id">
          {{ l.label }} · {{ l.pinned ? "v" + l.pinned : "当前稿"
          }}{{ !l.ticket ? "（失效）" : "" }}
        </option>
      </select>
      <div class="meta">
        <b v-if="links.length === 1"
          >{{ active.label }} ·
          {{ active.pinned ? "v" + active.pinned : "当前稿" }}</b
        ><a
          v-if="active.ticket"
          :href="url(active)"
          target="_blank"
          rel="noopener noreferrer"
          ><Eye />客户视角预览</a
        >
      </div>
      <template v-if="active.ticket">
        <div class="box">
          <input
            aria-label="免登录链接"
            readonly
            :value="url(active)"
            @focus="($event.target as HTMLInputElement).select()"
          /><button title="复制链接" @click="copy(active)"><Copy /></button>
        </div>
        <form class="box" @submit.prevent="draft(active)">
          <input
            type="email"
            required
            v-model="email"
            placeholder="输入审阅人邮箱"
          /><button title="打开邮件草稿" :disabled="!email"><Mail /></button>
        </form>
        <small>邮件由本机邮件应用打开，请核对后自行发送。</small>
        <div class="meta">
          <span
            ><LockKeyhole />{{
              active.protectedByPassword ? "已设置访问密码" : "未设置访问密码"
            }}</span
          ><button @click="editingPassword = !editingPassword">
            {{
              editingPassword
                ? "取消"
                : active.protectedByPassword
                  ? "修改"
                  : "设置"
            }}
          </button>
        </div>
        <form
          v-if="editingPassword"
          @submit.prevent="update(active, 'password', newPassword)"
        >
          <input
            type="password"
            autocomplete="new-password"
            minlength="8"
            required
            placeholder="新密码，至少 8 个字符"
            v-model="newPassword"
          />
          <div class="row">
            <button class="black" :disabled="busy">保存密码</button
            ><button
              type="button"
              v-if="active.protectedByPassword"
              :disabled="busy"
              @click="update(active, 'password', '')"
            >
              移除密码
            </button>
          </div>
        </form>
      </template>
      <small>{{
        active.revoked
          ? "已撤销"
          : !active.ticket
            ? "已过期"
            : new Date(active.expires).toLocaleString("zh-CN") + " 到期"
      }}</small>
      <div v-if="active.ticket" :key="active.id">
        <details open>
          <summary>权限<ChevronDown /></summary>
          <button
            class="share-switch"
            v-for="(name, k) in permissions"
            role="switch"
            :aria-checked="active[k]"
            :disabled="busy || (!active.pinned && k === 'approval')"
            @click="update(active, k, !active[k])"
          >
            {{ name }}<i />
          </button>
          <button
            v-for="(name, k) in discussionOptions"
            :key="k"
            class="share-switch nested"
            role="switch"
            :aria-checked="active.appearance[k]"
            :disabled="
              busy || !active.commenting || (k === 'older' && !active.pinned)
            "
            @click="update(active, k, !active.appearance[k])"
          >
            {{ name }}<i />
          </button>
          <small v-if="!active.pinned">只有固定版本可审批</small>
          <button
            class="share-switch"
            role="switch"
            :aria-checked="active.appearance.version"
            :disabled="busy"
            @click="update(active, 'version', !active.appearance.version)"
          >
            显示版本号<i />
          </button>
        </details>
        <details open>
          <summary>外观<ChevronDown /></summary>
          <template v-for="(name, k) in displayOptions"
            ><button
              v-if="k !== 'version'"
              class="share-switch"
              role="switch"
              :aria-checked="active.appearance[k]"
              :disabled="busy"
              @click="update(active, k, !active.appearance[k])"
            >
              {{ name }}<i /></button
          ></template>
          <label class="meta"
            >字数统计<select
              aria-label="字数统计"
              :disabled="busy"
              :value="active.appearance.count"
              @change="
                update(
                  active,
                  'count',
                  ($event.target as HTMLSelectElement).value,
                );
                ($event.target as HTMLSelectElement).value =
                  active.appearance.count;
              "
            >
              <option v-for="(name, k) in countModes" :value="k">
                {{ name }}
              </option>
            </select></label
          >
        </details>
      </div>
      <details
        v-if="active.responses.length"
        class="responses"
        :key="'responses-' + active.id"
      >
        <summary>
          客户反馈 · 最近 {{ active.responses.length }} 条<ChevronDown />
        </summary>
        <div class="event" v-for="r in active.responses" :key="r.id">
          <b>{{ r.guestName }}</b> · v{{ r.revisionNo }} ·
          {{ events[r.decision] }}
          <small>{{ new Date(r.createdAt).toLocaleString("zh-CN") }}</small>
          <p v-if="r.message">{{ r.message }}</p>
          <small v-if="r.parentKey"
            >关联评论 ·
            {{
              active.responses.find((item) => item.id === r.parentKey)?.message
            }}</small
          >
          <div
            v-if="r.decision === 'discussion' && !r.parentKey && active.ticket"
            class="row"
          >
            <a
              v-if="
                active.commenting &&
                !(r.resolved && active.appearance.hideResolved) &&
                (active.pinned || doc.version === r.revisionNo)
              "
              :href="url(active) + '?thread=' + r.id"
              target="_blank"
              rel="noopener noreferrer"
              >{{ r.shotKey ? "定位镜头" : "查看讨论" }} ↗</a
            >
            <button
              v-if="!r.resolved && active.commenting"
              class="soft"
              @click="
                replying = replying === r.id ? '' : r.id;
                answer = '';
              "
            >
              {{ replying === r.id ? "取消" : "回复" }}
            </button>
            <button
              class="soft"
              :disabled="busy"
              @click="moderate(active, r, r.resolved ? 'reopen' : 'resolve')"
            >
              {{ r.resolved ? "重新打开" : "解决" }}
            </button>
          </div>
          <form
            v-if="
              replying === r.id &&
              active.ticket &&
              active.commenting &&
              !r.resolved
            "
            @submit.prevent="moderate(active, r, 'reply')"
          >
            <input
              placeholder="以项目团队身份公开回复"
              v-model="answer"
              maxlength="2000"
              required
            />
            <button class="black" :disabled="busy || !answer.trim()">
              发送回复
            </button>
          </form>
        </div>
      </details>
      <button
        v-if="active.ticket"
        class="revoke"
        :disabled="busy"
        @click="revoke(active)"
      >
        撤销链接
      </button>
    </template>
    <p role="status" v-if="busy || message">
      {{ busy ? "正在同步…" : message }}
    </p>
  </section>
</template>
<style scoped>
.share-links {
  line-height: 1.55;
  border-bottom: 1px solid var(--line);
  padding-bottom: 12px;
}
strong {
  font-size: 15px;
}
select,
input {
  width: 100%;
  border: 1px solid #dbdcd8;
  background: white;
  border-radius: 6px;
  padding: 9px;
  margin: 6px 0 10px;
}
.meta,
.box,
.share-switch,
summary,
.permissions,
.meta span,
a {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 7px;
}
.meta {
  margin: 12px 0;
  flex-wrap: wrap;
}
.meta select {
  width: auto;
  margin: 0;
}
a {
  background: #ecf5ff;
  color: #2266ab;
  padding: 5px 9px;
  border-radius: 6px;
  text-decoration: none;
}
.box {
  border: 1px solid #d6d8d5;
  border-radius: 7px;
  margin: 12px 0;
}
.box input {
  border: none;
  margin: 0;
}
.box button {
  border-left: 1px solid var(--line);
  border-radius: 0;
  padding: 10px;
}
small,
summary {
  color: #696c67;
  font-size: 12px;
}
details {
  border-top: 1px solid var(--line);
  margin-top: 14px;
  padding-top: 8px;
}
summary {
  font-weight: 600;
  cursor: pointer;
  margin: 6px 0;
  list-style: none;
}
summary::-webkit-details-marker {
  display: none;
}
details:not([open]) summary svg {
  transform: rotate(-90deg);
}
.share-switch {
  width: 100%;
  padding: 8px 0;
  min-height: 36px;
  font-size: 14px;
}
.share-switch i {
  width: 26px;
  height: 16px;
  box-shadow: inset 0 0 0 1.5px #181818;
  border-radius: 30px;
  padding: 5px;
}
.share-switch i:after {
  content: "";
  display: block;
  width: 6px;
  height: 6px;
  background: #161616;
  border-radius: 50%;
  transition: transform 0.15s;
}
.share-switch[aria-checked="true"] i {
  background: #161616;
}
.share-switch[aria-checked="true"] i:after {
  background: white;
  transform: translateX(10px);
}
.permissions {
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.permissions label {
  display: flex;
  align-items: center;
  gap: 4px;
}
.permissions input {
  width: auto;
  margin: 0;
  accent-color: #181818;
}
.create {
  width: 100%;
  padding: 10px;
}
.revoke {
  margin-top: 12px;
  color: #a13c31;
}
.warning {
  color: #8a5514;
}
[role="status"] {
  position: static;
  background: #edf4ef;
  padding: 8px;
  color: #245138;
  border-radius: 6px;
  margin: 0;
}
.nested {
  padding-left: 16px;
  border-left: 1px solid #ddd;
}
.event {
  padding: 14px 0;
  border-top: 1px solid #8883;
  overflow-wrap: anywhere;
}
.event small {
  display: block;
  margin: 6px 0;
}
.event p {
  white-space: pre-wrap;
}
.event .row {
  flex-wrap: wrap;
}
</style>
