package com.videoworkflow.controller;

import com.videoworkflow.dto.AuthDtos.*;
import com.videoworkflow.entity.Account;
import com.videoworkflow.service.AuthService;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
  private final AuthService auth;
  private final SecurityContextRepository contexts;
  AuthController(AuthService auth, SecurityContextRepository contexts) {
    this.auth = auth;
    this.contexts = contexts;
  }
  @GetMapping("/csrf")
  public Map<String, String> csrf(CsrfToken token) {
    return Map.of("token", token.getToken());
  }
  @GetMapping("/setup")
  public Map<String, Boolean> setup() {
    return Map.of("needsSetup", auth.needsSetup());
  }
  @GetMapping("/me")
  public Account me() {
    return auth.current();
  }
  @PostMapping("/register")
  @ResponseStatus(HttpStatus.CREATED)
  public Account register(
      @Valid @RequestBody RegisterInput input, HttpServletRequest req, HttpServletResponse res) {
    return signIn(auth.register(input), req, res);
  }
  @PostMapping("/login")
  public Account login(
      @Valid @RequestBody LoginInput input, HttpServletRequest req, HttpServletResponse res) {
    return signIn(auth.verify(input), req, res);
  }
  private Account signIn(Account user, HttpServletRequest req, HttpServletResponse res) {
    req.getSession();
    req.changeSessionId();
    var token = UsernamePasswordAuthenticationToken.authenticated(
        user.username, null, List.of(new SimpleGrantedAuthority("ROLE_" + user.role)));
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(token);
    SecurityContextHolder.setContext(context);
    contexts.saveContext(context, req, res);
    return user;
  }
  @PutMapping("/profile")
  public Account profile(@Valid @RequestBody com.videoworkflow.dto.ProfileInput input) {
    return auth.updateProfile(input);
  }

  @PutMapping("/password")
  public Map<String, String> password(
      @Valid @RequestBody com.videoworkflow.dto.PasswordInput input,
      HttpServletRequest req, HttpServletResponse res) {
    auth.changePassword(input);
    return logout(req, res);
  }

  @PostMapping("/logout")
  public Map<String, String> logout(HttpServletRequest req, HttpServletResponse res) {
    new SecurityContextLogoutHandler()
      .logout(req, res, SecurityContextHolder.getContext().getAuthentication());
    return Map.of("message", "已退出登录");
  }
}
