package com.videoworkflow.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.entity.AgentChat;
import com.videoworkflow.entity.FrameWorkspace;
import com.videoworkflow.repository.AgentChatRepository;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/**
 * 个人 Agent 对话持久化。空间经 SpaceAccess 解析（无 X-Workspace 头回个人空间，
 * 非成员 403）；记录再按 account + workspace 双重隔离，他人或他空间的 id 一律 404，
 * 不泄露存在性。只写 agent_chats，不改共享项目、不递增工作空间 revision。
 */
@Service
@Transactional
public class AgentChatService {
  private static final int MAX_CONTENT = 5_000_000;
  private final SpaceAccess access;
  private final AuthService auth;
  private final AgentChatRepository chats;
  private final ObjectMapper json;

  AgentChatService(SpaceAccess access, AuthService auth, AgentChatRepository chats,
      ObjectMapper json) {
    this.access = access;
    this.auth = auth;
    this.chats = chats;
    this.json = json;
  }

  public record Input(String title, JsonNode chat) {
    @Override
    public String toString() {
      return "Input[redacted]";
    }
  }

  public record Saved(String id, String title, JsonNode chat, long updatedAt) {}

  private FrameWorkspace space() {
    var space = access.current();
    if (space == null) throw new ResponseStatusException(NOT_FOUND, "未找到个人工作空间");
    return space;
  }

  private static void validId(String id) {
    if (id == null || !id.matches("[A-Za-z0-9_-]{1,36}"))
      throw new ResponseStatusException(BAD_REQUEST, "对话标识无效");
  }

  private Saved saved(AgentChat row) {
    try {
      return new Saved(row.id, row.title, json.readTree(row.content), row.updatedAt);
    } catch (Exception e) {
      throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "对话记录无法读取");
    }
  }

  public List<Saved> list() {
    var space = space();
    String actor = auth.current().id;
    return chats.findTop200ByAccountIdAndWorkspaceIdOrderByUpdatedAtDesc(actor, space.id)
        .stream().map(this::saved).toList();
  }

  public Saved save(String id, Input input) {
    var space = space();
    validId(id);
    String actor = auth.current().id;
    JsonNode chat = input == null ? null : input.chat();
    if (chat == null || !chat.isObject())
      throw new ResponseStatusException(BAD_REQUEST, "对话内容格式不正确");
    String title = input.title() == null ? "" : input.title().strip();
    if (title.isEmpty()) title = chat.path("title").asText("").strip();
    if (title.isEmpty()) title = "新对话";
    if (title.length() > 200)
      throw new ResponseStatusException(BAD_REQUEST, "对话标题过长");
    // id/title/updatedAt 以服务端为准，覆写客户端同名字段后再落库与计量。
    ObjectNode node = (ObjectNode) chat.deepCopy();
    long now = System.currentTimeMillis();
    node.put("id", id).put("title", title).put("updatedAt", now);
    String content;
    try {
      content = json.writeValueAsString(node);
    } catch (Exception e) {
      throw new ResponseStatusException(BAD_REQUEST, "对话内容格式不正确");
    }
    if (content.length() > MAX_CONTENT)
      throw new ResponseStatusException(PAYLOAD_TOO_LARGE, "对话记录过长，请新开对话继续创作");
    AgentChat row = chats.findById(id).orElse(null);
    if (row != null && (!row.accountId.equals(actor) || !row.workspaceId.equals(space.id)))
      throw new ResponseStatusException(NOT_FOUND, "对话记录不存在");
    if (row == null) {
      row = new AgentChat();
      row.id = id;
      row.accountId = actor;
      row.workspaceId = space.id;
    }
    row.title = title;
    row.content = content;
    row.updatedAt = now;
    chats.save(row);
    return saved(row);
  }

  public Map<String, Boolean> remove(String id) {
    var space = space();
    validId(id);
    String actor = auth.current().id;
    AgentChat row = chats.findById(id).orElse(null);
    if (row == null || !row.accountId.equals(actor) || !row.workspaceId.equals(space.id))
      throw new ResponseStatusException(NOT_FOUND, "对话记录不存在");
    chats.delete(row);
    return Map.of("deleted", true);
  }
}
