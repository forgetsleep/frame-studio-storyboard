# 4C 联调报告 · 2026-12-15

本次只在 frame-studio-fullstack 开发。未启动正式数据库、未导入用户数据。自动验证采用临时 H2、Spring MockMvc、Vue 与 Pinia。浏览器验收尚未通过。

|实测|结果与证据|
|---|---|
|backend 下 mvn test|85 项，81 通过，4 个旧浏览器用例跳过，失败与错误均为 0。见 tests/test4c-final.log。|
|backend 下 mvn package|重复运行 85 项，结果相同，已生成可执行 JAR。见 tests/package4c.log。|
|frontend 下 npm run build|vue-tsc 与 Vite 成功。见 tests/build4c-final.log。|
|frontend 下 npm run test:unit|通过，覆盖备份、可编辑图层、音轨、历史及损坏包等。|
|frontend 下 npm test|单元及演示构建成功，Chromium 启动失败，整体未通过。见 tests/npm4c-final.log。|
|启动与停止|bash -n 两个脚本通过，未启动时停止命令返回未找到本工程进程。实际双击启动、备份和停服待验。|
|rebuild_check|指定整合目录两次均因缺少 craft.json 返回 not_found，见 tests/rebuild4c.json。未用旧原型替代。|

## 证据边界

- FrameIntegrationTest 验证组合 V1 和 V2 后的建库、账号、权限、CSRF、移动、重排、归档、冲突与重启。FrameMediaTest.migratePopulatedV1 先在单独 V1 库插入账号、空间、项目、文档、镜头，再执行 V2，核对关联、名称、时长和 revision。
- FrameMediaTest.mediaRestartAndIsolation 用实际 PNG、WAV 和带图片、文字、箭头的 JSON 测试上传，拒绝伪图片，验证锁、软删除、引用、历史、重复请求、账号切换、登出拒绝、重启登录、原件字节、波形配置中的裁剪与音量、镜内偏移及回复。Range 返回 206，字节匹配。主动移除临时库的图层文件后读取返回 404，恢复返回 409，版本数和 revision 保持不变。该测试直接提交构造的图层与评论，未操作真实画布。
- FrameClientTest 运行生产 Vue/Pinia 保存队列、版本和恢复命令，Node 不提供浏览器数据库，传输经标准输入输出接入 Spring 安全链。重新登录后可取回文档和评论。它与文件库重启测试共同证明服务端可独立读取受测数据，不能代替第 24、25 项浏览器验收。
- 首轮专项测试暴露 RIFF 格式标记偏移错误和升级夹具列序错误，已修复并全量复测。旧片场异步测试日志中出现锁超时，相关套件未报断言失败。

## 环境阻塞与复测

macOS 拒绝 Chromium MachPortRendezvousServer 注册，错误码 1100。4B JAR 配内存库和随机端口在 Tomcat bind 返回 Operation not permitted。沙箱外执行申请未获批准。见 tests/probe.log、tests/browser4c.log。未生成本轮浏览器截图。未复用旧 proof 图片。

允许浏览器和回环网络后，在工程根目录执行以下命令。专项脚本使用临时数据库、新浏览器配置及 19874、15204 端口，运行前确保两端口空闲。脚本已通过语法检查，实际流程仍需验证。成功时截图写入 tests/browser4c-时间戳/。

```sh
(cd backend && mvn test && mvn package)
(cd frontend && npm run build)
(cd frontend && npm test)
(cd frontend && node tests/browser4c.mjs)
```

## 未完成与下一步

1. 优先补齐 [真实浏览器验收](acceptance.md)，包括全新上下文恢复、截图、音画同步、长音频、上传取消重试、编辑中断网和并发窗口。MySQL 增量脚本未实机执行。
2. 上传和业务关联分两步完成。事务回滚会清理写入文件，客户端断开前已提交的上传可能留下未关联原件或图层文件。没有自动物理清理，避免误删历史引用。尚未注入数据库提交故障或进程断电模拟。文件校验以类型签名、图片解码和大小检查为主，恢复时未逐一重算哈希。
3. 轨道和评论由空间事务统一更新，文件夹按名称管理。历史与引用查询暂未分页，超大项目需压测。长音频首次生成波形仍需完整解码，之后使用已存波形与分段媒体读取。WebP 缩略图回用原件。旧 IndexedDB 数据未迁移，不应删除旧浏览器配置。
4. 先完成 4C 验收再决定后续阶段。没有接入新 AI 服务、自动迁移或实时协作。
