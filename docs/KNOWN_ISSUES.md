# 已知问题（10.0）
1. 职责分离不强制：审批人可批自己编的稿，待 Julian/Codex 裁决。
2. @PreAuthorize 不 retrofit：授权边界为服务层策略（见 9E-SKILLS）。
3. MySQL V12 未在隔离 MySQL 验证（VM 无 MySQL/Docker）；部署前须隔离演练。
4. studio9b 需 Mac Chrome 复跑（VM 无 Google Chrome）。
5. 整空间 PUT 粒度与 409 无自动合并：冲突保留本地草稿，需人工合并；关页防抖窗口无 sendBeacon。
6. 视频导出静态画面无运镜/转场；整片驻留内存，长片 1080p 有内存压力；单镜字幕过长整单报错。
7. 后端 Timeline API 无人调用；Preview.vue 死代码未删（冻结期不清理）。
8. FrameClientTest（VM 环境）与 StoryboardImagesTest（外网 502）在 VM 失败，Mac 以全量复跑为准。
9. Juice（tryjuice.ai）未接入：需 Julian 登录/确认费用与 API key 安全流程，见 HANDOFF 待确认清单。

## Mac 10.0 RC1 最终复核
A 后 B。Chrome 10A 5/5、10B 9/9、9B–9E 通过。三份导出 MP4 从磁盘解码，1280×720 各 4 秒。浏览器套件启动后将计时器改为等价全局写法，最终 build、unit 与 mvn -o test 通过，98 项 94 通过 4 跳过。见 Code-Studio/review10。MySQL V12、真实 AI、数百镜未验。390 宽密集编号仍有裁切。下一阶段执行 docs/10.1-START.md。

## 11.1-R 已知未修复
1. MySQL V12 未隔离验证（步骤见 docs/muse111r/DATABASE_REVIEW.md）。
2. 退出登录保留本机草稿（同账号恢复预期）；共用电脑建议加清除选项。
3. 整空间 PUT 粒度未改，文档/镜头粒度合并为设计稿待裁决
   （docs/muse111r/CONFLICT_STRATEGY.md）。
4. 评论发表不校验归档/已完成，语义待定；运镜/转场属 11.2 未动。
