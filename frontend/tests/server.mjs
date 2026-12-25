import { parse, compileScript } from "@vue/compiler-sfc";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// 只替换网络传输。请求体、CSRF、Pinia 监听与保存队列全部由生产代码生成。
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
globalThis.window = { setTimeout, addEventListener() {} };
globalThis.fetch = async (path, options) => {
  console.log(
    JSON.stringify({
      path,
      method: options.method,
      headers: options.headers,
      body: options.body,
    }),
  );
  const response = JSON.parse((await lines.next()).value);
  return new Response(response.body, { status: response.status });
};
const result = await build({
  stdin: {
    contents: `
    export {renderReview,renderTeam} from "./tests/review-render.mjs";
    export * from "./src/api/auth";
    export {api} from "./src/api/client";
    export * from "./src/api/workspace";
    export * from "./src/store";
    export * from "./src/history";
    export * from "./src/service";
    export {loadStars, isStarred, toggleStar} from "./src/api/stars";
    export {setActivePinia,createPinia} from "pinia";
  `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  plugins: [
    {
      name: "vue-test",
      setup(build) {
        build.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
          const { descriptor } = parse(await readFile(path, "utf8"), {
            filename: path,
          });
          return {
            contents: compileScript(descriptor, {
              id: "test",
              inlineTemplate: true,
            }).content,
            loader: "ts",
          };
        });
      },
    },
  ],
  write: false,
  bundle: true,
  platform: "node",
  format: "cjs",
  define: { "import.meta.env": "{}" },
});
const { createRequire } = await import("node:module");
const exports = {};
new Function("module", "require", result.outputFiles[0].text)(
  exports,
  createRequire(import.meta.url),
);
const app = exports.exports;
assert.equal((await app.setup()).needsSetup, true);
await app.signIn(true, "frameuser", "integration-only", "导演");
assert.equal((await app.me()).displayName, "导演");
await app.loadWorkspace();
app.setActivePinia(app.createPinia());
const store = app.useStudio();
assert.equal(store.d.projects.length, 0);
const root = app.project("主项目"),
  sub = app.project("子项目", root.id);
store.d.projects.push(root, sub);
const script = app.documentOf("剧本", sub.id, "脚本");
script.body = "第一幕";
const board = app.documentOf("拍摄", sub.id, "分镜", [
  app.blank(),
  app.blank(),
]);
store.d.docs.push(script, board);
async function saved() {
  await delay(20);
  for (let i = 0; i < 100 && app.pending.value; i++) await delay(50);
  assert.match(app.status.value, /^已保存 · 服务器已同步 \d{2}:\d{2}$/);
}
await saved();
store.d.docs[1].shots.reverse();
await saved();
await app.toggleStar(store.d.projects[1]);
assert.equal(app.isStarred(store.d.projects[1]),true);
const current = store.d.docs[1];
await app.api(
  "/frame/reviews/" + app.workspaceId() + "/" + current.id,
  "POST",
  {
    action: "post",
    shotId: current.shots[0].id,
    text: "审片",
    offset: 1.2,
    done: false,
  },
);
Object.assign(current, await app.versionCommand(current.id, "审阅稿"));
current.shots[0].comments = [];
Object.assign(current, await app.versionCommand(current.id, "", 1));
assert.equal(current.shots[0].comments[0].text, "审片");
await saved();
assert.equal((await app.versions(current.id)).length, 3);
await app.renderReview(current, await app.me());
await app.logout();
await assert.rejects(app.me(), { status: 401 });
await app.signIn(false, "frameuser", "integration-only", "");
await app.loadWorkspace();
assert.equal(app.workspace().docs[0].body, "第一幕");
assert.equal(app.workspace().docs[1].shots[0].id, store.d.docs[1].shots[0].id);
await app.loadStars();
assert.equal(app.isStarred(app.workspace().projects[1]), true);
assert.notEqual(app.workspace().projects[1].favorite, true);
assert.equal(app.workspace().docs[1].shots[0].comments[0].offset, 1.2);
assert.equal((await app.versions(board.id)).length, 3);
await app.renderTeam();
process.exit(0);
