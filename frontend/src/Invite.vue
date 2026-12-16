<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { Clapperboard, CheckCircle2 } from "lucide-vue-next";
import { api, ApiError, selectSpace } from "./api/client";
import { user, me, logout } from "./api/auth";
import {
  dateText,
  remaining,
  roleLabel,
  switchTo,
  canLeave,
  type Ticket,
} from "./api/spaces";
import { channel, checkTabs, clearInvitation } from "./api/invitation";
const props = defineProps<{ context: { id: string; token: string | null } }>();
const emit = defineEmits<{ login: [register: boolean] }>();
const { id, token } = props.context;
const path = "/invitations/" + id + "/";
type Preview = Ticket & {
  identity: string;
  status: string;
  accountEmail: string;
  accountAvatar: string;
};
const info = ref<Preview>(),
  busy = ref(false),
  invalid = ref(false),
  error = ref(""),
  email = ref(""),
  success = ref(false),
  switching = ref<boolean>();
const states: Record<string, string> = {
  EXPIRED: "该邀请链接已过期，请联系邀请人重新发送。",
  REVOKED: "该邀请已被邀请人撤销。",
  ACCEPTED: "此邀请已被接受。",
  REJECTED: "此邀请已拒绝。如需加入，请联系团队管理员重新邀请。",
};
const message = computed(() => {
  const i = info.value!;
  if (i.identity === "MEMBER" && i.status === "ACCEPTED")
    return "你已加入该团队。";
  if (i.status === "REJECTED" && i.identity === "MATCH")
    return "你已经拒绝此邀请。如需加入，请联系团队管理员重新邀请。";
  return (
    states[i.status] ||
    (
      {
        SENDER: "这是你发出的团队邀请。",
        OTHER: "当前登录账号与受邀账号不一致。",
        MEMBER: "你已加入该团队。",
        MISSING:
          "请补充受邀邮箱。专属链接只用于核对此次邀请，不代表邮箱已通过全局验证。",
      } as Record<string, string>
    )[i.identity]
  );
});
async function preview() {
  invalid.value = false;
  try {
    user.value = await me().catch((e) => {
      if (e instanceof ApiError && e.status === 401) return undefined;
      throw e;
    });
    selectSpace("", user.value?.id || "");
    if (!token || id === "invalid") {
      invalid.value = true;
      return;
    }
    info.value = await api<Preview>(path + "preview", "POST", { token });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) invalid.value = true;
    else error.value = "暂时无法读取邀请，请刷新重试。";
  }
}
onMounted(preview);
function home() {
  clearInvitation();
  history.replaceState(null, "", location.pathname + "#/0");
  location.reload();
}
async function change() {
  if (!canLeave() || busy.value) return;
  busy.value = true;
  try {
    if (!(await checkTabs())) return;
    await logout();
    channel.postMessage("changed");
    user.value = undefined;
    selectSpace("", "");
    emit("login", !!switching.value);
  } catch {
    error.value = "切换失败，请刷新重试。";
  } finally {
    busy.value = false;
  }
}
async function respond(accept: boolean) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const result = await api<Ticket>(
      path + (accept ? "accept" : "reject"),
      "POST",
      { token, email: email.value || undefined },
    );
    if (accept) {
      success.value = true;
      clearInvitation();
      setTimeout(() => switchTo(result.workspaceId, true), 1400);
    } else await preview();
  } catch {
    await preview();
    if (info.value?.status === "PENDING")
      error.value = "请核对受邀邮箱，或联系管理员确认最新邀请。";
  } finally {
    busy.value = false;
  }
}
async function openTeam(members = false) {
  try {
    const space = info.value!.workspaceId;
    await api("/workspaces/" + space);
    clearInvitation();
    sessionStorage.setItem("frame-space-" + user.value!.id, space);
    history.replaceState(
      null,
      "",
      location.pathname + (members ? "#/3" : "#/0"),
    );
    location.reload();
  } catch {
    error.value = "当前账号已无法进入这个团队。";
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(
      location.origin + location.pathname + "#/invite/" + id + "?key=" + token,
    );
    error.value = "邀请链接已复制";
  } catch {
    error.value = "复制失败，请允许浏览器使用剪贴板。";
  }
}
</script>
<template>
  <main class="landing">
    <section aria-live="polite">
      <strong><Clapperboard />绘镜</strong>
      <template v-if="success"
        ><CheckCircle2 class="check" />
        <h1>加入团队成功</h1>
        <p>正在进入{{ info?.name }}…</p></template
      >
      <template v-else-if="invalid"
        ><h1>邀请链接无效</h1>
        <p>请重新打开完整链接，或联系邀请人获取最新邀请。</p></template
      >
      <template v-else-if="info">
        <img v-if="info.avatar" :src="info.avatar" alt="" /><b
          v-else
          class="mark"
          >{{ info.name[0] }}</b
        >
        <div>
          {{
            info.identity === "SENDER"
              ? "你发出的团队邀请"
              : info.inviter + " 邀请你加入"
          }}
        </div>
        <h1>{{ info.name }}</h1>
        <dl>
          <dt>受邀邮箱</dt>
          <dd>{{ info.email }}</dd>
          <dt>受邀岗位</dt>
          <dd>{{ info.job }}</dd>
          <dt>成员权限</dt>
          <dd>{{ roleLabel[info.role] }}</dd>
          <template v-if="info.identity === 'SENDER'"
            ><dt>邀请时间</dt>
            <dd>{{ dateText(info.createdAt) }}</dd>
            <dt>邀请状态</dt>
            <dd>
              {{
                {
                  PENDING: "待接受",
                  ACCEPTED: "已接受",
                  REJECTED: "已拒绝",
                  EXPIRED: "已过期",
                  REVOKED: "已撤销",
                }[info.status]
              }}
            </dd></template
          >
          <dt>有效期</dt>
          <dd>
            {{ dateText(info.expiresAt) }} · {{ remaining(info.expiresAt) }}
          </dd>
        </dl>
        <div v-if="user" class="who">
          <img v-if="info.accountAvatar" :src="info.accountAvatar" alt="" /><b
            v-else
            >{{ user.displayName[0] }}</b
          >
          <div>
            当前登录身份 · {{ user.displayName }}<br />{{
              info.accountEmail || user.username
            }}
          </div>
        </div>
        <p v-if="message" :class="{ warn: info.identity === 'OTHER' }">
          {{ message }}
        </p>
        <template v-if="switching !== undefined">
          <p>
            切换账号会退出此浏览器其他标签页中的当前账号。请先保存修改和评论草稿。
          </p>
          <button class="black" :disabled="busy" @click="change">
            确认切换</button
          ><button @click="switching = undefined">取消</button>
        </template>
        <template v-else-if="info.identity === 'SENDER'">
          <button v-if="info.status === 'PENDING'" class="black" @click="copy">
            复制邀请链接
          </button>
          <button v-if="info.workspaceId" @click="openTeam(true)">
            查看团队成员
          </button>
        </template>
        <button
          v-else-if="info.identity === 'MEMBER'"
          class="black"
          @click="openTeam()"
        >
          进入团队工作空间
        </button>
        <template v-else-if="info.status === 'PENDING'">
          <template v-if="!user"
            ><button class="black" @click="emit('login', false)">
              登录并继续</button
            ><button @click="emit('login', true)">注册新账号</button></template
          >
          <template v-else-if="info.identity === 'OTHER'"
            ><button class="black" @click="switching = false">
              切换账号并继续</button
            ><button @click="switching = true">注册受邀账号</button></template
          >
          <form v-else @submit.prevent="respond(true)">
            <input
              v-if="info.identity === 'MISSING'"
              required
              type="email"
              v-model.trim="email"
              placeholder="请输入完整受邀邮箱"
            />
            <button class="black" :disabled="busy">接受邀请</button
            ><button
              type="button"
              :disabled="busy || (!info.accountEmail && !email)"
              @click="respond(false)"
            >
              拒绝邀请</button
            ><button type="button" @click="switching = false">
              使用其他账号
            </button>
          </form>
        </template>
      </template>
      <p v-else-if="!error">正在核对邀请…</p>
      <p v-if="error" role="status">{{ error }}</p>
      <button
        v-if="
          !success &&
          switching === undefined &&
          (user || invalid || (info?.status !== 'PENDING' && info))
        "
        class="back"
        @click="home"
      >
        {{ user ? "返回当前工作空间" : "前往登录" }}
      </button>
      <footer>专属邀请仅限本人使用，请勿公开分享。</footer>
    </section>
  </main>
