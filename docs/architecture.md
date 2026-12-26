# 架构核查入口

| 边界 | 实现 | 可执行证据 |
|---|---|---|
| 会话、请求 | frontend/src/api/client.ts | frontend/tests/contracts.mjs |
| 空间写入 | frontend/src/api/workspace.ts、FrameState、FrameService | ArchitectureTest、FrameIntegrationTest |
| 断网与冲突 | frontend/src/api/drafts.ts、workspace.ts | contracts.mjs、muse-111r-abort.mjs、muse-111r.mjs |
| 项目权限 | FrameProjectPolicy、SpaceAccess | TeamPermissions9ETest、DataSafety111RTest |
| 审阅与快照 | DiscussionService、FrameVersionService | ReviewVersion9ETest、DataSafety10ATest |
| 素材隔离 | AssetStorage | FrameMediaTest |

[尚未实施的细粒度合并方案](muse111r/CONFLICT_STRATEGY.md)
