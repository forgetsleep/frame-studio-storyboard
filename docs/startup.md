# 启动与排错

启动器默认使用本机 18950 和 5200 端口，端口被占用时退出。首次安装依赖需要 Maven 与 npm 仓库可用。双击受阻时在工程目录执行 bash scripts/start.sh。服务只绑定本机，启动前请关闭本工程之前的实例。

也可以分别在两个终端运行以下命令。

```sh
cd backend
mvn package
java -jar target/video-workflow-0.6.0.jar --server.servlet.session.cookie.name=FRAMESESSION
```

```sh
cd frontend
npm ci
npm run dev
```

看到“无法连接绘镜服务”请先打开 http://127.0.0.1:18950/api/auth/setup 检查是否返回 needsSetup。浏览器统一使用 127.0.0.1，前端代理 /api，避免混用 localhost 导致会话分离。登录失效时可在另一标签页登录同一账号后回原页重试。发生版本冲突时先导出项目，刷新查看新内容，手动合并。请勿清除浏览器存储。

单独演示可在 frontend 目录执行 VITE_DATA_MODE=demo npm run dev。左下角有“本地演示模式”提示。服务端失败不会开启演示。

MySQL 8 使用独立空库 frame_studio，字符集 utf8mb4。先在空库执行 database/migrations/V1__MySQL.sql，再执行 database/migrations/mysql/V2__frame_media.sql。已有 V1 的库先备份，只执行一次 V2。之后将 .env.example 复制为 .env，指定 mysql 配置和专用账号。启动器会读取这个本地文件。请勿提交凭据。该模式尚未实机验证。

## 4C 升级

从 4B 升级前请关闭旧实例。默认 H2 首次通过启动器运行 4C 时，如有 storage/frame.mv.db 且未标记升级完成，会先复制数据库及上传目录到 backups/pre-4C.*。自定义库、手动运行 JAR 或 MySQL 需事先自行成对备份。不要用测试库替换正式库。首次成功启动写入 storage/.4c-ready。

UPLOAD_DIR 默认相对 backend 为 ../storage/uploads。默认单文件上限 50MB、请求 51MB，可配 SPRING_SERVLET_MULTIPART_MAX_FILE_SIZE 与 SPRING_SERVLET_MULTIPART_MAX_REQUEST_SIZE。允许 PNG、JPEG、GIF、WebP，常见 MP4、WebM、MOV、WAV、MP3、AAC、M4A、FLAC、Ogg，附件支持 PDF、TXT、ZIP。具体可播放格式取决于浏览器。上传失败先查看登录状态、文件类型、大小和磁盘空间。
