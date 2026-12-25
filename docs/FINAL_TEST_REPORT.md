# 10.0 最终测试报告（Muse VM，隔离 18959/5270，临时 H2）
基线 Muse-10-START.zip SHA256 644a5f5e…add5（418/418）。A 包基于基线；B 包基于 A 交付状态（MUSE-10-A-RETURN.zip f75d06d2…6607），须先合 A 再合 B。
## 10.0-A
- 缺陷修复：历史评论无戳误显示 v1 → “版本未知”；提交快照/工作稿标签全面区分，评论徽标“工作稿 vN”，未用版本号减一。
- DataSafety10ATest 1/1（无戳不补造、删镜关联、跨团队 403、被移除 403）。
- muse-10a.mjs 5/5（三账号任务分配、断网重试、恢复再回退、归档/恢复、个人隔离、账号切换）。
- 后端全量 98 项：92 通过、4 跳过、1 失败（FrameClientTest VM 已知）、1 错误（StoryboardImagesTest 外网 502）。
- 前端 build/unit 通过；9B–9E 浏览器回归 73 PASS 0 FAIL（studio9b VM 无 Chrome，待 Mac）。
## 10.0-B
- muse-10b.mjs 9/9：旅行/产品/知识三项目 想法→脚本→拆镜预览→分镜→动态预览→导出 MP4 并重开，导出时长均 4.00 秒（4 镜×1 秒），文件 64–71KB；音轨上传+裁入/淡入/淡出落库；30 镜动态页就绪约 0.7 秒；390/740/1366 无横向溢出；控制台无异常、评论 feed 无 404。
- 缺陷修复：新建分镜未落库时评论 feed 404 噪音（useDiscussion 等保存完成再首载）；390 宽时间轴时长标签挤压（窄屏只显示选中镜标签）。
- 设计评审（Impeccable/Taste/UI UX Pro Max/Emil 原则作清单，未引入 React 生态/新框架）：间距与字体层级沿用现有设计语言，空/加载/失败状态与微交互经三档宽度截图核对，改动仅上述两处细节。
- 真实 AI 不可用（隔离环境无本地模型）：手动创作流程验证，AI 降级提示由 muse-9c 覆盖。
## 无法验证
MySQL V12（VM 无 MySQL/Docker）、studio9b Mac Chrome、真实模型生成、数百镜性能。见 KNOWN_ISSUES.md。
## Juice 待确认
tryjuice.ai 未接入（需 Julian 登录/费用确认/API key 安全流程）。明天可试：个人首页、脚本工作台、审阅页三页先出 HTML 参考稿，对照现有设计语言转 Vue 组件，不直接替换。需 Julian 提供登录或走安全流程的 API key。

## Mac 10.0 RC1 最终复核
A 后 B。Chrome 10A 5/5、10B 9/9、9B–9E 通过。三份导出 MP4 从磁盘解码，1280×720 各 4 秒。浏览器套件启动后将计时器改为等价全局写法，最终 build、unit 与 mvn -o test 通过，98 项 94 通过 4 跳过。见 Code-Studio/review10。MySQL V12、真实 AI、数百镜未验。390 宽密集编号仍有裁切。下一阶段执行 docs/10.1-START.md。
