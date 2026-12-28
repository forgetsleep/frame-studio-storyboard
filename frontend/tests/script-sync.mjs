// ScriptSync 单元测试（2026-12-28）：保守对齐 / 变更分析 / pull-push-keep /
// AI 建议解析 / 版本恢复清字段。用 esbuild 打包生产实现，不用模拟逻辑。
import { build } from "esbuild";
import assert from "node:assert/strict";

const out = await build({
  stdin: {
    contents:
      "export * from './src/service';export * from './src/services/scriptSync'",
    resolveDir: process.cwd(),
  },
  platform: "node",
  write: false,
  bundle: true,
  format: "cjs",
});
const m = {};
const { createRequire } = await import("node:module");
new Function("module", "require", out.outputFiles[0].text)(
  m,
  createRequire(import.meta.url),
);
const {
  documentOf,
  blank,
  syncLines,
  baseline,
  attachScriptBaseline,
  guessLinks,
  establish,
  align,
  analyse,
  prepare,
  parseImpact,
  assignRestoredDoc,
} = m.exports;

let passed = 0;
const ok = (name) => {
  passed++;
  console.log("PASS", name);
};
function scriptDoc(body, visual = "", dual = false) {
  const s = documentOf("脚本", "p1", "脚本");
  s.body = body;
  s.visual = visual;
  s.dual = dual;
  return s;
}
function boardDoc(rows) {
  return documentOf(
    "分镜",
    "p1",
    "分镜",
    rows.map(([voice, desc = "", extra = {}]) => ({
      ...blank(),
      voice,
      desc,
      ...extra,
    })),
  );
}

// 1. 基线：逐行拆镜写 sourceScriptId + links，settings 留空（Directions 未吸收）
{
  const s = scriptDoc("甲\n\n乙", "画面甲\n\n画面乙", true);
  const b = boardDoc([
    ["甲", "画面甲"],
    ["乙", "画面乙"],
  ]);
  attachScriptBaseline(s, b);
  assert.equal(b.sourceScriptId, s.id);
  assert.equal(b.syncState.links.length, 2);
  assert.deepEqual(b.syncState.settings, []);
  assert.equal(b.syncState.dual, true);
  assert.equal(b.syncState.links[1].shotId, b.shots[1].id);
  assert.equal(analyse(s, b).count, 0);
  ok("baseline attach + settings empty + no false impact");
}

// 2. 唯一文本先匹配：中间插入新段，已有段落仍按原文锚定，不错位
{
  const s0 = scriptDoc("甲\n乙\n丙");
  const b = boardDoc([["甲"], ["乙"], ["丙"]]);
  attachScriptBaseline(s0, b);
  const s1 = scriptDoc("甲\n新段\n乙\n丙改");
  const r = analyse(s1, b);
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0].voice, "新段");
  const rowC = r.rows[2];
  assert.equal(rowC.line.voice, "丙改");
  assert.deepEqual(rowC.scriptChanges, ["voice"]);
  assert.equal(r.rows[1].line.voice, "乙");
  assert.deepEqual(r.rows[1].scriptChanges, []);
  ok("unique-text anchor before gap resolution");
}

// 3. 不等长间隙不按下标硬对齐：删一段+改一段，改动段不得配到被删镜头
{
  const s0 = scriptDoc("甲\n乙\n丙\n丁");
  const b = boardDoc([["甲"], ["乙"], ["丙"], ["丁"]]);
  attachScriptBaseline(s0, b);
  // 乙删除、丙改写：锚点甲/丁之间旧 2 段新 1 段，不等长 -> 不配对
  const s1 = scriptDoc("甲\n丙改\n丁");
  const r = analyse(s1, b);
  assert.equal(r.rows[1].line, undefined, "乙镜头不应被硬对齐");
  assert.equal(r.rows[2].line, undefined, "丙镜头不应被硬对齐到丙改");
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0].voice, "丙改");
  ok("unequal gap never aligned by index");
}

