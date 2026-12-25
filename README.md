# 绘镜 Storyboard · 9B

[协作者交接 HANDOFF.md](HANDOFF.md) · Muse 与 GPT 协作记录：已完成、验证结果与待办，后续改动请同步更新。

[个人与团队工作台](docs/9B.md) · 个人助手首页、团队指标与待办、全部/星标项目、新建项目三种方式。

[工作空间与分镜体验](docs/6A.md) · 快速开始、画面视图、分享与导出。

[动态分镜视频导出](docs/5C-3.md) · 本地合成画面、字幕、配音与背景音乐。

[首镜试画与参考图续画](docs/5B-2.md) · 默认关闭云端绘图，保留本地样片。

[新手创作与样片导出](docs/5B.md) · 一个主题生成六镜拍摄指南，支持下载字幕样片。
[从主题或脚本创建分镜](docs/5A.md) · 运行 `bash ./验收5A.command` 打开隔离验收环境。
[外部客户逐镜讨论与验收](docs/4F-2.md)
[分享设置与客户预览](docs/4F-1R.md)
[免登录审阅链接](docs/4F-1.md) · 运行 `bash ./验收4F-1.command` 打开隔离验收环境。手工管理的数据库需依次应用 V7、V8、V9。

[恢复与撤回保护](docs/4E-3.md) · 运行 `bash ./验收4E-3.command` 打开独立验收环境。

[双版本比较](docs/4E-2.md) · 运行 `bash ./验收4E-2.command` 打开独立验收环境。

[版本管理与只读预览](docs/4E-1.md) · 运行 `bash ./验收4E-1.command` 打开独立验收环境。

[动态分镜与调时](docs/4F.md) · 运行 `bash ./验收4F.command` 进入独立验收。

[单镜头编辑与机位规划](docs/4E.md) · 运行 `bash ./验收4E.command` 打开临时验收项目。

[协作提醒与冲突保护](docs/4D-3.md) · 手动验收运行 `bash ./验收4D-3.command`。使用 MySQL 时先备份并应用 V6。

[项目分工说明与验收](docs/4D-2.md) · 手动验收运行 `bash ./验收4D-2.command`。
## 协作开发

首次克隆后安装 Java 17+、Maven 3.9+、Node 22.12+。在仓库根目录运行以下命令。

```sh
(cd frontend && npm ci && npx playwright install chromium)
(cd backend && mvn test)
(cd frontend && npm run test:unit && npm run build)
bash ./验收4D-3.command --auto
```

运行 `bash ./验收4D-1R.command` 进入隔离手动验收，详见 [邀请验收说明](docs/4D-1R.md)。测试账号仅供本地使用。

从最新 main 创建功能分支，完成测试后通过 Pull Request 合并。请勿提交 .env、个人数据库、上传文件或邀请链接。历史交付压缩包与本机运行截图未随仓库发布。

## 本机启动

在 Mac 上双击「启动绘镜.command」，保留终端，看到 Vite 启动完成后访问 http://127.0.0.1:5200/ 。使用「停止绘镜.command」或在启动窗口按 Ctrl+C 停止。请先安装 Java 17 以上、Maven 3.9、Node 22.12 以上及 npm。

第一次使用请创建管理员。登录后进入空白个人工作空间，先建项目，再建脚本或分镜。点项目标题旁的铅笔可改名、移动或删除，星号用于收藏。点击侧栏工作空间名称可修改账户或退出。等左下角显示“已保存”后再关闭。

工程独立于原绘镜和片场。默认只连接新数据库。浏览器中的旧数据不会自动导入。新上传的文件、图层、音轨、版本及评论使用服务器保存。4B 本机原件请保留原浏览器和备份。升级前先关闭实例，备份数据库与上传目录。真实浏览器和 MySQL 验收尚未完成，见 [4C 测试报告](docs/4C-report.md)。

- [启动与排错](docs/startup.md)
- [验收与测试边界](docs/acceptance.md)
- [架构](docs/architecture.md) · [数据库](docs/database.md) · [接口](docs/api.md) · [数据保留](docs/data-migration.md)
- [开发记录](DEVELOPMENT_PROGRESS.md)

4D-1 的独立四账号验收入口为「验收4D-1.command」。[升级、权限、测试结果和已知限制](docs/4D-1.md)。

[5C-2 旁白、配音停顿对齐与 SRT 字幕](docs/5C-2.md)
