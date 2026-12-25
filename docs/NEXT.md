
## 2026-12-24 Mac 复核 · 9C + M1 已合入，以下为最新状态

前端补丁与交付源码一致。进度文档基线有差异，仅追加新增段落。Codex 修复按序覆盖风险，只有同项目、单行变化、镜头数不变、未锁定且文本、时长及顺序与基线一致时可更新，更新时重新分配时长。其他情况生成独立新版。修复快速撤销和账号草稿隔离，强化隔离测试地址限制。
Mac npm run build、test:unit 通过。mvn -o test 91 项，87 通过、4 跳过。临时 H2 18959 + 5270，Chrome 实测 muse-9b、muse-9c、studio9b 均通过，包含删行保护、立即撤销、镜头 ID 及版本记录。证据在 Mac Code-Studio/review9c/screens 和 browser.log、mvn.log。未验证真实模型生成、MySQL、跨设备恢复或完整离线场景。未改后端和正式库。
下一步按 docs/9D-START.md 执行，Muse 主开发，Codex 审查合并。旧 M1 任务和仅 VM 状态已过期。

## Mac 9D 最终复核 · 2026-12-24
两包按序合入。Chrome 隔离 9D-1 14/14、9D-2 8/8、muse-9b、muse-9c、studio9b 通过。前端构建与 unit 通过，Maven 87 通过 4 跳过。测试音轨改用项目相对路径。证据 Code-Studio/review9d。下一步执行 docs/9E-START.md，优先处理权限、冲突保稿和画布失败重试。音轨精调、窄屏时间轴、视频导出未验。

## 2026-12-24 9E-1 已交付（仅 VM），下一步 9E-2

基于 9E-1 交付后状态（MUSE-9E-1-RETURN.zip）继续，不用等回复。
9E-2：版本管理与团队审片闭环——负责人建项目→邀请成员与分配任务→编辑制作分镜→提交 v1→
审阅定位镜头提意见→退回修改→编辑提交 v2→处理意见→审核通过→查看历史版本及恢复。
重点：评论与镜头/版本正确关联（评论需补版本戳，见 BUG_LIST 第 3 项）、时间点评论准确定位、
排序后评论不错位、新旧版本意见不混淆、恢复前自动保存当前内容、已批准版本受保护、
个人创作不强制走团队审批、界面简洁无重复入口。至少三个独立账号真实浏览器验收，
交付 MUSE-9E-2-RETURN.zip，并注明与 9E-1 包的基线依赖。

## 2026-12-24 9E-2 已交付（仅 VM），下一步 10.0

9E-1（MUSE-9E-1-RETURN.zip）与 9E-2（MUSE-9E-2-RETURN.zip）按序合入后，Codex 在 Mac 复核：
后端 `mvn test` 全量、Chrome 隔离 muse-9e1/muse-9e2/muse-9b/muse-9c/muse-9d/muse-9d2/studio9b。
注意 MySQL 部署前执行 database/migrations/mysql/V12__review_comment_version.sql。
10.0 重点：测试修复、遗留裁决项（职责分离、@PreAuthorize、评论戳语义、纯审批人直接转回制作中）。

## Mac 复核 9E · 2026-12-24
按 9E-1 再 9E-2 合入。隔离 Chrome 两组各 6 项通过，9D 14+8、9C、9B 回归通过，构建及单测通过，Maven 93 通过 4 跳过。证据 Code-Studio/review9e。下一步 docs/10-START.md。注意无版本戳的历史评论目前显示 v1，需改为未知。MySQL V12 未验。

## 2026-12-25 11.1-R 已交付（仅 VM），下一步 Codex 检查
R1→R2→R3→R4 增量包（基线 11.1-A）或 FINAL 全量包（基线 11.1-START）
二选一应用，勿重复。Mac 复核：Chrome 探针 muse-111r-abort.mjs
（FRAME_BROWSER_CHANNEL=chrome）、隔离 muse-111r/muse-111、mvn 全量、
MySQL V12 隔离演练。C 视觉仍独立预览，待 Julian 选方向。