// 4. 等长间隙多段改写标 uncertain；单段改写不标
{
  const s0 = scriptDoc("甲\n乙\n丙\n丁\n戊");
  const b = boardDoc([["甲"], ["乙"], ["丙"], ["丁"], ["戊"]]);
  attachScriptBaseline(s0, b);
  const r = analyse(scriptDoc("甲\n乙改\n丙改\n丁改\n戊"), b);
  assert.ok(r.rows[1].uncertain && r.rows[2].uncertain && r.rows[3].uncertain);
  const r2 = analyse(scriptDoc("甲\n乙\n丙改\n丁\n戊"), b);
  assert.equal(r2.rows[2].uncertain, false);
  assert.deepEqual(r2.rows[2].scriptChanges, ["voice"]);
  ok("uncertain flag on multi-line rewrite run");
}

// 5. 重复文本不唯一匹配：两段同文，改其中一段不自动配对
{
  const s0 = scriptDoc("重复\n重复\n尾");
  const b = boardDoc([["重复"], ["重复"], ["尾"]]);
  attachScriptBaseline(s0, b);
  const { matched } = align(b.syncState.links, syncLines(scriptDoc("重复\n改了\n尾")));
  // 尾唯一锚定；重复/改了间隙等长(2=2)按顺序对位但属改写运行
  assert.equal(matched.get(2), 2);
  const r = analyse(scriptDoc("重复\n重复\n尾改"), b);
  assert.equal(r.rows[2].line.voice, "尾改");
  ok("duplicate text not uniquely matched, tail still anchored");
}

// 6. pull：脚本 -> 镜头，只改所选通道，基线同步推进，原文档不被改
{
  const s0 = scriptDoc("甲\n乙", "画甲\n画乙", true);
  const b = boardDoc([
    ["甲", "画甲"],
    ["乙", "画乙"],
  ]);
  attachScriptBaseline(s0, b);
  const s1 = scriptDoc("甲改\n乙", "画甲改\n画乙", true);
  const next = prepare(s1, b, [{ id: b.shots[0].id, key: "voice", choice: "pull" }], [], false, false, []);
  assert.equal(next.board.shots[0].voice, "甲改");
  assert.equal(next.board.shots[0].desc, "画甲", "未选通道不动");
  assert.equal(next.board.syncState.links[0].voice, "甲改");
  assert.equal(b.shots[0].voice, "甲", "原 board 不被 prepare 修改");
  const r = analyse(s1, next.board);
  assert.deepEqual(r.rows[0].scriptChanges, ["desc"], "只剩 desc 待处理");
  ok("pull applies selected channel only");
}

// 7. push：镜头 -> 脚本回写原始行（含空行定位），双栏关闭时 desc 开启双栏
{
  const s0 = scriptDoc("甲\n\n乙");
  const b = boardDoc([["甲"], ["乙"]]);
  attachScriptBaseline(s0, b);
  b.shots[1].voice = "乙镜头版";
  b.shots[1].desc = "乙画面";
  const r = analyse(s0, b);
  assert.deepEqual(r.rows[1].manual, ["voice", "desc"]);
  const next = prepare(s0, b, [
    { id: b.shots[1].id, key: "voice", choice: "push" },
    { id: b.shots[1].id, key: "desc", choice: "push" },
  ], [], false, false, []);
  assert.equal(next.script.body, "甲\n\n乙镜头版");
  assert.equal(next.script.dual, true);
  assert.equal(next.script.visual.split("\n")[2], "乙画面");
  assert.equal(analyse(next.script, next.board).count, 0);
  ok("push writes back to original script line, opens dual for desc");
}

