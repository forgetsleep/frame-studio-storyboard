<script setup lang="ts">
import { ref } from "vue";
const complete = ref(false);
</script>

<template>
  <div class="preview" lang="en-US">
    <main>
      <h1><img src="./preview-icon.svg" alt="" width="48" height="48" />app.boords.com</h1>
      <h2>Performing security verification</h2>
      <p>This website uses a security service to protect against malicious bots. This page is displayed while the website verifies you are not a bot.</p>
      <h2 v-show="complete" role="status">Verification successful. Waiting for app.boords.com to respond</h2>
      <button v-show="!complete" aria-label="Preview successful verification" @click="complete = true">
        <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
          <circle v-for="i in 8" :key="i" cx="15" cy="2" r="1.5" fill="#159447" :transform="'rotate('+ (i*45+12) +' 15 15)'"/>
        </svg>
        <span class="waiting">Verifying...</span>
        <span class="checkbox-label">Verify you are human</span>
        <span class="widget-brand">
          <svg width="36" height="17" viewBox="0 0 36 17" aria-hidden="true">
            <path fill="#ffa841" d="M23 16l4-9q9 0 9 9Z"/>
            <path fill="#fa801b" d="M0 16q0-5 6-6Q5 4 11 5Q16-4 24 2Q30 8 24 12H8l16 1-1 3Z"/>
          </svg>
          CLOUDFLARE
          <small><u>Privacy</u> · <u>Help</u></small>
        </span>
      </button>
      <div class="note">Local preview · <RouterLink to="/0">Open Frame Studio</RouterLink></div>
    </main>
    <footer>
      <div>Ray ID: <code>a69c2a2618072ef6</code></div>
      Performance and Security by <a href="https://www.cloudflare.com/">Cloudflare</a> <span>|</span> <a href="https://www.cloudflare.com/privacypolicy/">Privacy</a>
    </footer>
  </div>
</template>

<style scoped>
:global(body:has(.preview)) { background: white; }
.preview {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  max-width: 960px;
  margin: auto;
  padding: 0 32px;
  color: #313131;
  font: 16px/24px system-ui, sans-serif;
}
main { background: white; margin: 128px 0 32px; overflow: visible; }
h1 { margin: 0; display: flex; align-items: center; gap: 24px; padding: 0; font: 600 40px/48px system-ui; }
h1 img { margin: 0 -8px; transform: translateY(1px); }
h2 { letter-spacing: normal; margin: 8px 0; font: 600 24px/32px system-ui; }
p { margin: 0 0 32px; }
button {
  width: min(300px, 100%);
  height: 65px;
  padding: 8px;
  gap: 6px;
  border: 1px solid #d9d9d9;
  border-radius: 2px;
  background: #f8f8f8;
  font: 400 14px system-ui;
  color: black;
}
.widget-brand {
  display: grid;
  justify-items: end;
  margin-left: auto;
  font: 900 9px/13px system-ui;
  letter-spacing: 1px;
}
small { display: block; color: black; font: 8px/12px system-ui; letter-spacing: .4px; }
.checkbox-label { display: none; }
.note { font-size: 12px; margin-top: 8px; }
footer { border-top: 1px solid #d9d9d9; padding: 16px 0; text-align: center; font: 12px/18px system-ui; }
footer span { color: #bbb; margin: 0 4px; }
a { color: #0000ee; }
@media (max-width: 960px) { .preview { padding: 0 24px; } }
@media (max-width: 600px) {
  .preview { padding: 0 16px; }
  .waiting, button > svg { display: none; }
  .checkbox-label { display: flex; align-items: center; gap: 8px; }
  .checkbox-label::before { content: ""; width: 20px; height: 20px; border: 2px solid #505050; border-radius: 3px; background: white; }
}
@media (max-width: 380px) { h1 { font-size: 9vw; gap: 12px; } }
</style>
