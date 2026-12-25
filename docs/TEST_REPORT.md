# TEST_REPORT（2026-12-24，Muse VM 隔离环境）

环境：Temurin JDK 21、Maven 3.9.9（离线 ~/.m2，需 -Dmaven.repo.local=/home/hatch/.m2/repository）、Node 24、Playwright Chromium（FRAME_BROWSER_PATH 指向 chromium-1208）。后端隔离 18959（内存 H2、临时上传目录、CORS 含 5270，classpath 启动主类，因离线缺 spring-boot repackage 插件依赖），前端生产构建 vite preview 5270。未连接 5200/18950，未写正式库。

## 结果
- 基线 SHA256SUMS：388/388 OK（改动前）。
- frontend npm run build：通过（vue-tsc + vite）。
- frontend npm run test:unit：通过（4 组，含新增 script split）。
- backend mvn -o test：91 项，85 通过、4 跳过、1 失败（FrameClientTest，VM 环境）、1 错误（StoryboardImagesTest 外网 Google 502）。
- frontend/tests/muse-9b.mjs（M1）：PASS。双账号星标隔离、revision 不变、连点最终状态、子项目统计与归档回落、任务队列不重复、旧项目仅改名不出现 platform/seconds、三种创建入口、390/1366 无横向溢出。
- frontend/tests/muse-9c.mjs（9C）：PASS，三类项目完整过程如下。
- studio9b.mjs：本轮 VM 未复跑（硬编码 Chrome channel；Mac 已由 Codex 跑通，见 HANDOFF 15:08 段）。

## 9C 三类项目过程（每类相同闭环，截图 docs/muse/screenshots/）
1. 旅行记录短片：导入脚本创建→打开脚本追加结尾行→自动保存→转为分镜预览（4 镜）→确认生成→分镜页刷新保留→改脚本出现受影响提示→更新分镜（保留画面）→接口核对新结尾与历史版本≥1。截图：旅行记录短片-script/preview/board.png。
2. 产品宣传短片：同上闭环 PASS。截图：产品宣传短片-*.png。
3. 知识科普短片：同上闭环 PASS。截图：知识科普短片-*.png。
4. AI 降级：个人首页显示模型状态/不可用提示，不假成功。截图：9c-home-ai-state.png。

## 复跑命令
后端隔离启动后（18959，CORS 含 5270），frontend 构建并 preview 5270 代理 /api→18959，然后：
FRAME_ISOLATED_TEST=yes node tests/muse-9b.mjs
FRAME_ISOLATED_TEST=yes node tests/muse-9c.mjs
VM 需加 FRAME_BROWSER_PATH=<chromium 可执行文件>；Mac 可加 FRAME_BROWSER_CHANNEL=chrome。

## 2026-12-24 Mac 复核 · 9C + M1 已合入，以下为最新状态

前端补丁与交付源码一致。进度文档基线有差异，仅追加新增段落。Codex 修复按序覆盖风险，只有同项目、单行变化、镜头数不变、未锁定且文本、时长及顺序与基线一致时可更新，更新时重新分配时长。其他情况生成独立新版。修复快速撤销和账号草稿隔离，强化隔离测试地址限制。
Mac npm run build、test:unit 通过。mvn -o test 91 项，87 通过、4 跳过。临时 H2 18959 + 5270，Chrome 实测 muse-9b、muse-9c、studio9b 均通过，包含删行保护、立即撤销、镜头 ID 及版本记录。证据在 Mac Code-Studio/review9c/screens 和 browser.log、mvn.log。未验证真实模型生成、MySQL、跨设备恢复或完整离线场景。未改后端和正式库。
下一步按 docs/9D-START.md 执行，Muse 主开发，Codex 审查合并。旧 M1 任务和仅 VM 状态已过期。

## 2026-12-24 Muse D2 · 9D-1 分镜编辑器可靠性（仅 VM，未同步 Mac）

环境：Temurin JDK 21、Maven 3.9.9（离线 ~/.m2，需 -Dmaven.repo.local=/home/hatch/.m2/repository）、Node 24、Playwright Chromium（chromium-1208）。后端隔离 18959（内存 H2、临时上传目录、CORS 含 5270，classpath 启动主类——离线缺 spring-boot repackage 插件依赖，mvn package 在 repackage 步失败；classpath 由 ~/.m2 全部 jar 按语义版本去重拼接，antlr 须取 4.13.0）、前端生产构建 vite preview 5270。未连接 5200/18950，未写正式库。

