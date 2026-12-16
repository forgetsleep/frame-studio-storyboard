package com.videoworkflow.repository;

import com.videoworkflow.entity.Account;
import com.videoworkflow.enums.*;
import java.util.*;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AccountRepository extends JpaRepository<Account, String> {
  Optional<Account> findByUsername(String username);
}
