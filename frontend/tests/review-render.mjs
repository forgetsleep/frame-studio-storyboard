// 使用 Vue 内存渲染器检查组件事件与响应式状态，不测量浏览器布局。
import { createRenderer, h, nextTick } from "vue";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { provideDiscussion } from "../src/review/useDiscussion";
import ReviewWorkspace from "../src/review/ReviewWorkspace.vue";
import { user } from "../src/api/auth";
class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.props = {};
    this.style = {};
    this.scrollTop = 0;
    this.listeners = {};
    this.options = [];
  }
  addEventListener(k, v) {
    this.listeners[k] = v;
  }
  removeEventListener() {}
  setAttribute() {}
  removeAttribute() {}
  focus() {}
  getRootNode() {
    return this;
  }
  closest() {
    return null;
  }
  get inner() {
    return (this.text || "") + this.children.map((c) => c.inner).join("");
  }
  all() {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
  querySelector(selector) {
    return this.all().find(
      (c) => c.props["data-comment"] === selector.split('"')[1],
    );
  }
  scrollIntoView() {
    this.scrolled = true;
  }
}
function remove(el) {
  const list = el.parent?.children;
  if (list && list.includes(el)) list.splice(list.indexOf(el), 1);
}
const renderer = createRenderer({
  createElement: (t) => new Element(t),
  createComment: () => new Element("#"),
  createText: (text) => Object.assign(new Element("text"), { text }),
  insert(el, p, anchor) {
    remove(el);
    el.parent = p;
    p.children.splice(
      anchor ? p.children.indexOf(anchor) : p.children.length,
      0,
      el,
    );
    if (el.tagName === "OPTION") p.options.push(el);
  },
  remove,
  parentNode: (n) => n.parent,
  nextSibling: (n) => n.parent?.children[n.parent.children.indexOf(n) + 1],
  patchProp(el, k, old, v) {
    el.props[k] = v;
    if (k === "value") el.value = v;
  },
  setText(n, t) {
    n.text = t;
  },
  setElementText(n, t) {
    n.children = [];
    n.text = t;
  },
  setScopeId() {},
});
export async function renderReview(doc, actor) {
  globalThis.location = { origin: "", pathname: "/" };
  globalThis.HTMLElement = Element;
  globalThis.Document = class {};
  globalThis.ShadowRoot = class {};
  globalThis.CSS = { escape: (s) => s };
  globalThis.document = { hidden: false };
  window.removeEventListener = () => {};
  user.value = actor;
  const root = new Element("root");
  const app = renderer.createApp({
    setup() {
      provideDiscussion(doc.id);
      return () => h(ReviewWorkspace, { doc });
    },
  });
  app.component("RouterLink", () => h("a"));
  const items = (cls) =>
    root.all().filter((el) => el.props.class?.split(" ").includes(cls));
  const item = (cls) => items(cls)[0];
  const click = async (el) => {
    el.props.onClick({ stopPropagation() {}, preventDefault() {} });
    await nextTick();
    await nextTick();
    await nextTick();
  };
  try {
    app.mount(root);
    for (let i = 0; !item("note-badge") && i < 100; i++) await delay(20);
    assert.equal(item("note-badge").inner.trim(), "1");
    assert.equal(item("group-name").inner.includes("镜头 1"), true);
    await click(item("note-text"));
    assert.equal(item("flash").scrolled, true);
    assert.match(item("navigator").inner, /镜头 1/);
    const input = root.all().find((n) => n.tagName === "TEXTAREA");
    input.props["onUpdate:modelValue"]("草稿");
    await click(root.all().find((n) => n.props.title === "下一镜"));
    assert.equal(items("feedback").length, 0);
    assert.equal(input.value, "");
    await click(root.all().find((n) => n.props.title === "上一镜"));
    assert.equal(input.value, "草稿");
    await click(item("close-shot"));
    assert.equal(items("group-name").length, 1);
    await click(
      root
        .all()
        .find((n) => n.tagName === "BUTTON" && n.inner.trim() === "回复"),
    );
    assert.match(item("compose").inner, /正在回复/);
    assert.match(item("compose").inner, /镜头 1/);
    input.props["onUpdate:modelValue"]("回复意见");
    await nextTick();
    await item("compose").props.onSubmit({ preventDefault() {} });
    await nextTick();
    assert.equal(items("feedback").length, 2);
    assert.equal(item("note-badge").inner.trim(), "2");
    console.error(
      "PASS Vue 审阅角标、分组、定位事件、高亮、上下镜、草稿隔离和返回",
    );
  } finally {
    app.unmount();
  }
}

