<script setup lang="ts">
import ShareLinks from "./ShareLinks.vue";
import type { Doc } from "../service";
import { demo } from "../api/client";
import { user } from "../api/auth";
import { useStudio } from "../store";
const props = defineProps<{
  doc: Doc;
  external: boolean;
  activityOnly?: boolean;
}>();
function leader() {
  return (
    !props.external &&
    !!user.value &&
    useStudio().d.projects.some(
      (p) => p.id === props.doc.parent && p.leaderId === user.value?.id,
    )
  );
}
import { team } from "../api/spaces";
import { ref } from "vue";
import { useDiscussion } from "./useDiscussion";
const { feed, change, link } = useDiscussion();
const name = ref(""),
  job = ref("客户"),
  status = ref("");
async function grant(username: string, role: string) {
  try {
    await change({ action: "grant", username, job: role });
    name.value = "";
    status.value =
      role === "撤销" ? "已取消授权" : "已授权，请将链接交给该账号使用";
  } catch (e) {
    status.value = (e as Error).message;
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(link);
    status.value = "链接已复制";
  } catch {
    status.value = "请选中链接手动复制";
  }
}
</script>
<template>
  <p v-if="demo && !activityOnly" style="padding: 20px">
    当前为本地演示。请在正式工作空间打开分镜，设置客户链接和审阅权限。
  </p>
  <div v-else :class="{ access: !activityOnly }">
    <ShareLinks
      v-if="!demo && !external && (feed?.owner || leader())"
      :key="doc.id"
      :activity-only="activityOnly"
      :doc="doc"
    />
    <details v-if="!activityOnly">
      <summary>账号授权</summary>
      <p>我的岗位 · {{ feed?.job }}</p>
      <template v-if="feed?.owner">
        <p>
          此入口仅供已授权的账号登录使用。客户和外部审阅者只能查看公开评论。{{
            team
              ? "内部成员请通过团队成员页邀请。"
              : "其他岗位可查看团队评论并处理讨论。"
          }}
        </p>
        <form @submit.prevent="grant(name, job)">
          <input required v-model.trim="name" placeholder="已注册的账号" />
          <div class="row">
            <select class="grow" v-model="job">
              <option
                v-for="role in team
                  ? ['客户', '外部审阅者']
                  : [
                      '客户',
                      '外部审阅者',
                      '制片人',
                      '导演',
                      '编剧',
                      '分镜师',
                      '剪辑师',
                      '团队成员',
                    ]"
              >
                {{ role }}
              </option></select
            ><button class="black">授权或更新岗位</button>
          </div>
        </form>
        <hr />
        <div v-for="m in feed.members" class="row">
          <span class="grow">{{ m.username }} · {{ m.job }}</span
          ><button @click="grant(m.username, '撤销')">撤销</button>
        </div>
        <h3>登录后访问</h3>
        <input
          readonly
          :value="link"
          @focus="($event.target as HTMLInputElement).select()"
        /><button class="soft" @click="copy">复制审阅链接</button>
        <p role="status">{{ status }}</p></template
      >
      <p v-else>
        仅空间所有者可管理账号授权。{{
          feed?.internal
            ? "你可以查看团队评论。"
            : "你可以查看所有审阅者可见的评论。"
        }}
      </p>
    </details>
  </div>
</template>
<style scoped>
summary {
  cursor: pointer;
  padding: 12px 0;
  font-weight: 600;
}
.access {
  padding: 20px;
  overflow: auto;
  line-height: 1.9;
  overflow-wrap: anywhere;
}
.access input {
  border: 1px solid var(--line);
  border-radius: 7px;
  width: 100%;
  padding: 10px;
  margin: 6px 0 12px;
}
</style>
