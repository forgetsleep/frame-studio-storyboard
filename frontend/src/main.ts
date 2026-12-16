import { createApp } from "vue";
import { createRouter, createWebHashHistory } from "vue-router";
import { createPinia } from "pinia";
import SharedReview from "./review/SharedReview.vue";
import App from "./App.vue";
import Session from "./Session.vue";
import "./style.css";
import Invite from "./Invite.vue";
import { invitation } from "./api/invitation";
import { canLeave } from "./api/spaces";
invitation();
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/invite/:ticket?", component: Invite },
    { path: "/", redirect: "/0" },
    { path: "/review/:id", component: SharedReview },
    { path: "/:page?/:id?", component: App },
  ],
});
router.beforeEach((to, from) => {
  if (
    from.matched.length &&
    (to.query.invite !== undefined ||
      to.path.startsWith("/invite") ||
      from.path.startsWith("/invite"))
  ) {
    if (!canLeave()) return false;
    history.replaceState(null, "", location.pathname + "#" + to.fullPath);
    location.reload();
    return false;
  }
});
createApp(Session).use(createPinia()).use(router).mount("#app");
