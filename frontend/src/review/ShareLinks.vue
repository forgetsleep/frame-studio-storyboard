<script setup lang="ts">
import { ref, onMounted } from "vue";
import { Link2, Copy, LockKeyhole, RefreshCw } from "lucide-vue-next";
import { api } from "../api/client";
import { versions, type Snapshot } from "../history";
import type { Doc } from "../service";
const { doc } = defineProps<{ doc: Doc }>();
type ResponseRow = {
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
};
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
function load() {
  return run(async () => {
    await reload();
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
    await api(path, "POST", {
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
    message.value = "已创建，请复制链接。访问密码请单独告知客户。";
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
  <section class="share-links">
    <div class="row">
      <Link2 /><strong class="grow">免登录审阅</strong
      ><button title="刷新链接与反馈" :disabled="busy" @click="load">
        <RefreshCw /></button
      ><button
        class="soft"
        :disabled="!ready || busy"
        @click="expanded = !expanded"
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
    <p role="status">{{ message }}</p>
    <article v-for="l in links" :key="l.id">
      <div class="row">
        <LockKeyhole v-if="l.protectedByPassword" /><b class="grow">{{
          l.label
        }}</b
        ><span>{{ l.pinned ? "v" + l.pinned : "当前稿" }}</span>
      </div>
      <small>{{
        l.revoked
          ? "已撤销"
          : !l.ticket
            ? "已过期"
            : new Date(l.expires).toLocaleString() + " 到期"
      }}</small>
      <div>
        查看 {{ l.commenting ? " · 评论" : "" }}{{ l.approval ? " · 审批" : ""
        }}{{ l.downloads ? " · 下载镜头表" : "" }}
      </div>
      <template v-if="l.ticket">
        <input
          aria-label="免登录链接"
          readonly
          :value="url(l)"
          @focus="($event.target as HTMLInputElement).select()"
        />
        <div class="row">
          <button class="soft" @click="copy(l)"><Copy />复制链接</button
          ><button :disabled="busy" @click="revoke(l)">撤销链接</button>
        </div>
      </template>
      <details v-if="l.responses.length">
        <summary>客户反馈 · 最近 {{ l.responses.length }} 条</summary>
        <p v-for="r in l.responses" :key="r.id">
          <b>{{ r.guestName }}</b> · v{{ r.revisionNo }} ·
          {{
            r.decision === "approve"
              ? "通过"
              : r.decision === "changes"
                ? "要求修改"
                : "评论"
          }}<br />{{ r.message }}
        </p>
      </details>
    </article>
    <small
      >持有链接及所需密码即可访问。访客姓名由本人填写，反馈仅供内部核对。</small
    >
  </section>
</template>
<style scoped>
.share-links {
  padding-bottom: 18px;
  border-bottom: 1px solid var(--line);
  line-height: 1.6;
}
strong {
  font-size: 16px;
}
form,
article {
  padding: 14px;
  margin: 12px 0;
  border-radius: 10px;
  background: #f7f7f4;
  border: 1px solid var(--line);
}
article {
  background: white;
}
input,
select {
  width: 100%;
  padding: 8px;
  border: 1px solid #dddeda;
  border-radius: 6px;
  background: white;
  margin: 4px 0 11px;
}
.permissions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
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
small {
  color: #686961;
  margin: 6px 0;
}
.warning {
  color: #875311;
  margin-top: 0;
}
summary {
  cursor: pointer;
  margin-top: 10px;
}
[role="status"] {
  color: #336257;
}
</style>
