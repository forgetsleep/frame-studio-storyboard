package com.videoworkflow.provider;

import com.videoworkflow.service.AuthService;
import java.util.List;
import java.util.concurrent.Semaphore;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/me/web-search")
class WebSearch {
  record Input(String query, Integer count) {}
  record Result(String title, String url, String snippet) {}
  record Reply(String provider, String query, List<Result> results) {}

  private final AuthService auth;
  private final SearchGateway gateway;
  private final Semaphore capacity = new Semaphore(4);

  WebSearch(AuthService auth, SearchGateway gateway) {
    this.auth = auth;
    this.gateway = gateway;
  }

  @PostMapping Reply search(@RequestBody(required = false) Input in) {
    auth.current();
    String query = in == null || in.query() == null ? "" : in.query().replaceAll("\\s+", " ").strip();
    if (query.isEmpty() || query.length() > 200)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "搜索关键词需为 1-200 字");
    int count = in.count() == null ? 5 : Math.max(1, Math.min(10, in.count()));
    if (!capacity.tryAcquire())
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "请求繁忙，请稍后再试");
    try {
      SearchGateway.Reply reply = gateway.search(query, count);
      List<Result> results = reply.results().stream().limit(count)
          .map(item -> new Result(item.title(), item.url(), item.snippet()))
          .toList();
      return new Reply(reply.provider(), query, results);
    } finally {
      capacity.release();
    }
  }
}