### 结果
- 基线：Muse-9D-START.zip（SHA256 c0e53abbb61313113a5a1d9fd94d9beed4b7e54228d06e764c2d097fec4b1e53，包内 SHA256SUMS 399/399 OK）。
- frontend npm run build：通过。frontend npm run test:unit：通过（4 组）。
- backend mvn -o test：91 项，85 通过、4 跳过、1 失败（FrameClientTest，VM 环境已知）、1 错误（StoryboardImagesTest，外网 Google 502）。与 D1 基线数字一致，无新增失败。
- frontend/tests/muse-9d.mjs（9D-1，新增）：14/14 通过。基线复现时仅 1/14 通过。
- muse-9b/muse-9c 回归复跑：见本文件末尾更新（跑完后补）。

### muse-9d.mjs 场景（12 镜项目，UI+API 双断言）
A1 插入/复制/字段编辑后刷新一致；A2 单删与批量删除；A3 撤销按钮/重做按钮与刷新（重做须在刷新前完成，栈为会话内内存）；A4 删到最后一镜自动补空镜；A5 上移排序与撤销重做；A6 锁定进撤销栈且不被重做冲掉（锁定为粘性保护，撤销不解锁）；A7 空快照撤销不崩溃（API 置 0 镜后载入自动补空白镜）；A8 输入框内 ⌘S 有反馈且保存；A9 断网不假保存，恢复后重试落库；A10 版本冲突横幅且不显示已保存；A11 版本操作失败后普通编辑仍可保存；A12 假按钮「脚本与运镜」可打开脚本面板；A13 切换项目数据隔离；A14 时间轴内可见保存状态。截图：/tmp/frame9d/shots-9d1d（交付包内含副本）。

### 9D-1 改动（前端，未改接口/后端）
Board.vue、Grid.vue、Timeline.vue、store.ts、api/workspace.ts、composables/usePlayback.ts。详见 HANDOFF.md D2 段与交付包 muse-9d-1.patch。
- muse-9b 回归复跑（9D-1 后）：PASS（exit 0），截图 /tmp/frame9d/shots-9b-regress。
- muse-9c 回归复跑（9D-1 后）：PASS，三类项目全过（exit 0），截图 /tmp/frame9d/shots-9c-regress。

## 2026-12-24 Muse D2 · 9D-2 动态分镜与时间轴（仅 VM，未同步 Mac）

环境与 9D-1 相同（隔离 18959/5270，VM Chromium chromium-1208）。

### 结果
- frontend npm run build：通过（9D-1 构建，未改源码）。frontend npm run test:unit：通过。
- frontend/tests/muse-9d2.mjs（新增）：**8/8 通过**（首次实跑 1/6，失败为测试预期与定位问题，非产品缺陷；逐项修正后全过）。
- muse-9d.mjs 回归：14/14 通过（9D-2 交付前复跑，见 muse-9d-final.log）。
- muse-9b/muse-9c 回归：PASS（9D-1 交付时复跑；9D-2 未改源码）。
- 后端 mvn -o test：9D-1 交付时 91 项 85 通过 4 跳过 1 失败 1 错误（与 D1 一致）；9D-2 未改后端，未重跑。

### muse-9d2.mjs 场景（30 镜项目，UI + API 双断言）
B1 步进/精确输入/保持总长后刷新一致（脚本拆镜初始单镜 1 秒、总长 30 秒，断言按实测初始值动态计算）；B2 播放/暂停/定位/缩放/字幕同步（旁白字幕跟随当前镜）；B3 排序后时间轴顺序一致；B4 时长撤销/重做后刷新一致；B5 版本恢复回滚镜数秒数且播放头归零；B6 30 镜长项目加载与末镜编辑（加载耗时 16ms，无卡顿记录，不做虚拟化）；B7 拖右边缘调整时长后刷新一致（拖 60px，误差 <0.06 秒）；B8 配音音轨上传后时间轴同步且刷新保留（ffmpeg 生成 10 秒 WAV 夹具，音轨时长约 10 秒）。截图：/tmp/frame9d/shots-9d2g（交付包内含副本）。

### 9D-2 源码改动
无。9D-2 场景在 9D-1 代码上全过：时间轴调时/播放/恢复后播放头归零等能力已由 9D-1 修复覆盖（resetEditing 播放头归零、时间轴保存状态、drop 守卫、空镜防护）。新增仅测试文件 `frontend/tests/muse-9d2.mjs` 与文档。

## Mac 9D 最终复核 · 2026-12-24
两包按序合入。Chrome 隔离 9D-1 14/14、9D-2 8/8、muse-9b、muse-9c、studio9b 通过。前端构建与 unit 通过，Maven 87 通过 4 跳过。测试音轨改用项目相对路径。证据 Code-Studio/review9d。下一步执行 docs/9E-START.md，优先处理权限、冲突保稿和画布失败重试。音轨精调、窄屏时间轴、视频导出未验。
