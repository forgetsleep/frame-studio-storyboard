package com.videoworkflow.repository;

import com.videoworkflow.entity.TimelineClip;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TimelineClipRepository extends JpaRepository<TimelineClip, String> {
  List<TimelineClip> findByVersionIdOrderByStartFrameAscStableClipIdAsc(String id);
}
