# TEST_REPORT（11.1-R）

环境：VM 隔离副本，Playwright Chromium（chromium-1208；VM 无 Chrome，
Mac 请以 FRAME_BROWSER_CHANNEL=chrome 复跑探针与浏览器套件）。后端 18959
临时内存 H2，前端 5270 生产构建，探针 5281。正式项目/正式库未动。

## 红绿证据（R1）
- 红（修复前，Codex abort.mjs 方法）：T01 result=true、draftState=local、
  fallback=null、count=0；T03/T05 顺序/保存时间亦失败。日志 probe-red.log。
- 绿（修复后）：muse-111r-abort.mjs 6/6 PASS。日志 probe-green.log。

## T01–T20
| 项 | 结果 | 证据 |
|---|---|---|
| T01 事务中止 | PASS | 探针：abort 后进兜底、重开可读 |
| T02 IDB 不可用 | PASS | 探针注入 |
| T03 空间不足 | PASS（注入模拟） | 探针 abort/配额路径；真实配额未验 |
| T04 备用失败 | PASS | 探针双失败 failed+旧副本保留 |
| T05 快速输入刷新 | PASS | muse-111r 真实后端 |
| T06 关页重进 | PASS | muse-111r |
| T07 断网编辑 | PASS | muse-111r，本机草稿已存/未同步区分 |
| T08 恢复同步 | PASS | muse-111r，服务器已同步标签 |
| T09 409 | PASS | muse-111r + 后端 DataSafety111RTest |
| T10 双标签 | PASS | muse-111r |
| T11 双成员 | PASS | muse-111r |
| T12 提示后输入 | PASS | muse-111r，禁止覆盖+旧稿可下载 |
| T13 历史无基线 | PASS | muse-111r + muse-111 S8，仅供导出 |
| T14 离线新文档 | PASS | muse-111r（草稿记录注入播种，找回并同步） |
| T15 切账号隔离 | PASS | muse-111r 同浏览器切账号 |
| T16 被移除提交 | PASS | muse-111r + 后端测试 403 |
| T17 归档提交 | PASS | muse-111r + 后端个人/团队归档 403 |
| T18 删镜头恢复历史 | PASS | muse-111r 版本恢复 |
| T19 负责人离开 | PASS | 后端 DataSafety111RTest（转交所有者、所有者不可离开） |
| T20 重启完整性 | PASS | 后端 PersistenceIntegrationTest（全量中通过） |

跳过不计通过：T03 真实配额、MySQL V12 隔离演练、Mac Chrome 实机。

## 回归
- 前端 build + test:unit 通过。
- 浏览器（隔离真实后端）：muse-111r 11 场景、muse-111 12/12、muse-9b、
  muse-9c、muse-9d 14/14、muse-9d2 8/8、muse-9e1 6/6、muse-9e2 6/6、
  muse-10a 5/5、muse-10b 9/9、studio9b 全部通过。过程中发现并修复：
  「本机已保存」含已保存子串误读（改「本机草稿已存」）、恢复横条拦截画布
  点击（pointer-events 修复），修复后失败套件复跑通过。
- 后端 mvn -o test 全量 100 项：94 通过、4 跳过、1 失败 1 错误为已知基线
  （FrameClientTest VM 环境、StoryboardImagesTest 外网 502），新增
  DataSafety111RTest 2/2 通过。与 11.1 基线 98 项同口径（+2 新测试）。
