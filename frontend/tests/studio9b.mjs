import { chromium } from "playwright";
import assert from "node:assert/strict";
assert.equal(process.env.FRAME_ISOLATED_TEST, "yes", "仅可在隔离测试实例运行");
const b = await chromium.launch(
  process.env.FRAME_BROWSER_PATH
    ? { executablePath: process.env.FRAME_BROWSER_PATH }
    : { channel: process.env.FRAME_BROWSER_CHANNEL || "chrome" },
);
const url = "http://127.0.0.1:5270";
async function account(n) {
  const p = await b.newPage({
    baseURL: url,
    viewport: { width: 1380, height: 880 },
    deviceScaleFactor: 0.65,
  });
  p.on("pageerror", (e) => console.log(e.message));
  p.setDefaultTimeout(7000);
  let actor = "",
    space = "";
  async function call(
    path,
    data,
    method = data ? "POST" : "GET",
    expect = 200,
  ) {
    const headers = {};
    if (actor) headers["X-Actor"] = actor;
    if (space) headers["X-Workspace"] = space;
    if (method !== "GET")
      headers["X-CSRF-TOKEN"] = (await call("/auth/csrf")).token;
    const r = await p.request.fetch("/api" + path, {
      headers,
      method,
      data,
      timeout: 120000,
    });
    if (!r.ok() && r.status() !== expect)
      throw Error(path + r.status() + (await r.text()).slice(0, 180));
    if (expect !== 200) assert.equal(r.status(), expect);
    return r.json();
  }
  const username = "studio" + n + Date.now(),
    email = username + "@example.org";
  actor = (
    await call("/auth/register", {
      username,
      email,
      displayName: n,
      password: crypto.randomUUID(),
    })
  ).id;
  return {
    p,
    call,
    actor,
    email,
    set: async (id) => {
      space = id;
      await p.addInitScript(
        ([id, actor]) => sessionStorage.setItem("frame-space-" + actor, id),
        [id, actor],
      );
    },
  };
}
import fs from "node:fs";
const out=fs.mkdtempSync('/tmp/production9b-')
console.log(out)
const a=await account('owner'),m=await account('editor'),p=a.p
const button=name=>p.getByRole('button',{name,exact:true}).first()
const snap=async n=>{await p.waitForTimeout(450);await p.screenshot({path:out+'/'+n+'.png'})}
const save=async(name,mode)=>{
 await button("新建项目").click()
 await p.getByPlaceholder('项目名称').fill(name)
 await button(mode).click()
 if(mode==='导入脚本')await p.getByPlaceholder(/粘贴已有脚本/).fill("第一幕 海边迎接日出")
 if (!(await p.locator('details.more9').evaluate(e=>e.open))) await p.getByText(/更多设置/).first().click()
 await p.locator('.covers9 button').nth(2).click()
 await p.locator('.fields9 input[type=date]').fill('2027-01-01')
 await snap('new')
 await button("创建项目").click()
 await p.waitForURL('**/project/**')
 await snap('detail')
 await p.waitForTimeout(1400)
 await p.reload()
 await p.locator('.spot').waitFor()
 assert.match(await p.locator('.spot').innerText(),/2027-01-01/)
}
try {
 await p.goto('/#/0')
 await p.locator('.hero').waitFor()
 await save('旅行短片','导入脚本')
 await p.locator('.docs article').first().click()
 await p.waitForURL('**/script/**')
 await p.goto('/#/0')
 await snap('home')
 await button('全部项目').click()
 await p.locator('.cover9 button').first().click()
 await p.waitForTimeout(1500)
 await p.reload()
 await button('星标项目').click()
 await p.locator('.cards article').waitFor()
 await button('列表').click()
 await snap('list')
 const team=await a.call('/workspaces',{name:'云海工作室',description:'',avatar:''})
 const t=await a.call('/workspaces/'+team.id+'/invitations',{email:m.email,assignment:{role:'MEMBER',job:'剪辑师'}})
 await m.call('/invitations/'+t.id+'/accept',{token:t.token,email:m.email})
 await a.set(team.id);await m.set(team.id)
 await p.goto('/#/0');await p.reload()
 await p.locator('.metrics').waitFor()
 await save('日出计划','空白分镜')
 if (!(await p.locator('.team6 select[aria-label$="负责人"]').first().isVisible())) await p.locator('.hub summary').first().click()
 p.on('dialog',d=>d.accept())
 await p.locator('.team6 select[aria-label$="负责人"]').first().selectOption(m.actor)
 await p.waitForTimeout(1800)
 await m.p.goto('/#/0')
 await m.p.locator('.queue button').waitFor()
 await m.p.screenshot({path:out+'/team.png'})
 await m.p.locator('.queue button').first().click()
 await m.p.waitForURL('**/board/**')
 console.log('PASS 9B')
}catch(e){console.log(e.message,(await p.locator('body').innerText()).slice(-300));await snap('err');process.exitCode=1}finally{await b.close()}
