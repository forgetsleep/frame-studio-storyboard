<script setup lang="ts">
import { channel } from "./api/invitation";
import { ref } from "vue";
import { user, profile, password, logout } from "./api/auth";
defineProps<{ pending: boolean }>();
const emit = defineEmits<{ close: [] }>();
import { roster, refreshRoster } from "./api/spaces";
const email = ref(
  roster.value.find((m) => m.id === user.value?.id)?.email || "",
);
const avatar = ref(
  roster.value.find((m) => m.id === user.value?.id)?.avatar || "",
);
function chooseAvatar(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (
    file.size > 130000 ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  ) {
    message.value = "请选择不超过 130 KB 的 PNG、JPEG 或 WebP 图片";
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    avatar.value = String(reader.result);
  };
  reader.readAsDataURL(file);
}
const name = ref(user.value!.displayName),
  old = ref(""),
  next = ref(""),
  message = ref(""),
  busy = ref(false);
async function submit(action: string) {
  busy.value = true;
  try {
    if (action === "profile") {
      user.value = await profile(name.value, avatar.value, email.value);
      await refreshRoster();
      message.value = "账户资料已更新";
    } else {
      if (action === "logout") await logout();
      else await password(old.value, next.value);
      channel.postMessage("changed");
      location.replace(location.pathname);
      location.reload();
    }
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div class="veil" @click.self="emit('close')">
    <div class="dialog" style="max-height: 94dvh; overflow: auto">
      <h2>
        {{ user?.username }} ·
        {{ user?.role === "MANAGER" ? "管理员" : "个人账户" }}
      </h2>
      <form @submit.prevent="submit('profile')">
        <img v-if="avatar" :src="avatar" width="38" height="38" />
        <label
          >个人头像<input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            @change="chooseAvatar"
        /></label>
        <label
          >显示名称<input required maxlength="60" v-model.trim="name"
        /></label>
        <label
          >邮箱<input
            type="email"
            :readonly="!!roster.find((m) => m.id === user?.id)?.email"
            v-model.trim="email"
            maxlength="254"
            placeholder="选填，绑定后用于接收邀请"
        /></label>
        <button :disabled="busy || pending">保存资料</button>
      </form>
      <form @submit.prevent="submit('password')">
        <input
          required
          type="password"
          autocomplete="current-password"
          placeholder="原密码"
          v-model="old"
        />
        <input
          required
          type="password"
          autocomplete="new-password"
          minlength="10"
          placeholder="新密码，至少 10 个字符"
          v-model="next"
        />
        <button :disabled="busy || pending">修改密码并退出</button>
      </form>
      <div role="status">{{ message }}</div>
      <div class="row">
        <button @click="emit('close')">关闭</button
        ><button
          class="black"
          :disabled="busy || pending"
          @click="submit('logout')"
        >
          退出登录
        </button>
      </div>
    </div>
  </div>
</template>
