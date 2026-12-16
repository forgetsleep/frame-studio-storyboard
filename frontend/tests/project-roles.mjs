import assert from "node:assert/strict";

export async function checkRoles({ owner, editor, writer, manual, shot }) {
  const openProject = async (p) => {
    await p
      .locator(".folders button")
      .filter({ hasText: "下一站，夏天" })
      .click();
    await p.getByRole("button", { name: "成员与权限" }).waitFor();
  };
  await owner.goto(new URL("/#/0", owner.url()).href);
  await openProject(owner);
  await owner.getByRole("button", { name: "成员与权限" }).click();
  await owner.getByLabel("李然 编辑").check();
  await owner.getByLabel("陈悦 审批").check();
  await shot(owner, "08-成员与权限");
  await owner.getByRole("button", { name: "保存分工" }).click();
  await owner
    .locator("dialog[open]")
    .waitFor({ state: "hidden", timeout: 6000 });
  await editor.bringToFront();
  const refresh = editor.getByRole("button", { name: "刷新查看" });
  await refresh.waitFor({ timeout: 16000 });
  await Promise.all([editor.waitForEvent("load"), refresh.click()]);
  await openProject(editor);
  await editor.getByText("我的权限 · 编辑", { exact: true }).waitFor();
  const status = (p) => p.getByLabel("海边的车站 状态");
  assert(
    await status(editor)
      .locator("option")
      .filter({ hasText: "已完成" })
      .isDisabled(),
  );
  await status(editor).selectOption({ label: "审阅中" });
  await editor.getByText("已保存", { exact: true }).waitFor();
  await writer.reload();
  await openProject(writer);
  await writer.getByText("我的权限 · 审批", { exact: true }).waitFor();
  assert.equal(await status(writer).inputValue(), "审阅中");
  await writer.locator(".docs article").first().click();
  await writer.locator(".review-space").waitFor();
  assert.equal(
    await writer.getByRole("button", { name: "编辑", exact: true }).count(),
    0,
  );
  await shot(writer, "09-审批人审阅");
  await writer.getByRole("link", { name: "返回" }).click();
  await status(writer).waitFor();
  if (!manual) {
    await status(writer).selectOption({ label: "已完成" });
    await writer.getByText("已保存", { exact: true }).waitFor();
  }
  await owner.reload();
  assert.equal(await status(owner).inputValue(), manual ? "审阅中" : "已完成");
  await owner.bringToFront();
  console.log("分工、编辑提交、审批只读视图与跨账号保存通过");
}
