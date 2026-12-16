package com.videoworkflow.config;

import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.ApplicationArguments;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class PersonalUpgrade implements ApplicationRunner {
  private final JdbcTemplate jdbc;

  PersonalUpgrade(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  @Override
  public void run(ApplicationArguments args) throws Exception {
    try (var connection = jdbc.getDataSource().getConnection()) {
      if (!connection.getMetaData().getDatabaseProductName().equals("H2")) return;
    }
    // Hibernate update adds columns but does not relax the existing unique personal owner column.
    var required = jdbc.queryForObject("""
        select count(*) from information_schema.columns where upper(table_name)='FRAME_WORKSPACES'
        and upper(column_name)='OWNER_ID' and is_nullable='NO'
        """, Integer.class);
    if (required != null && required > 0)
      jdbc.execute("alter table frame_workspaces alter column owner_id drop not null");
    jdbc.update("""
        insert into frame_workspaces(id, created_at, preferences, revision, owner_id)
        select random_uuid(), current_timestamp, '{}', 0, a.id from accounts a
        where not exists (select 1 from frame_workspaces w where w.owner_id=a.id)
        """);
    jdbc.update("""
        update frame_projects set creator_id=(select owner_id from frame_workspaces w
        where w.id=frame_projects.workspace_id) where creator_id is null
        """);
    jdbc.update("update frame_projects set leader_id=creator_id where leader_id is null");
    jdbc.update("""
        insert into frame_project_members(project_id,account_id)
        select p.id,p.creator_id from frame_projects p where p.creator_id is not null and not exists
        (select 1 from frame_project_members m where m.project_id=p.id)
        """);
  }
}
