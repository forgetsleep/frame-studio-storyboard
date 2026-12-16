package com.videoworkflow.service;

import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.entity.WorkspaceLock;
import com.videoworkflow.entity.Account;
import com.videoworkflow.dto.*;
import com.videoworkflow.entity.FrameWorkspace;
import com.videoworkflow.enums.*;
import jakarta.persistence.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AuthService {
  @org.springframework.beans.factory.annotation.Autowired
  private jakarta.servlet.http.HttpServletRequest request;
  private final AccountRepository accounts;
  private final PasswordEncoder passwords;
  @PersistenceContext private EntityManager em;
  AuthService(AccountRepository accounts, PasswordEncoder passwords) {
    this.accounts = accounts;
    this.passwords = passwords;
  }
  public boolean needsSetup(){return accounts.count() == 0;}
  public Account current() {
    var auth = SecurityContextHolder.getContext().getAuthentication();
    if (auth == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
    var actor = accounts
      .findByUsername(auth.getName())
      .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请重新登录"));
    if (org.springframework.web.context.request.RequestContextHolder.getRequestAttributes() != null) {
      String expected = request.getHeader("X-Actor");
      if (expected != null && !expected.equals(actor.id))
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "登录账号已切换，请刷新");
    }
    return actor;
  }
  @Transactional
  public Account register(AuthDtos.RegisterInput input) {
    em.find(WorkspaceLock.class, 1L, LockModeType.PESSIMISTIC_WRITE);
    if (input.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "密码UTF-8编码不能超过72字节");
    String username = input.username().strip().toLowerCase(java.util.Locale.ROOT);
    if (accounts.findByUsername(username).isPresent())
      throw new ResponseStatusException(HttpStatus.CONFLICT, "该账号已存在");
    Account account = new Account();
    account.username = username;
    if (input.email() != null && !input.email().isBlank())
      account.email = input.email().strip().toLowerCase(java.util.Locale.ROOT);
    account.displayName = input.displayName().strip();
    account.passwordHash = passwords.encode(input.password());
    account.role = accounts.count() == 0 ? Role.MANAGER : Role.MEMBER;
    accounts.saveAndFlush(account);
    var space = new FrameWorkspace();
    space.owner = account;
    em.persist(space);
    return account;
  }

  @Transactional
  public Account updateProfile(ProfileInput input) {
    Account account = current();
    if (account.email == null && input.email() != null && !input.email().isBlank())
      account.email = input.email().strip().toLowerCase(java.util.Locale.ROOT);
    if (input.avatar() != null) account.avatar = input.avatar();
    account.displayName = input.displayName().strip();
    return account;
  }

  @Transactional
  public void changePassword(PasswordInput input) {
    Account account = current();
    if (!passwords.matches(input.currentPassword(), account.passwordHash))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "原密码不正确");
    if (input.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "密码不能超过72字节");
    account.passwordHash = passwords.encode(input.password());
  }
  public Account verify(AuthDtos.LoginInput input) {
    Account account = accounts
      .findByUsername(input.username().strip().toLowerCase(java.util.Locale.ROOT))
      .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "账号或密码错误"));
    if (!passwords.matches(input.password(), account.passwordHash))
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "账号或密码错误");
    return account;
  }
}
