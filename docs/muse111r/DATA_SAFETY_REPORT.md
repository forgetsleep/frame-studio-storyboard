# DATA_SAFETY_REPORT（11.1-R）

基线：11.1-START + 11.1-A 可靠性（_treeA），不含 C 视觉（无 CSS/布局/配色/
导航改动；R 轮只动 drafts.ts/workspace.ts/App.vue 权限接线两行 + 后端
FrameProjectPolicy/FrameService 各一处）。正式项目/正式库未直接修改，
隔离验证 18959/5270 临时 H2，探针 5281。

## R1 本机保存
- 红复现（Codex abort.mjs 方法，VM 用 Playwright Chromium 等价，Mac 可
  FRAME_BROWSER_CHANNEL=chrome）：put 成功后强制 abort，旧代码 result=true、
  draftState=local、fallback=null、count=0 —— 报已保存但无记录。
- 修复：idb() 只在事务 complete 确认；abort/error/request error/open 失败
  reject 并关连接；IDB 失败进 localStorage 兜底并回读确认，兜底成功可重开
  读取（listDrafts 合并取新）；双失败 draftState=failed 明确未保存且保留
  最后有效副本；新稿确认后才清旧兜底（且兜底更新时保留）；同 key 串行队列
  + seq 守卫防旧异步覆盖/快速输入乱序；保存时间=持久化完成时刻；
  状态文案区分本机已保存/服务器已同步/未保存，标签只依据已完成写入。
- 证据：frontend/tests/muse-111r-abort.mjs 6/6（T01-T04+快速写入+正常写入），
  红绿日志随包。

## R2 恢复与并发
- 恢复前复检账户/空间/项目/文档/权限/归档/已完成/当前版本基线/提示后编辑；
  无可信基线旧稿仅供导出；离线新建（服务器无 ID）可找回；恢复失败不删旧稿；
  已删除不静默恢复；不跨账号空间；冲突双方保留、下载副本、禁止静默覆盖。
- 并发审计与文档/镜头粒度设计见 CONFLICT_STRATEGY.md；有界重试、旧响应守卫、
  冲突快照已落地。

## R3 业务审计
见 BUSINESS_LOGIC_REVIEW.md：个人归档绕过、旧稿覆盖、离线新建丢失、提示后
覆盖已修；退出清草稿、整空间删光、职责分离、评论归档语义记录待裁决；
运镜差距只记录未动。

## R4 数据库
见 DATABASE_REVIEW.md：单事务回滚、行锁+revision、孤立镜头防 500、
备份恢复、MySQL V12 未真实验证（给隔离演练步骤，不标通过）。

## 未验证
- Mac Chrome 实机（VM Chromium 等价探针+浏览器回归）；MySQL V12 隔离演练；
  真实配额耗尽（注入模拟）；跨设备恢复；数百镜性能。
