package com.videoworkflow.repository;

import com.videoworkflow.entity.FrameFieldOption;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FrameFieldOptionRepository extends JpaRepository<FrameFieldOption, String> {
  List<FrameFieldOption> findByAccountIdOrderByCreatedAtAsc(String accountId);
  FrameFieldOption findByAccountIdAndFieldKeyAndValue(String accountId, String fieldKey, String value);
  FrameFieldOption findByIdAndAccountId(String id, String accountId);
}
