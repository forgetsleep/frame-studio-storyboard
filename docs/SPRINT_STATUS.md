> 历史记录。任务路径和执行顺序对应原交付版本（Git 208a74a）。

# SPRINT_STATUS（2026-12-24，Muse VM 独立副本）

状态口径：已编写 / 已构建 / 自动化通过 / 浏览器通过 / 仅 VM / 已同步 Mac / Mac 实机验收。本轮全部为**仅 VM，未同步 Mac**。

## 检查点
- [x] 基线：Codex 工作包 SHA256SUMS 388 文件在独立副本全部 OK（改动前）。
- [x] M1：frontend/tests/muse-9b.mjs 双上下文实跑 PASS（星标隔离、子项目统计、旧项目、三种创建、390/1366 无横向溢出）。
- [x] 9C：脚本拆镜预览确认、时长分配、来源关联、改脚本受影响提示、更新分镜保留画面+历史版本、撤销/重做、本地草稿恢复、空状态、AI 降级提示、生成结果可编辑。
- [x] 9C 三类项目浏览器实跑 PASS：旅行记录、产品宣传、知识科普（frontend/tests/muse-9c.mjs）。
- [x] 前端 build + unit 通过；后端 mvn test 91 项：85 通过、4 跳过、1 失败、1 错误（见 TEST_REPORT）。
- [ ] Mac 同步与实机验收（Codex 合并后）。
- [ ] 9D 分镜编辑器与动态分镜（下一阶段）。

## 2026-12-24 Mac 复核 · 9C + M1 已合入，以下为最新状态

前端补丁与交付源码一致。进度文档基线有差异，仅追加新增段落。Codex 修复按序覆盖风险，只有同项目、单行变化、镜头数不变、未锁定且文本、时长及顺序与基线一致时可更新，更新时重新分配时长。其他情况生成独立新版。修复快速撤销和账号草稿隔离，强化隔离测试地址限制。
Mac npm run build、test:unit 通过。mvn -o test 91 项，87 通过、4 跳过。临时 H2 18959 + 5270，Chrome 实测 muse-9b、muse-9c、studio9b 均通过，包含删行保护、立即撤销、镜头 ID 及版本记录。证据在 Mac Code-Studio/review9c/screens 和 browser.log、mvn.log。未验证真实模型生成、MySQL、跨设备恢复或完整离线场景。未改后端和正式库。
下一步按 docs/9D-START.md 执行，Muse 主开发，Codex 审查合并。旧 M1 任务和仅 VM 状态已过期。

## 2026-12-24 Muse D2 · 9D-1 + 9D-2（仅 VM，未同步 Mac）

- 9D-1：muse-9d.mjs 14/14 通过；交付 MUSE-9D-1-RETURN.zip（SHA256 02a8992b55a555e70b12513f25d3ea9cf6b920c263f996980b166070ef9f2685）。
- 9D-2：muse-9d2.mjs 8/8 通过（30 镜）；无源码改动；交付 MUSE-9D-2-RETURN.zip。
- 回归：muse-9b/muse-9c PASS；build/unit 通过；后端 mvn -o test 91 项 85 通过 4 跳过 1 失败 1 错误（与 D1 一致）。

## Mac 9D 最终复核 · 2026-12-24
两包按序合入。Chrome 隔离 9D-1 14/14、9D-2 8/8、muse-9b、muse-9c、studio9b 通过。前端构建与 unit 通过，Maven 87 通过 4 跳过。测试音轨改用项目相对路径。证据 Code-Studio/review9d。下一步执行 docs/9E-START.md，优先处理权限、冲突保稿和画布失败重试。音轨精调、窄屏时间轴、视频导出未验。

## 2026-12-24 Muse D3 · 9E-1（仅 VM，未同步 Mac）

- 9E-1：权限矩阵（docs/9E-PERMISSIONS.md）、归档只读、已完成文档保护、0 镜不写入、
  双上下文 409 保稿、画布保存失败回滚、撤销重做含状态；后端新增 TeamPermissions9ETest 5/5，
  浏览器 muse-9e1.mjs 6/6；交付 MUSE-9E-1-RETURN.zip。
- 回归：前端 build/unit 通过；后端 mvn -o test 96 项 90 通过 4 跳过 1 失败 1 错误（两处为 9D 已知 VM/外网问题）；
  浏览器 muse-9b/muse-9c/muse-9d 14/14/muse-9d2 8/8 通过；studio9b 因 VM 无 Chrome 未跑，待 Mac 复跑。
- 下一步：9E-2 版本管理与团队审片（见 docs/9E-START.md），基于 9E-1 交付后状态。

## 2026-12-24 Muse D3 · 9E-2（仅 VM，未同步 Mac）

- 9E-2 基于 9E-1 交付后状态（MUSE-9E-1-RETURN.zip，SHA256 8d4ac41e…11a86）继续。
- 评论版本戳（ReviewComment.version + V12 迁移）、当前版在前旧版分隔、审阅页状态控件、
  版本提交后抑制冗余整空间 PUT；后端 ReviewVersion9ETest 1/1、浏览器 muse-9e2.mjs 6/6；
  交付 MUSE-9E-2-RETURN.zip。技能落点见 docs/9E-SKILLS.md。
- 回归：前端 build/unit 通过；后端 mvn -o test 97 项 91 通过 4 跳过 1 失败 1 错误（两处 9D 已知问题）；
  浏览器 muse-9e1/muse-9b/muse-9c/muse-9d 14/14/muse-9d2 8/8 通过；studio9b 待 Mac 复跑。
- 下一步：10.0 测试修复交付（Mac 复核两包后定）。

## Mac 复核 9E · 2026-12-24
按 9E-1 再 9E-2 合入。隔离 Chrome 两组各 6 项通过，9D 14+8、9C、9B 回归通过，构建及单测通过，Maven 93 通过 4 跳过。证据 Code-Studio/review9e。下一步 docs/10-START.md。注意无版本戳的历史评论目前显示 v1，需改为未知。MySQL V12 未验。
