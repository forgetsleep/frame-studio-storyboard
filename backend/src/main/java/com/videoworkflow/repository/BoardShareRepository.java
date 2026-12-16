package com.videoworkflow.repository;

import com.videoworkflow.entity.BoardShare;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BoardShareRepository extends JpaRepository<BoardShare,String> {
  Optional<BoardShare> findByTicket(String ticket);
  List<BoardShare> findByDocumentKeyOrderByCreatedAtDesc(String documentKey);
}
