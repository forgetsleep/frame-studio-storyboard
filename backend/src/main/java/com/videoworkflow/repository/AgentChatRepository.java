package com.videoworkflow.repository;

import com.videoworkflow.entity.AgentChat;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AgentChatRepository extends JpaRepository<AgentChat, String> {
  /** 本人本空间最近 200 条，按更新时间倒序；上限在查询层截断，不全表载入 content。 */
  List<AgentChat> findTop200ByAccountIdAndWorkspaceIdOrderByUpdatedAtDesc(
      String accountId, String workspaceId);
}
