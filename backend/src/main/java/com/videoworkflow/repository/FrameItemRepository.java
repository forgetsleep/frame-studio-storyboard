package com.videoworkflow.repository;

import com.videoworkflow.entity.*;
import jakarta.persistence.*;
import java.util.*;
import org.springframework.stereotype.Repository;

@Repository
public class FrameItemRepository {
  @PersistenceContext private EntityManager db;

  public <T extends FrameItem> Map<String,T> load(Class<T> type, FrameWorkspace space) {
    var rows = db.createQuery("from " + type.getSimpleName()
        + " where workspace = :space order by sortIndex", type)
        .setParameter("space", space).getResultList();
    Map<String,T> result = new LinkedHashMap<>();
    for (T row : rows) result.put(row.clientId, row);
    return result;
  }

  public Set<String> reviewTargets(FrameWorkspace space) {
    var rows = db.createQuery(
        "select concat(s.document.id, '/', s.clientId) from FrameShot s where s.workspace = :space",
        String.class).setParameter("space", space).getResultList();
    return new HashSet<>(rows);
  }

  public void insert(FrameItem row) {
    db.persist(row);
  }

  public void remove(Collection<? extends FrameItem> rows) {
    rows.forEach(db::remove);
    db.flush();
  }
}