// 8. keep：保留镜头修改并标 protected，之后脚本再改仍提示冲突而非默认覆盖
{
  const s0 = scriptDoc("甲\n乙");
  const b = boardDoc([["甲"], ["乙"]]);
  attachScriptBaseline(s0, b);
  b.shots[0].voice = "甲镜头版";
  const s1 = scriptDoc("甲脚本改\n乙");
  const r = analyse(s1, b);
  assert.deepEqual(r.rows[0].scriptChanges, ["voice"]);
  assert.deepEqual(r.rows[0].manual, ["voice"], "双方冲突");
  const next = prepare(s1, b, [{ id: b.shots[0].id, key: "voice", choice: "keep" }], [], false, false, []);
  assert.equal(next.board.shots[0].voice, "甲镜头版");
  assert.deepEqual(next.board.syncState.links[0].protected, ["voice"]);
  assert.equal(analyse(s1, next.board).count, 0, "keep 后已核对");
  const s2 = scriptDoc("甲脚本再改\n乙");
  const r2 = analyse(s2, next.board);
  assert.deepEqual(r2.rows[0].manual, ["voice"], "protected 通道脚本再改仍报冲突");
  ok("keep protects manual edit");
}

// 9. establish 人工配对：不同文字标 protected，重复绑定拒绝
{
  const s = scriptDoc("甲\n乙");
  const b = boardDoc([["甲镜头版"], ["乙"]]);
  assert.deepEqual(guessLinks(s, b), [b.shots[0].id, b.shots[1].id]);
  establish(s, b, [b.shots[0].id, b.shots[1].id]);
  assert.deepEqual(b.syncState.links[0].protected, ["voice"]);
  assert.equal(analyse(s, b).count, 0);
  assert.throws(
    () => establish(s, b, [b.shots[0].id, b.shots[0].id]),
    /同一镜头只能绑定一个段落/,
  );
  ok("establish pairing + protected + duplicate rejected");
}

// 10. 新增段落 append 建镜插入正确位置；未绑定镜头 newLines 追加脚本
{
  const s0 = scriptDoc("甲\n丙");
  const b = boardDoc([["甲"], ["丙"]]);
  attachScriptBaseline(s0, b);
  const s1 = scriptDoc("甲\n乙\n丙");
  const r = analyse(s1, b);
  assert.equal(r.added[0].index, 1);
  const next = prepare(s1, b, [], [1], false, false, []);
  assert.deepEqual(next.board.shots.map((t) => t.voice), ["甲", "乙", "丙"]);
  assert.equal(analyse(s1, next.board).count, 0);

  const b2 = boardDoc([["甲"], ["丙"], ["丁镜头"]]);
  attachScriptBaseline(s0, b2);
  const next2 = prepare(s0, b2, [], [], false, false, [], [b2.shots[2].id]);
  assert.equal(next2.script.body, "甲\n丙\n丁镜头");
  assert.equal(analyse(next2.script, next2.board).count, 0);
  ok("append new line / push unbound shot as new script line");
}

// 11. reorder：脚本调序后可按脚本重排镜头与 links
{
  const s0 = scriptDoc("甲\n乙\n丙");
  const b = boardDoc([["甲"], ["乙"], ["丙"]]);
  attachScriptBaseline(s0, b);
  const s1 = scriptDoc("丙\n甲\n乙");
  const r = analyse(s1, b);
  assert.ok(r.rows.some((x) => x.moved));
  const next = prepare(s1, b, [], [], true, false, []);
  assert.deepEqual(next.board.shots.map((t) => t.voice), ["丙", "甲", "乙"]);
  assert.equal(analyse(s1, next.board).count, 0);
  ok("reorder shots to script order");
}

// 12. 锁定镜头拒绝 pull/push/keep 与 AI patch
{
  const s0 = scriptDoc("甲");
  const b = boardDoc([["甲", "", { locked: true }]]);
  attachScriptBaseline(s0, b);
  const s1 = scriptDoc("甲改");
  assert.throws(
    () => prepare(s1, b, [{ id: b.shots[0].id, key: "voice", choice: "pull" }], [], false, false, []),
    /锁定/,
  );
  assert.throws(
    () => prepare(s1, b, [], [], false, false, [
      { id: b.shots[0].id, reason: "x", roles: "", scene: "", changes: { desc: "新" } },
    ]),
    /锁定/,
  );
  ok("locked shot rejects sync and AI patch");
}

