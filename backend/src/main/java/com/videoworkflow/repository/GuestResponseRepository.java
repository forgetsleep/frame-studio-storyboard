package com.videoworkflow.repository;

import com.videoworkflow.entity.GuestResponse;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface GuestResponseRepository extends JpaRepository<GuestResponse,String> {
  List<GuestResponse> findTop50ByLinkIdOrderByCreatedAtDesc(String linkId);
}