import Session from "../src/Session.vue";
import Invite from "../src/Invite.vue";
import { logout, signIn } from "../src/api/auth";
import TeamMembers from "../src/TeamMembers.vue";
import { dialog, active, roster, enterSpace } from "../src/api/spaces";
import { api } from "../src/api/client";
import { workspace } from "../src/api/workspace";
export async function renderTeam() {
  const memory = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => memory.get(k),
    setItem: (k, v) => memory.set(k, v),
  };
  globalThis.history = { replaceState() {} };
  location.reload = () => {};
  window.setInterval = () => 0;
  const team = await api("/workspaces", "POST", { name: "绘镜测试团队" });
  const invitation = await api(
    "/workspaces/" + team.id + "/invitations",
    "POST",
    {
      email: "test@example.org",
      assignment: { role: "MEMBER", job: "摄影师" },
    },
  );
  const second = await api("/workspaces/" + team.id + "/invitations", "POST", {
    email: "other@example.org",
    assignment: { role: "MEMBER", job: "编剧" },
  });
  sessionStorage.setItem("frame-space-" + user.value.id, team.id);
  await enterSpace();
  assert.equal(active.value.id, team.id);
  assert.equal(workspace().projects.length, 0);
  assert.equal(roster.value[0].role, "OWNER");
  const root = new Element("root");
  const app = renderer.createApp(TeamMembers);
  try {
    app.mount(root);
    root
      .all()
      .find((el) => el.tagName === "BUTTON" && el.inner.includes("待接受邀请"))
      .props.onClick();
    await nextTick();
    for (let i = 0; !root.inner.includes(invitation.email) && i < 100; i++)
      await delay(20);
    assert.match(root.inner, /待接受邀请/);
    assert.match(root.inner, /摄影师/);
    const search = root.all().find((el) => el.props.placeholder === "搜索成员");
    search.props["onUpdate:modelValue"]("摄影师");
    await nextTick();
    assert.doesNotMatch(root.inner, /所有者/);
    assert.match(root.inner, /test@example.org/);
    root
      .all()
      .find((el) => el.tagName === "BUTTON" && el.inner.trim() === "邀请成员")
      .props.onClick();
    assert.equal(dialog.value, "邀请成员");
    console.error("PASS Vue 切换团队、服务端成员与邀请、岗位搜索和邀请按钮");
  } finally {
    app.unmount();
  }

  const render = async (text, act) => {
    const node = new Element("root");
    const page = renderer.createApp(Invite, { context: invitation });
    try {
      page.mount(node);
      for (let i = 0; i < 120 && !node.inner.includes(text); i++)
        await delay(15);
      assert(node.inner.includes(text), node.inner);
      if (act) await act(node);
    } finally {
      page.unmount();
    }
  };
  await render("这是你发出的团队邀请");
  await logout();
  await render("登录并继续", (node) =>
    assert(!node.inner.includes(invitation.email)),
  );
  sessionStorage.removeItem = (k) => memory.delete(k);
  location.hash = "#/0?invite=" + invitation.id + "&key=" + invitation.token;
  history.replaceState = (_, __, path) => {
    location.hash = path.slice(path.indexOf("#"));
  };
  async function openSession(start, action) {
    const node = new Element("root");
    const page = renderer.createApp(Session);
    page.component("RouterView", () => h("div"));
    const wait = async (text) => {
      for (let i = 0; i < 140 && !node.inner.includes(text); i++)
        await delay(15);
      assert(node.inner.includes(text), node.inner);
    };
    const click = async (label) => {
      await node
        .all()
        .find((el) => el.tagName === "BUTTON" && el.inner.trim() === label)
        .props.onClick();
      await nextTick();
    };
    const submit = async (values) => {
      node
        .all()
        .filter((el) => el.tagName === "INPUT")
        .forEach((el, i) => el.props["onUpdate:modelValue"](values[i]));
      await nextTick();
      await node
        .all()
        .find((el) => el.tagName === "FORM")
        .props.onSubmit({ preventDefault() {} });
      await nextTick();
    };
    try {
      page.mount(node);
      await wait(start);
      assert.equal(location.hash, "#/invite/" + invitation.id);
      await action({ node, wait, click, submit });
    } finally {
      page.unmount();
    }
  }
  await openSession("登录并继续", async ({ click, submit, wait }) => {
    await click("注册新账号");
    await submit(["correct", "受邀者", invitation.email, "integration-only"]);
    await wait("接受邀请");
  });
  await logout();
  await signIn(
    true,
    "wrongname",
    "integration-only",
    "其他",
    "other@example.org",
  );
  await openSession("切换账号并继续", async ({ node, click, submit, wait }) => {
    assert(!node.inner.includes("接受邀请"));
    await click("切换账号并继续");
    await click("确认切换");
    await wait("登录工作空间");
    await submit(["correct", "incorrect"]);
    await wait("账号或密码错误");
    await submit(["correct", "integration-only"]);
    await wait("接受邀请");
  });
  console.error(
    "PASS 旧邀请转入新页面、注册恢复、刷新、账号切换、登录失败及重试",
  );
  await render("接受邀请", async (node) => {
    await node
      .all()
      .find((el) => el.tagName === "BUTTON" && el.inner.trim() === "拒绝邀请")
      .props.onClick();
    await nextTick();
    assert.match(node.inner, /你已经拒绝/);
  });
  console.error("PASS Vue 邀请人、未登录、账号不符、匹配及拒绝邀请");
  await logout();
  await signIn(false, "wrongname", "integration-only", "");
  location.hash = "#/invite/" + second.id + "?key=" + second.token;
  const view = new Element("root");
  const landing = renderer.createApp(Session);
  landing.component("RouterView", () => h("div"));
  try {
    landing.mount(view);
    for (let i = 0; i < 100 && !view.inner.includes("接受邀请"); i++)
      await delay(15);
    await view
      .all()
      .find((el) => el.tagName === "FORM")
      .props.onSubmit({ preventDefault() {} });
    await nextTick();
    assert.match(view.inner, /加入团队成功/);
    await delay(1550);
    assert.equal(location.hash, "#/0");
    await enterSpace();
    assert.equal(active.value.id, team.id);
    assert.equal(roster.value.length, 2);
    assert.equal(roster.value.find((m) => m.id === user.value.id).job, "编剧");
    console.error("PASS 接受、跳转、工作空间与成员刷新");
  } finally {
    landing.unmount();
  }
}
