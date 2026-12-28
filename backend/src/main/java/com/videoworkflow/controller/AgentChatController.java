package com.videoworkflow.controller;

import com.videoworkflow.service.AgentChatService;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

/** 个人 Agent 对话记录：空间解析、隔离与校验都在 AgentChatService。 */
@RestController
@RequestMapping("/api/me/agent-chats")
public class AgentChatController {
  private final AgentChatService service;

  public AgentChatController(AgentChatService service) {
    this.service = service;
  }

  @GetMapping
  public List<AgentChatService.Saved> list() {
    return service.list();
  }

  @PutMapping("/{id}")
  public AgentChatService.Saved save(@PathVariable String id,
      @RequestBody AgentChatService.Input input) {
    return service.save(id, input);
  }

  @DeleteMapping("/{id}")
  public Map<String, Boolean> remove(@PathVariable String id) {
    return service.remove(id);
  }
}
