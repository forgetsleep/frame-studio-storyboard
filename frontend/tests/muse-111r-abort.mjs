// 11.1-R 探针：按 Codex abort.mjs 方法在隔离端口 5287 复现/验证草稿事务语义。
// 构建：node_modules/.bin/esbuild src/api/drafts.ts --bundle --global-name=probe --outfile=probe.js
// VM 无 Chrome 时用 Playwright Chromium 等价复现（FRAME_BROWSER_PATH），Mac 可设 FRAME_BROWSER_CHANNEL=chrome。
// 场景：T01 事务中止进兜底且可重开 / T02 IDB 不可用 / T03 配额(注入) / T04 双失败明确未保存且旧副本不删 /
//       快速连续写入顺序 / 旧 seq 不覆盖新 seq / 兜底成功后重开读取。
import { chromium } from "playwright";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const front = path.join(here, "..");
const probeJs = path.join(front, "probe.js");
execFileSync(path.join(front, "node_modules/.bin/esbuild"),
  ["src/api/drafts.ts", "--bundle", "--global-name=probe", "--outfile=probe.js"],
  { cwd: front, stdio: "inherit" });
const bundle = fs.readFileSync(probeJs, "utf8");
const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end("<!doctype html><title>probe</title><body>probe</body>");
});
await new Promise((r) => server.listen(5287, "127.0.0.1", r));
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH ? { executablePath: process.env.FRAME_BROWSER_PATH }
  : process.env.FRAME_BROWSER_CHANNEL ? { channel: process.env.FRAME_BROWSER_CHANNEL } : {});
const results = [];
async function scenario(name, fn) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  try {
    await p.goto("http://127.0.0.1:5287/");
    await p.addScriptTag({ content: bundle });
    await fn(p);
    results.push("PASS " + name); console.log("PASS", name);
  } catch (e) {
    results.push("FAIL " + name + ": " + e.message); console.log("FAIL", name, e.message);
    process.exitCode = 1;
  } finally { await ctx.close().catch(() => {}); }
}
const rec = (key, seq, body) => ({
  key, format: 1, accountId: "acc1", workspaceId: "ws1", docId: "doc-" + key,
  docName: "test", tabId: "tab1", baseRevision: 3, editedAt: Date.now(), seq,
  payload: { id: "doc-" + key, name: "test", parent: "p1", type: "脚本", status: "草稿",
    body, visual: "", dual: false, selected: "", shots: [] },
});

// T01：put 成功后强制 abort —— 不得报 IDB 已保存；必须进 localStorage 兜底且重开可读
await scenario("T01 abort-after-put falls back and reopens", async (p) => {
  const out = await p.evaluate(async (record) => {
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const req = orig.apply(this, args);
      req.addEventListener("success", () => { try { this.transaction.abort(); } catch {} });
      return req;
    };
    const result = await probe.saveDraft(record);
    IDBObjectStore.prototype.put = orig;
    const fallback = localStorage.getItem("huijing-draft111-demo");
    const listed = await probe.listDrafts("acc1", "ws1");
    return { result, state: { ...probe.draftState.value },
      fallbackBody: fallback ? JSON.parse(fallback).payload.body : null,
      count: listed.length, listedBody: listed[0]?.payload?.body ?? null };
  }, rec("demo", 1, "abort-body"));
  console.log("T01 detail", JSON.stringify(out));
  assert.equal(out.result, true, "兜底成功应返回 true");
  assert.equal(out.state.state, "local");
  assert.equal(out.fallbackBody, "abort-body", "abort 后必须写入 localStorage 兜底");
  assert.equal(out.count, 1, "重开 listDrafts 应找回兜底稿");
  assert.equal(out.listedBody, "abort-body");
  // 重开页面（新文档）后仍可读
  await p.reload(); await p.addScriptTag({ content: bundle });
  const again = await p.evaluate(async () => (await probe.listDrafts("acc1", "ws1")).map((r) => r.payload.body));
  assert.deepEqual(again, ["abort-body"], "刷新后兜底稿仍可找回");
});

// T02：IndexedDB 不可用 -> 兜底
await scenario("T02 indexedDB unavailable falls back", async (p) => {
  const out = await p.evaluate(async (record) => {
    Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
    const result = await probe.saveDraft(record);
    return { result, state: probe.draftState.value.state,
      fb: JSON.parse(localStorage.getItem("huijing-draft111-demo") || "null")?.payload?.body };
  }, rec("demo", 1, "no-idb"));
  assert.equal(out.result, true); assert.equal(out.state, "local"); assert.equal(out.fb, "no-idb");
});

