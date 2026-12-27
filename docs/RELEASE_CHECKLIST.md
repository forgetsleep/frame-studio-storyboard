> 历史记录。任务路径和执行顺序对应原交付版本（Git 208a74a）。

# 发布检查清单（10.0）
- [ ] Codex 合并 MUSE-10-A-RETURN.zip，再合并 MUSE-10-B-RETURN.zip（B 基于 A 交付状态）
- [ ] Mac 隔离复跑 muse-10a、muse-10b、studio9b（Chrome）、9B–9E 回归
- [ ] Mac mvn test 全量（VM 已知 FrameClientTest/StoryboardImagesTest 环境问题以 Mac 为准）
- [ ] 正式库冷备（H2+uploads，SHA256 记录）后部署；MySQL 先隔离演练 V11/V12 再执行
- [ ] 正式启动后抽查：登录、个人项目、团队审片、星标、导出一支短片并重开
- [ ] Julian 验收后决定发布；职责分离（自审）与 Juice 试用为产品决定，未擅自启用

## Mac 10.0 RC1 最终复核
A 后 B。Chrome 10A 5/5、10B 9/9、9B–9E 通过。三份导出 MP4 从磁盘解码，1280×720 各 4 秒。浏览器套件启动后将计时器改为等价全局写法，最终 build、unit 与 mvn -o test 通过，98 项 94 通过 4 跳过。见 Code-Studio/review10。MySQL V12、真实 AI、数百镜未验。390 宽密集编号仍有裁切。下一阶段执行 docs/10.1-START.md。
