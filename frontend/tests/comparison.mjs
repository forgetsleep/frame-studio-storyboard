import { build } from "esbuild";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { waitForReview } from "./manual-session.mjs";
import { PassThrough } from "node:stream";
const code = await build({
  stdin: {
    contents:
      'export * from "./src/comparison.ts"; export * from "./src/service.ts"',
    resolveDir: process.cwd(),
  },
  write: false,
  format: "esm",
  bundle: true,
});
const { compare, blank, documentOf } = await import(
  "data:text/javascript;base64," +
    Buffer.from(code.outputFiles[0].contents).toString("base64")
);
const a = documentOf("a", "", "分镜", [blank(), blank(), blank()]);
const b = structuredClone(a);
b.shots.unshift(blank());
b.shots.pop();
assert.deepEqual(
  compare(a, b).map((r) => r.kind),
  ["新增", "未变", "未变", "删除"],
);
b.shots.reverse();
b.shots[0].images.push("new.png");
b.shots[0].sec = 8;
const rows = compare(a, b);
assert.deepEqual(
  rows.map((r) => r.kind),
  ["移动并修改", "移动", "新增", "删除"],
);
assert.deepEqual(
  rows[0].values.map((x) => x.label),
  ["画面", "时长"],
);
const script = documentOf("a", "", "脚本");
assert.equal(
  compare(script, { ...script, body: "新内容" })[0].values[0].right,
  "新内容",
);
const browser = await chromium.launch();
try {
  const a = await browser.newPage(),
    b = await browser.newPage();
  let done = false;
  const waiting = waitForReview(browser, new PassThrough()).then(
    () => (done = true),
  );
  await a.close();
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(done, false);
  await b.close();
  await Promise.race([
    waiting,
    new Promise((_, reject) =>
      setTimeout(() => reject(Error("未退出")), 2500).unref(),
    ),
  ]);
  assert(done);
} finally {
  await browser.close();
}
console.log("镜头增删、移动、画面时长、脚本、最后窗口关闭测试通过");