// 13. AI 影响建议解析：数量/依据校验、plan 丢弃、超长字段丢弃
{
  const ids = ["a", "b"];
  const parsed = parseImpact(
    {
      rows: [
        { id: "b", reason: "依据", roles: "小满", scene: "海边", changes: { desc: "新动作", plan: "拍摄方案" } },
        { id: "a", reason: "无影响", changes: { prompt: "x".repeat(2000) } },
      ],
    },
    ids,
  );
  assert.equal(parsed[0].id, "a");
  assert.deepEqual(parsed[0].changes, {}, "超长 prompt 丢弃");
  assert.equal(parsed[1].changes.desc, "新动作");
  assert.equal("plan" in parsed[1].changes, false, "plan 未吸收必须丢弃");
  assert.throws(() => parseImpact({ rows: [{ id: "a", reason: "x" }] }, ids), /数量不符/);
  assert.throws(
    () => parseImpact({ rows: [{ id: "a", reason: "" }, { id: "b", reason: "y" }] }, ids),
    /缺少镜头或依据/,
  );
  ok("parseImpact validation + plan dropped");
}

// 14. 关联复核：与受影响镜头共用角色的未变镜头只提示不计入 impacted
{
  const s0 = scriptDoc("甲\n乙\n丙");
  const b = boardDoc([
    ["甲", "", { cast: "小满" }],
    ["乙", "", { cast: "小满" }],
    ["丙", "", { cast: "阿海" }],
  ]);
  attachScriptBaseline(s0, b);
  const r = analyse(scriptDoc("甲改\n乙\n丙"), b);
  assert.deepEqual(r.impacted.map((x) => x.no), [1]);
  assert.deepEqual(r.related.map((x) => x.no), [2]);
  assert.match(r.related[0].related[0], /与镜 1 共用角色 · 小满/);
  ok("related review hint by shared cast");
}

// 15. 版本恢复清字段：旧快照无 syncState/sourceScript* 时不残留；有则以快照为准
{
  const s = scriptDoc("甲");
  const b = boardDoc([["甲"]]);
  attachScriptBaseline(s, b);
  b.sourceScriptHash = "hash1";
  b.sourceShotHash = "hash2";
  const oldSnapshot = JSON.parse(JSON.stringify(b));
  delete oldSnapshot.syncState;
  delete oldSnapshot.sourceScriptId;
  delete oldSnapshot.sourceScriptHash;
  delete oldSnapshot.sourceShotHash;
  oldSnapshot.version = 9;
  assignRestoredDoc(b, oldSnapshot);
  assert.equal(b.syncState, undefined);
  assert.equal(b.sourceScriptId, "");
  assert.equal(b.sourceScriptHash, "");
  assert.equal(b.sourceShotHash, "");
  assert.equal(b.version, 9);

  const withSync = boardDoc([["甲"]]);
  attachScriptBaseline(s, withSync);
  const snapshot2 = JSON.parse(JSON.stringify(withSync));
  assignRestoredDoc(b, snapshot2);
  assert.equal(b.sourceScriptId, s.id);
  assert.equal(b.syncState.links.length, 1);
  ok("restore clears sync fields, snapshot wins when present");
}

// 16. 旧数据兼容：无 syncState 的分镜 analyse 不崩、count 计未绑定镜头
{
  const s = scriptDoc("甲\n乙");
  const b = boardDoc([["甲"], ["乙"]]);
  delete b.syncState;
  const r = analyse(s, b);
  assert.equal(r.impacted.length, 2);
  assert.throws(() => prepare(s, b, [], [], false, false, []), /请先建立段落关联/);
  ok("legacy board without syncState");
}

console.log(`script-sync unit: ${passed} groups PASS`);
