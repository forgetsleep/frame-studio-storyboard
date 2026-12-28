package com.videoworkflow.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.entity.AgentChat;
import com.videoworkflow.entity.FrameWorkspace;
import com.videoworkflow.repository.AgentChatRepository;
import com.videoworkflow.repository.FrameWorkspaceRepository;
import com.videoworkflow.repository.WorkspaceMembers;
import com.videoworkflow.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/me/agent-chats")
public class AgentChatController {
  private static final int MAX_CHATS = 200;
  private static final int MAX_CONTENT = 5_000_000;
  private final AuthService auth;
  private final FrameWorkspaceRepository spaces;
  private final WorkspaceMembers members;
  private final AgentChatRepository chats;
  private final com.videoworkflow.repository.TableTasks tasks;
  private final ObjectMapper json;

  record Input(String title, JsonNode chat) {
    @Override
    public String toString() {
      return "Input[redacted]";
    }
  }

  record Saved(String id, String title, JsonNode chat, long updatedAt) {}

  AgentChatController(AuthService auth, FrameWorkspaceRepository spaces,
      WorkspaceMembers members, AgentChatRepository chats, ObjectMapper json, com.videoworkflow.repository.TableTasks tasks) {
    this.auth = auth;
    this.spaces = spaces;
    this.members = members;
    this.chats = chats;
    this.tasks = tasks;
    this.json = json;
  }

  private FrameWorkspace workspace(HttpServletRequest request) {
    var actor = auth.current();
    String id = request.getHeader("X-Workspace");
    if (id == null || id.isBlank()) id = request.getParameter("space");
    FrameWorkspace space = id == null || id.isBlank()
        ? spaces.findOneByOwnerId(actor.id)
        : spaces.findById(id).orElse(null);
    if (space == null)
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "未找到工作空间");
    boolean allowed = space.proprietor().id.equals(actor.id)
        || (space.team() && members.findByWorkspaceAndAccountId(space, actor.id) != null);
    if (!allowed)
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "无权访问此工作空间");
    return space;
  }

  private Saved saved(AgentChat row) {
    try {
      return new Saved(row.id, row.title, json.readTree(row.content), row.updatedAt);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "对话记录无法读取");
    }
  }

  private static void validId(String id) {
    if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}"))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "对话标识无效");
  }

  @GetMapping
  List<Saved> list(HttpServletRequest request) {
    var actor = auth.current();
    var space = workspace(request);
    return chats
        .findByAccountIdAndWorkspaceIdOrderByUpdatedAtDesc(actor.id, space.id)
        .stream()
        .limit(MAX_CHATS)
        .map(this::saved)
        .toList();
  }

  @PutMapping("/{id}")
  @Transactional
  Saved save(@PathVariable String id, @RequestBody Input input, HttpServletRequest request) {
    validId(id);
    var actor = auth.current();
    var space = workspace(request);
    JsonNode chat = input == null ? null : input.chat();
    if (chat == null || !chat.isObject())
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "对话内容格式不正确");
    String title = input.title() == null ? "" : input.title().strip();
    if (title.isEmpty()) title = chat.path("title").asText("").strip();
    if (title.isEmpty()) title = "新对话";
    if (title.length() > 200)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "对话标题过长");
    ObjectNode node = (ObjectNode) chat.deepCopy();
    long now = System.currentTimeMillis();
    node.put("id", id).put("title", title).put("updatedAt", now);
    String content;
    try {
      content = json.writeValueAsString(node);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "对话内容格式不正确");
    }
    if (content.length() > MAX_CONTENT)
      throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "对话记录过长，请新开对话继续创作");
    AgentChat row = chats.findById(id).orElse(null);
    if (row != null && (!row.accountId.equals(actor.id) || !row.workspaceId.equals(space.id)))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "对话记录不存在");
    if (row == null) {
      row = new AgentChat();
      row.id = id;
      row.accountId = actor.id;
      row.workspaceId = space.id;
    }
    row.title = title;
    row.content = content;
    row.updatedAt = now;
    chats.save(row);
    return saved(row);
  }

  @DeleteMapping("/{id}")
  @Transactional
  Map<String, Boolean> remove(@PathVariable String id, HttpServletRequest request) {
    validId(id);
    var actor = auth.current();
    var space = workspace(request);
    AgentChat row = chats.findById(id).orElse(null);
    if (row == null || !row.accountId.equals(actor.id) || !row.workspaceId.equals(space.id))
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "对话记录不存在");
    tasks.deleteByChatId(row.id);
    chats.delete(row);
    return Map.of("deleted", true);
  }
}