// T03：IDB 配额错误(注入 request error) -> 兜底；且旧兜底在新写入确认前不被删除
await scenario("T03 quota error falls back, old copy kept until confirmed", async (p) => {
  const out = await p.evaluate(async ([oldR, newR]) => {
    localStorage.setItem("huijing-draft111-demo", JSON.stringify(oldR));
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      const req = orig.call(this, { key: "__quota__" });
      // 模拟配额：中止事务并让 request 报错路径生效
      req.addEventListener("success", () => { try { this.transaction.abort(); } catch {} });
      return req;
    };
    const result = await probe.saveDraft(newR);
    IDBObjectStore.prototype.put = orig;
    return { result, fb: JSON.parse(localStorage.getItem("huijing-draft111-demo")).payload.body,
      state: probe.draftState.value.state };
  }, [rec("demo", 1, "old-valid"), rec("demo", 2, "new-body")]);
  assert.equal(out.result, true); assert.equal(out.fb, "new-body"); assert.equal(out.state, "local");
});

// T04：双失败 -> 明确未保存，旧有效副本保留不删
await scenario("T04 double failure reports unsaved and keeps old copy", async (p) => {
  const out = await p.evaluate(async ([oldR, newR]) => {
    localStorage.setItem("huijing-draft111-demo", JSON.stringify(oldR));
    Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
    const origSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function () { throw new DOMException("quota", "QuotaExceededError"); };
    const result = await probe.saveDraft(newR);
    Storage.prototype.setItem = origSet;
    return { result, state: { ...probe.draftState.value },
      fb: JSON.parse(localStorage.getItem("huijing-draft111-demo")).payload.body };
  }, [rec("demo", 1, "old-valid"), rec("demo", 2, "new-body")]);
  console.log("T04 detail", JSON.stringify(out));
  assert.equal(out.result, false, "双失败不得报成功");
  assert.equal(out.state.state, "failed", "双失败 draftState 必须为 failed");
  assert.match(out.state.message, /未能保存|未保存/);
  assert.equal(out.fb, "old-valid", "新稿未可靠写入前不得删除最后有效副本");
});

// 快速连续写入：串行队列保证最终为最新 seq；旧 seq 迟到不覆盖
await scenario("R1 rapid writes keep newest, stale seq ignored", async (p) => {
  const out = await p.evaluate(async (records) => {
    const ps = records.map((r) => probe.saveDraft(r));
    await Promise.all(ps);
    const listed = await probe.listDrafts("acc1", "ws1");
    // 迟到的旧 seq
    await probe.saveDraft({ ...records[0], payload: { ...records[0].payload, body: "stale" } });
    const after = await probe.listDrafts("acc1", "ws1");
    return { body: listed[0]?.payload?.body, seq: listed[0]?.seq,
      afterBody: after[0]?.payload?.body, afterSeq: after[0]?.seq,
      stateAt: probe.draftState.value.at };
  }, [rec("demo", 1, "v1"), rec("demo", 2, "v2"), rec("demo", 3, "v3")]);
  assert.equal(out.body, "v3"); assert.equal(out.seq, 3);
  assert.equal(out.afterBody, "v3", "旧 seq 不得覆盖新稿"); assert.equal(out.afterSeq, 3);
});

// 正常 IDB 写入：事务 complete 后才确认，确认后清兜底，重开可读
await scenario("R1 normal IDB write confirmed on complete and reopens", async (p) => {
  const out = await p.evaluate(async (record) => {
    localStorage.setItem("huijing-draft111-demo", JSON.stringify({ ...record, seq: 0,
      payload: { ...record.payload, body: "old-fallback" } }));
    const before = Date.now();
    const result = await probe.saveDraft(record);
    return { result, before, at: probe.draftState.value.at,
      fb: localStorage.getItem("huijing-draft111-demo"),
      listed: (await probe.listDrafts("acc1", "ws1")).map((r) => r.payload.body) };
  }, rec("demo", 5, "idb-body"));
  assert.equal(out.result, true);
  assert.ok(out.at >= out.before, "保存时间应为持久化完成时刻");
  assert.equal(out.fb, null, "IDB 确认后才清旧兜底");
  assert.deepEqual(out.listed, ["idb-body"]);
});

await b.close(); server.close();
console.log(results.join("\n"));
console.log(process.exitCode ? "RESULT FAIL" : "RESULT PASS");
