import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const read = file => readFileSync(file,"utf8");
const tracked = existsSync(".git") ? execFileSync("git", ["ls-files","-z"], {encoding:"utf8"}).split("\0").filter(Boolean) : null;
function privateFile(file) {
  return /(^|\/)(\.env(?:\.(?!example$).*)?|[^/]+\.(?:mv\.db|trace\.db|key|pem))$|^(?:backups|storage|backend\/(?:data|uploads))\//i.test(file)
    && file !== "storage/.gitkeep";
}
if (!tracked) console.warn("SKIP Git index (source archive)");
else assert.deepEqual(tracked.filter(privateFile), [], "private paths in Git index");
for (const file of [".env","backend/.env.local","storage/uploads/x","backend/data/test.mv.db","sign.key"])
  assert.ok(privateFile(file));
assert.ok(!privateFile(".env.example"));

const root = "database/migrations/";
function chain(dialect) {
  const files = readdirSync(root+dialect).filter(f=>f.endsWith(".sql"))
    .sort((a,b)=>a.localeCompare(b,"en",{numeric:true}));
  assert.ok(files.length >= 11);
  files.forEach((file,i)=>{
    assert.ok(file.startsWith("V"+(i+2)+"__"), "gap or duplicate: "+file);
    const sql = read(root+dialect+"/"+file).replace(/--.*/g,"").trim();
    assert.ok(sql.length, file);
    if (i===10) assert.match(sql,/^alter\s+table\s+frame_review_comments\s+add\s+column\s+(?:if\s+not\s+exists\s+)?version\s+int(?:\s+null)?\s*;$/i);
  });
  return files;
}
const h2 = chain("h2");
assert.deepEqual(chain("mysql"), h2);
const integration = read("backend/src/test/java/com/videoworkflow/FrameIntegrationTest.java");
assert.deepEqual([...integration.matchAll(/database\/migrations\/(.*?)\.sql"/g)].map(m=>m[1]+".sql"),
  ["V1__H2.sql",...h2.map(f=>"h2/"+f)], "H2 integration fixture must cover the migration chain");
console.log("migration checks PASS");
execFileSync(process.execPath,["frontend/tests/contracts.mjs",...process.argv.slice(2)],{stdio:"inherit"});

function isolated(script) {
  const source = script.split("\n").filter(line=>!line.trimStart().startsWith("#")).join("\n");
  assert.match(source,/! -e \.env && ! -e storage\/frame\.mv\.db/);
  assert.deepEqual(source.match(/--server\.port=\S+/g), ["--server.port=18959"]);
  assert.deepEqual(source.match(/--spring\.datasource\.url=\S+/g)?.map(url =>
    /^--spring\.datasource\.url=jdbc:h2:mem:\w+;MODE=MySQL'$/.test(url)), [true]);
  assert.match(source,/--app\.upload-dir="\$out\/uploads"/);
  assert.doesNotMatch(source,/\b(?:5200|18950)\b/);
}
for (const path of readdirSync("scripts").filter(f=>/^verify-.*\.sh$/.test(f))) {
  const source = read("scripts/"+path);
  isolated(source);
  for (const [a,b] of [["jdbc:h2:mem:", "jdbc:h2:file:"], ["18959","18950"], ["5270","5200"]])
    assert.throws(()=>isolated(source.replaceAll(a,b)), {name:"AssertionError"}, path+" "+a);
}
console.log("verification launcher checks PASS");

for (const path of readdirSync("frontend/tests").filter(f=>/^(muse-.*|studio9b)\.mjs$/.test(f))) {
  const source = read("frontend/tests/"+path);
  if (path==="muse-111r-abort.mjs") {
    assert.match(source,/server\.listen\(5287, "127\.0\.0\.1"/);
    continue;
  }
  assert.match(source,/assert\.equal\(process\.env\.FRAME_ISOLATED_TEST, "yes"/,path);
  if (path==="muse-106.mjs") {
    assert.ok(source.includes('baseURL: "http://127.0.0.1:5270"'));
    continue;
  }
  assert.match(source,/const url = (?:process\.env\.FRAME_TEST_URL \|\| )?"http:\/\/127\.0\.0\.1:5270";/,path);
  if (source.includes("process.env.FRAME_TEST_URL"))
    assert.match(source,/assert\.ok\(url === "http:\/\/127\.0\.0\.1:5270"/,path);
}
console.log("browser target checks PASS");

// Archived projects must stay viewable (read-only); restore/delete are explicit actions.
const appVue = read("frontend/src/App.vue");
assert.ok(appVue.includes("已归档 · 点击查看（只读）"));
assert.ok(appVue.includes("removeProjectById(p.id)"));
assert.ok(!appVue.includes('@click="page ? archive(p.id)'));
console.log("archived project checks PASS");
