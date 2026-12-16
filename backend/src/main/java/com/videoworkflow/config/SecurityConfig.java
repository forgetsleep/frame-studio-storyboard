package com.videoworkflow.config;

import com.videoworkflow.repository.WorkspaceRepository;
import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.entity.WorkspaceLock;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.*;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.context.*;
import org.springframework.security.web.csrf.*;
import org.springframework.web.cors.*;

@Configuration
public class SecurityConfig {
  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder(12);
  }
  @Bean
  UserDetailsService userDetailsService(AccountRepository accounts) {
    return username ->
    accounts
      .findByUsername(username)
      .map(
        a ->
        User.withUsername(a.username)
          .password(a.passwordHash)
          .roles(a.role.name())
          .build())
      .orElseThrow(() -> new UsernameNotFoundException("账号或密码错误"));
  }
  @Bean
  SecurityContextRepository contextRepository() {
    return new HttpSessionSecurityContextRepository();
  }
  @Bean
  SecurityFilterChain security(
      HttpSecurity http, SecurityContextRepository contexts, @Value(
      "${app.cors-origins:http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174}")
      String origins)
  throws Exception {
    CorsConfiguration cors = new CorsConfiguration();
    cors.setAllowedOrigins(Arrays.asList(origins.split(",")));
    cors.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
    cors.setAllowedHeaders(List.of("Content-Type", "X-CSRF-TOKEN", "X-Workspace", "X-Actor"));
    cors.setAllowCredentials(true);
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/**", cors);
    http.cors(c -> c.configurationSource(source))
      .csrf(c -> c.csrfTokenRepository(new HttpSessionCsrfTokenRepository()))
      .securityContext(c -> c.securityContextRepository(contexts))
      .authorizeHttpRequests(
        a ->
        a.requestMatchers(
        "/api/auth/csrf",
        "/api/guest/board",
        "/api/auth/register",
        "/api/auth/login",
        "/api/auth/setup",
        "/api/invitations/*/preview",
        "/error")
          .permitAll()
          .anyRequest()
          .authenticated())
      .exceptionHandling(
        e ->
        e.authenticationEntryPoint(
        (req, res, ex) -> {
          res.setStatus(401);
          res.setContentType("application/json;charset=UTF-8");
          res.getWriter().write("{\"message\":\"请先登录\"}");
        }
    )
          .accessDeniedHandler(
        (req, res, ex) -> {
          res.setStatus(403);
          res.setContentType("application/json;charset=UTF-8");
          res.getWriter().write("{\"message\":\"没有操作权限或安全令牌已过期，请刷新页面\"}");
        }
    ))
      .formLogin(f -> f.disable())
      .httpBasic(b -> b.disable())
      .logout(l -> l.disable());
    return http.build();
  }
  @Bean
  ApplicationRunner initializeWorkspace(WorkspaceRepository workspaces) {
    return args -> {
      if (!workspaces.existsById(1L))
        workspaces.saveAndFlush(new com.videoworkflow.entity.WorkspaceLock());
    };
  }
}
