# 接口索引

- [请求与错误](../frontend/src/api/client.ts) · [契约测试](../frontend/tests/contracts.mjs)
- [工作稿提交](../frontend/src/api/workspace.ts) · [请求结构](../backend/src/main/java/com/videoworkflow/dto/FrameState.java)
- [服务端路由](../backend/src/main/java/com/videoworkflow/controller/) · [素材](../frontend/src/api/assets.ts)

外部集成需特别注意整空间 PUT 的删除语义。省略已有对象可能删除它们。[示例](../database/examples/workspace.json)仅适用于空白测试空间。
