<script setup lang="ts">
import { ref, onMounted } from "vue";
import { Clapperboard } from "lucide-vue-next";
import { demo, ApiError } from "./api/client";
import { enterSpace } from "./api/spaces";
import Invite from "./Invite.vue";
import { invitation, channel } from "./api/invitation";
const context = invitation();
const authenticating = ref(false);
function login(create: boolean) {
  username.value = name.value = email.value = password.value = "";
  register.value = create;
  authenticating.value = true;
  error.value = "";
}
const email = ref("");
import { me, user, setup, signIn } from "./api/auth";
const ready = ref(demo),
  busy = ref(false),
  register = ref(false),
  first = ref(false);
const username = ref(""),
  password = ref(""),
  name = ref(""),
  error = ref(""),
  retry = ref(false);
async function enter(submit = false) {
  busy.value = true;
  error.value = "";
  retry.value = false;
  try {
    if (submit)
      user.value = await signIn(
        register.value,
        username.value,
        password.value,
        name.value,
        email.value,
      );
    else {
      first.value = (await setup()).needsSetup;
      register.value = first.value;
      try {
        user.value = await me();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return;
        throw e;
      }
    }
    password.value = "";
    if (submit) channel.postMessage("changed");
    if (context) {
      authenticating.value = false;
      return;
    }
    await enterSpace();
    ready.value = true;
  } catch (e) {
    password.value = "";
    error.value = (e as Error).message;
    retry.value = !submit || !!user.value;
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  if (!demo && !context) void enter();
});
</script>
<template>
  <Invite v-if="context && !authenticating" :context="context" @login="login" />
  <RouterView
    :key="$route.params.page === undefined ? $route.fullPath : undefined"
    v-else-if="ready"
  />
  <main v-else class="signin">
    <form @submit.prevent="enter(retry ? false : true)">
      <strong><Clapperboard />绘镜</strong>
      <h1>
        {{ first ? "创建管理员" : register ? "注册账号" : "登录工作空间" }}
      </h1>
      <span v-if="context">完成后将返回团队邀请，由你确认是否加入。</span>
      <label
        >账号<input
          required
          pattern="[a-zA-Z0-9_]{3,40}"
          placeholder="3–40 位字母、数字或下划线"
          autocomplete="username"
          v-model.trim="username"
      /></label>
      <label v-if="register"
        >显示名称<input required maxlength="60" v-model.trim="name"
      /></label>
      <label v-if="register"
        >邮箱<input
          :required="!!context"
          type="email"
          maxlength="254"
          v-model.trim="email"
          :placeholder="
            context ? '请填写受邀邮箱' : '选填，加入团队时使用受邀邮箱'
          "
      /></label>
      <label
        >密码<input
          type="password"
          required
          :minlength="register ? 10 : 1"
          :autocomplete="register ? 'new-password' : 'current-password'"
          :placeholder="register ? '至少 10 个字符' : '输入密码'"
          v-model="password"
      /></label>
      <div role="alert" v-if="error">{{ error }}</div>
      <button v-if="retry" type="button" class="black" @click="enter()">
        重新连接
      </button>
      <button v-else class="black" :disabled="busy">
        {{
          busy
            ? "正在连接…"
            : first
              ? "初始化并进入工作空间"
              : register
                ? context
                  ? "注册并继续"
                  : "注册并进入"
                : "登录"
        }}
      </button>
      <button
        v-if="!first && !retry"
        type="button"
        :disabled="busy"
        @click="
          register = !register;
          error = '';
        "
      >
        {{ register ? "已有账号，去登录" : "创建新账号" }}
      </button>
      <button
        v-if="context"
        :disabled="busy"
        type="button"
        @click="authenticating = false"
      >
        返回邀请
      </button>
    </form>
  </main>
</template>
<style scoped>
.signin {
  display: grid;
  place-items: center;
  height: 100dvh;
  grid-template-columns: minmax(0, 1fr);
  background: #f6f6f4;
  padding: 18px;
  overflow: auto;
}
form {
  display: grid;
  width: min(380px, 100%);
  gap: 18px;
  background: white;
  padding: 32px;
  border: 1px solid #e5e5e3;
  border-radius: 18px;
  box-shadow: 0 10px 32px #19191806;
}
strong {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
}
h1 {
  font-size: 24px;
  margin: 4px 0;
}
label {
  display: grid;
  gap: 7px;
  font-weight: 500;
}
input,
button {
  width: 100%;
  height: 42px;
  border-radius: 9px;
  justify-content: center;
}
input {
  padding: 0 12px;
  border: 1px solid #ddd;
}
[role="alert"] {
  color: #b53529;
}
</style>