</template>
<style scoped>
.landing {
  height: 100dvh;
  overflow: auto;
  display: flex;
  padding: 20px 14px;
  background: #f6f6f4;
}
section {
  margin: auto;
  background: white;
  border: 1px solid var(--line);
  border-radius: 18px;
  box-shadow: 0 10px 32px #19191806;
  width: min(456px, 100%);
  padding: clamp(20px, 5vw, 34px);
  text-align: center;
  overflow-wrap: anywhere;
  font-size: 14px;
}
strong,
.who {
  display: flex;
  align-items: center;
  gap: 9px;
  text-align: left;
}
strong {
  font-size: 18px;
  margin-bottom: 24px;
}
.mark,
img,
.who b {
  display: grid;
  place-items: center;
  width: 54px;
  height: 54px;
  border-radius: 15px;
  margin: 0 auto 14px;
  background: #e6ebff;
  color: #435184;
  font-size: 24px;
  object-fit: cover;
}
h1 {
  font-size: 22px;
  margin: 4px 0 20px;
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  text-align: left;
  gap: 10px;
  padding: 16px 0;
  border-block: 1px solid var(--line);
  font-size: 13px;
}
dd {
  text-align: right;
  margin: 0;
  font-weight: 500;
}
dt,
footer,
.back {
  color: #70716c;
}
.who {
  font-size: 13px;
  margin: 16px 0;
}
.who img,
.who b {
  width: 36px;
  height: 36px;
  margin: 0;
  font-size: 16px;
  border-radius: 50%;
  flex: none;
}
button,
input {
  width: 100%;
  min-height: 41px;
  border-radius: 9px;
  margin-top: 8px;
  border: 1px solid var(--line);
  padding: 8px 12px;
}
.back {
  border: none;
}
footer {
  margin-top: 18px;
  font-size: 12px;
}
.warn {
  background: #fff6e5;
  color: #895312;
  padding: 10px;
  border-radius: 8px;
}
.check {
  color: #367256;
  width: 40px;
  height: 40px;
}
</style>
