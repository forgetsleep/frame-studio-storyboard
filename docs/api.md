# 接口映射与迁移边界

|绘镜功能|原控制器及接口|处理|
|---|---|---|
|会话|Auth /api/auth 下 GET setup、csrf、me 和 POST register、login、logout|复用，增加 PUT profile、password，注册同步建个人空间|
|项目树、收藏、归档|Studio /api/studio、Workflow /api/projects|原项目绑定单片生产流程，新增 GET、PUT /api/frame/workspace，以独立空间存整棵树|
|脚本、分镜、排序|Creation、Pipeline /api 下的方案及生产任务|原方案不对应多文档，新增独立文档和镜头表，通过工作空间事务提交|
|成员和角色|Collaboration、ProjectRoles /api/projects/{id}|仅复用账户，个人空间按登录人隔离|
|素材、版本和审阅|Asset、ReviewNote、Timeline、Tool|保留旧接口，绘镜使用下方独立资源与个人空间事务|
|生成|Ai /api/projects/{id}/scripts|原任务绑定旧项目，4D 再接入|

不自动迁入旧项目或浏览器数据，不复用旧数据库。

## 新接口约定

- GET /api/auth/setup 返回 needsSetup，GET /api/auth/csrf 返回 token。使用同一会话在写请求头传递 X-CSRF-TOKEN。POST /api/auth/register 传 username、displayName、password，账号为 3 至 40 位字母数字或下划线，密码至少 10 字符，最多 72 个 UTF-8 字节。成功返回 201 并登录。POST /api/auth/login 传 username、password。
- GET /api/auth/me 返回 id、username、displayName、role 等公开字段。PUT /api/auth/profile 传 displayName。PUT /api/auth/password 传 currentPassword 和 password，成功退出当前会话。POST /api/auth/logout 退出。
- GET /api/frame/workspace 返回 workspaceId、revision、projects、docs、preferences。新账号的两个列表均为空。PUT 原路径提交完整对象，省略的项目、文档和镜头会被删除，成功返回新 revision。每个项目需 id、name、parent，根项目 parent 为空字符串。文档需 id、name、type、parent 和 shots。镜头需稳定 id 和正数 sec，数组顺序就是播放顺序。示例见 database/examples/workspace.json，提交前须换成 GET 返回的空间 ID 和版本，仅用于空白测试空间。
- 400 表示输入错误或项目循环，401 需要登录，403 表示空间不匹配或令牌无效，409 表示版本冲突或账号重复。错误信息取 message。

## 4C 正式模式

以下路径均以 `/api/frame` 开头。使用会话 Cookie。POST 和 PUT 先 GET /api/auth/csrf，传 X-CSRF-TOKEN。文件响应禁止浏览器缓存。跨空间文件查询返回 404，空间写入不匹配返回 403，冲突返回 409。上传超限返回 413。

|方法及路径|请求及结果|
|---|---|
|POST /assets|multipart 表单包含 workspaceId、单个 file。返回 key（asset: 加 UUID）与 metadata。批量按文件独立提交，取消中止当前请求。|
|GET /assets|返回以稳定 key 索引的素材字典，包括已回收素材。画布 JSON 单独通过场景引用读取。|
|GET /assets/{uuid}/content|返回原件。传 download=true 下载。Range 请求由 Spring 的 Resource 转换器处理，例如 bytes=0-15 返回 206。|
|GET /assets/{uuid}/thumbnail|读取上传时生成的 PNG 缩略图。WebP 等无缩略图时返回原件。|
|GET /assets/{uuid}/references|返回当前及历史中的项目、文档、镜头序号或音轨说明，序号按相应版本计算。|
|GET /documents/{clientId}/versions|按版本倒序返回 data、note、authorId、at（Unix 毫秒）。前端用稳定镜头标识做差异比较。|
|POST /documents/{clientId}/versions|传 workspaceId、revision、note。可选 restore 为目标业务版本整数。返回 revision 和新稿 data。重复提交同一 revision 会被拒绝。|
|POST /import|传 state 与 history 数组。ZIP 导入先将原件上传、重映射标识，只给新文档附加历史。|

工作空间 PUT 继续作为当前稿的唯一编辑事务。preferences.folders 为文件夹名数组，catalog[key] 包含 name、kind、tags、favorite、folder、trash、used、details 和 refs。回收及恢复只切换 trash。后台把服务端素材元数据提取到素材表，GET 时重新装配。未出现在 PUT 的服务端原件仍保留。preferences.scenes 把预览 key 映射到 schemaVersion=1 的图层文件 key，sources 按预览 key 列出源图。已写入的映射不能原地改变。

镜头 images 按追加顺序记录 key，rev 是当前零基位置。imageHistory 记录来源、时间、创建者与提示信息。locked=true 时请先解锁并等待保存。attachments 每项为 key 和 role。镜头 comments 和文档 comments 包含 id、text、authorId、parent、done、offset，offset 为镜头内秒数或 null，新增定位精确到毫秒。播放位置由当前镜头之前的 sec 总和加相对偏移计算。

文档 tracks 数组顺序为轨序。key 指向音频，kind 为类型，start、trim、end、duration、fadeIn、fadeOut 和镜头 sec 使用秒，编辑器时长显示至百分之一秒，文件时长保留解码值。volume 范围 0 到 100，mute 为布尔值，peaks 保存预计算波形。timeline 保存 loop、captions 和 magnify。
