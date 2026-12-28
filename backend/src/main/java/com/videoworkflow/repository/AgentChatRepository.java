package com.videoworkflow.repository;

import com.videoworkflow.entity.AgentChat;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AgentChatRepository extends JpaRepository<AgentChat, String> {
  List<AgentChat> findByAccountIdAndWorkspaceIdOrderByUpdatedAtDesc(
      String accountId, String workspaceId);
}
