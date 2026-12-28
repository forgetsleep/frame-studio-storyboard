package com.videoworkflow.repository;

import com.videoworkflow.entity.TableTask;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface TableTasks extends JpaRepository<TableTask,String> {
  interface Summary {
    String getId();
    String getChatId();
    String getTitle();
    String getStatus();
    String getFailure();
    Long getRevision();
    int getCompleted();
    int getTotal();
  }
  List<Summary> findByAccountIdAndWorkspaceIdOrderByCreatedAtDesc(String actor,String space);
  @Query("select t.id from TableTask t where t.status='running' order by t.createdAt")
  List<String> running();
  void deleteByChatId(String chatId);
}
