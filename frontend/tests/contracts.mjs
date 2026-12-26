import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../src/api/", import.meta.url));
async function load(name, change) {
  let contents = readFileSync(resolve(dir, name + ".ts"), "utf8");
  if (change) {
    assert.ok(contents.includes(change[0]), "update mutation site: " + change[0]);
    contents = contents.replace(...change);
  }
  const result = await build({
    stdin: { contents, loader: "ts", resolveDir: dir },
    write: false, bundle: true, format: "esm", platform: "browser",
  });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64"));
}

async function client({ api, selectSpace, ApiError }) {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push([url, opts]);
    return url === "/api/auth/csrf" ? Response.json({token:"nonce"})
      : Response.json({message:"stale"}, {status:409});
  };
  selectSpace("team", "user");
  for (const verb of ["POST","PUT","PATCH","DELETE"]) {
    calls.length = 0;
    await assert.rejects(api("/frame/workspace", verb, { revision: 7 }),
      e => e instanceof ApiError && e.status === 409 && e.message === "stale");
    assert.deepEqual(calls.map(([url]) => url), ["/api/auth/csrf","/api/frame/workspace"]);
    const [[,csrf],[,write]] = calls;
    assert.equal(csrf.method, "GET");
    assert.deepEqual(csrf.headers, {});
    assert.equal(write.method, verb);
    assert.equal(write.headers["X-CSRF-TOKEN"], "nonce");
    assert.equal(write.headers["X-Workspace"], "team");
    assert.equal(write.headers["X-Actor"], "user");
    assert.equal(JSON.parse(write.body).revision, 7);
    for (const [,o] of calls) {
      assert.equal(o.credentials, "same-origin");
      assert.equal(o.cache, "no-store");
    }
  }
  selectSpace("", "");
  calls.length = 0;
  await assert.rejects(api("/frame/workspace"), ApiError);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].headers, {});
}

async function drafts({ saveDraft, draftState, listDrafts, payloadOf }) {
  const payload = payloadOf({id:"d",password:"private",shots:[{id:"s",token:"private"}]});
  assert.ok(!JSON.stringify(payload).includes("private"));
  const r = {key:"k",accountId:"a",workspaceId:"w",docId:"d",tabId:"t",
    baseRevision:1,format:1,seq:2,editedAt:1,payload};
  const db = new Map();
  globalThis.localStorage = {
    get length(){return db.size}, key:i=>[...db.keys()][i],
    getItem:k=>db.get(k), setItem:(k,v)=>db.set(k,v), removeItem:k=>db.delete(k),
  };
  globalThis.window = {indexedDB:{open(){
    const req = {result:{close(){},transaction(){
      const tx = {objectStore:()=>({put(){
        const put = {};
        queueMicrotask(()=>{ put.onsuccess(); tx.onabort(); });
        return put;
      }})};
      return tx;
    }}};
    queueMicrotask(()=>req.onsuccess());
    return req;
  }}};
  assert.equal(await saveDraft(r), true);
  assert.equal(draftState.value.via,"localstorage");
  window.indexedDB = null;
  assert.equal(await saveDraft({...r,seq:1}), false);
  assert.deepEqual(await listDrafts("a","other"), []);
  assert.deepEqual(await listDrafts("other","w"), []);
  localStorage.setItem = ()=>{};
  assert.equal(await saveDraft({...r,seq:3}), false);
  assert.equal(draftState.value.state,"failed");
  assert.deepEqual((await listDrafts("a","w")).map(x=>x.seq), [2]);
}

