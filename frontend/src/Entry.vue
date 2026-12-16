<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";

const router = useRouter();
const done = ref(false);
const language = document.documentElement.lang;
let timer: number;

// Reproduce the captured loading sequence locally without a challenge service.
function finish() {
  window.clearTimeout(timer);
  done.value = true;
  timer = window.setTimeout(() => router.replace("/0"), 950);
}
onMounted(() => {
  document.documentElement.lang = "en-US";
  timer = window.setTimeout(finish, 6000);
});
onUnmounted(() => {
  document.documentElement.lang = language;
  window.clearTimeout(timer);
});
</script>

<template>
  <div class="entry">
    <div role="main">
      <div class="entry-width">
        <div class="identity">
          <img
            src="/entry-icon.svg"
            width="32"
            height="32"
            alt="Icon for app.boords.com"
          />
          <h1>app.boords.com</h1>
        </div>
        <div v-show="!done">
          <h2>Performing security verification</h2>
          <p>
            This website uses a security service to protect against malicious
            bots. This page is displayed while the website verifies you are not
            a bot.
          </p>
          <button
            class="challenge"
            aria-label="Continue to storyboard workspace"
            @click="finish"
          >
            <span class="busy"
              ><i
                v-for="n in 8"
                :key="n"
                :style="{
                  transform:
                    'rotate(' + (n * 45 + 13) + 'deg) translateY(-13px)',
                }"
              ></i
            ></span>
            <span class="box"></span>
            <span class="brand" aria-hidden="true">
              <svg width="36" height="17" viewBox="0 0 36 17">
                <path
                  fill="#ff8317"
                  d="M1 16a5 5 0 0 1 5-5 5 5 0 0 1 7-5 8 8 0 0 1 15 4l-2 3H11l14 1-1 2Z"
                />
                <path fill="#ffb547" d="M29 8q7 0 7 8H26l2-2 6-1h-6Z" />
              </svg>
            </span>
          </button>
        </div>
        <h2 v-show="done" aria-live="polite">
          Verification successful. Waiting for app.boords.com to respond
        </h2>
      </div>
    </div>
    <div role="contentinfo" class="entry-width">
      <div class="credits">
        <div>Ray ID: <code>a69c2a2618072ef6</code></div>
        <div>
          Performance and Security by
          <a href="https://www.cloudflare.com/">Cloudflare</a
          ><span class="divider">&nbsp;</span
          ><a href="https://www.cloudflare.com/privacypolicy/">Privacy</a>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.entry {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: auto;
  background: white;
  color: #313131;
  font:
    400 16px/1.5 system-ui,
    -apple-system,
    "system-ui",
    "Segoe UI",
    Roboto,
    "Helvetica Neue",
    Arial,
    "Noto Sans",
    sans-serif,
    "Apple Color Emoji",
    "Segoe UI Emoji",
    "Segoe UI Symbol",
    "Noto Color Emoji";
}
[role="main"] {
  flex: 1;
}
.entry-width {
  width: 100%;
  max-width: 960px;
  padding: 0 32px;
  margin: auto;
}
[role="main"] .entry-width {
  margin: 128px auto;
}
.identity {
  display: flex;
  align-items: center;
  gap: 24px;
}
h1,
h2,
p {
  margin: 0;
  color: inherit;
}
h1 {
  font: 600 40px/50px system-ui;
}
h2 {
  letter-spacing: normal;
  font: 600 24px/30px system-ui;
  margin: 8px 0;
}
p {
  font: inherit;
}
.challenge {
  margin-top: 32px;
  width: min(300px, 100%);
  height: 65px;
  border: 1px solid #d9d9d9;
  border-radius: 2px;
  background: #f8f8f8;
  color: #111;
  font-size: 14px;
  gap: 8px;
  justify-content: flex-start;
  padding: 8px;
}
.busy {
  position: relative;
  width: 28px;
  height: 28px;
  animation: spin 1.5s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
i {
  position: absolute;
  left: 13px;
  top: 13px;
  border-radius: 50%;
  width: 3px;
  height: 3px;
  background: #149740;
}
.challenge:before {
  content: "Verifying...";
  order: 1;
}
.box {
  display: none;
  width: 24px;
  height: 24px;
  border: 2px solid #4c4c4c;
  background: white;
  border-radius: 3px;
}
.brand {
  order: 2;
  margin-left: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.brand:before {
  order: 1;
  content: "CLOUDFLARE";
  font: 1000 9px/12px system-ui;
  letter-spacing: 1.3px;
}
.brand:after {
  order: 2;
  content: "Privacy · Help";
  font: 8px/12px system-ui;
  text-decoration: underline;
  letter-spacing: 0.4px;
}
[role="contentinfo"] {
  font-size: 12px;
}
.credits a {
  display: inline-block;
}
.credits {
  border-top: 1px solid #d9d9d9;
  text-align: center;
  font-size: 12px;
  padding: 16px 0;
}
code {
  font: 12px monospace;
}
a {
  color: #0000ee;
  text-decoration: underline;
}
.divider {
  font-size: 0;
  display: inline-block;
  height: 12px;
  vertical-align: middle;
  border-left: 1px solid #ccc;
  margin: 0 8px;
}
@media (max-width: 959px) {
  .entry-width {
    padding: 0 24px;
  }
}
@media (max-width: 600px) {
  .entry-width {
    padding: 0 16px;
  }
  .busy {
    display: none;
  }
  .box {
    display: block;
  }
  .challenge:before {
    content: "Verify you are human";
  }
}
@media (max-width: 380px) {
  h1 {
    font-size: 10vw;
  }
  .identity {
    gap: 12px;
  }
  h2 {
    font-size: 6vw;
  }
}
@media (prefers-reduced-motion: reduce) {
  .busy {
    animation: none;
  }
}
</style>