for (const [test, mutations] of [
  [client, [
    ['"X-Workspace"', '"X-Wrong"'], ['"X-Actor"', '"Ignored"'],
    ['"X-CSRF-TOKEN"', '"X-Fake"'], ['"no-store"', '"default"'],
    ['response.status,', '500,'], ['!path.startsWith("/auth/")','true'],
  ]],
  [drafts, [
    ['result = req.result;', 'result = req.result; resolve(result);'],
    ['r.accountId !== accountId ||', ''], ['r.workspaceId !== workspaceId', 'false'],
    ['back.seq !== record.seq', 'false'], ['id: doc.id,', '...doc, id: doc.id,'],
  ]],
]) {
  await test(await load(test.name));
  console.log(test.name, "PASS");
  if (process.argv.includes("--mutate")) {
    for (const change of mutations) {
      const mutant = await load(test.name, change);
      await assert.rejects(test(mutant), {name:"AssertionError"}, "survived: "+change[0]);
      console.log("caught", change[0]);
    }
  }
}

delete globalThis.window;
const roles = await build({
  stdin: {resolveDir:dir,contents:`
    export { loadWorkspace, workspace, schedule, flush, conflictInfo } from "./workspace";
    export { selectSpace } from "./client";
    export { user } from "./auth";
    export { active } from "./spaces";
    export { rights, maySetStatus } from "./projectRoles";
  `}, bundle:true, write:false, platform:"browser", format:"esm",
});
const app = await import(
  "data:text/javascript;base64," + Buffer.from(roles.outputFiles[0].contents).toString("base64"));
const { user, active, rights, maySetStatus } = app;
user.value = {id:"me"};
for (const [role,leader,edit,approve,expected] of [
  ["PERSONAL",false,false,false,"11111"],
  ["OWNER",false,false,false,"11111"],
  ["ADMIN",false,false,false,"11111"],
  ["MEMBER",true,false,false,"11111"],
  ["MEMBER",false,true,false,"01010"],
  ["MEMBER",false,false,true,"00101"],
  ["MEMBER",false,true,true,"01111"],
  ["MEMBER",false,false,false,"00000"],
  ["MEMBER",false,"other",false,"00000"],
  ["MEMBER",true,false,true,"11111"],
]) {
  active.value = {role,type:role==="PERSONAL"?"PERSONAL":"TEAM"};
  const p = {leaderId:leader?"me":"other",participantIds:edit===true?["me"]:edit?["other"]:[],
    approverIds:approve?["me"]:[]};
  const r = rights(p);
  assert.equal([r.manage,r.edit,r.approve,maySetStatus(p,"制作中"),maySetStatus(p,"要求修改")]
    .map(Number).join(""),expected);
  assert.equal(maySetStatus(p,"已完成"),r.approve);
  assert.equal(maySetStatus(p,"审阅中"),r.edit);
}
console.log("project roles PASS");

const timers = [];
globalThis.window = {setTimeout(fn, delay) {
  timers.push(delay);
  return setTimeout(fn, delay);
}};
globalThis.localStorage = {
  setItem(k,v){this[k]=v}, getItem(k){return this[k]??null},
};
app.selectSpace("w","a");
let writes = 0, request;
globalThis.fetch = async (url, opts) => {
  if (url === "/api/auth/csrf") return Response.json({ token: "nonce" });
  if (opts.method === "PUT") {
    writes++;
    request = JSON.parse(opts.body);
    data.docs[0].body = "later";
    return Response.json({message:"stale"},{status:409});
  }
  return Response.json({revision:1+writes,workspaceId:"w",preferences:{},
    projects:[{id:"p",favorite:true}], docs:[{id:"d",parent:"p",body:writes?"remote":"original",shots:[]}]});
};
await app.loadWorkspace();
const data = app.workspace();
data.docs[0].body = "sent";
app.schedule(data);
await assert.rejects(app.flush(data),/冲突/);
await assert.rejects(app.flush(data),/冲突/);
assert.equal(writes,1);
assert.equal(request.revision,1);
assert.ok(!("favorite" in request.projects[0]));
assert.equal(app.conflictInfo.value.localDocs[0].body,"sent");
assert.equal(app.conflictInfo.value.serverDocs[0].body,"remote");
assert.equal(data.docs[0].body,"later");
assert.deepEqual(timers,[450,0]);
console.log("409 snapshot and retry checks PASS");
