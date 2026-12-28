package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.videoworkflow.entity.Account;
import com.videoworkflow.service.AuthService;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentMatchers;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/**
 * Batch 1 (collaborator pick list §2.1): ChatGateway + ConnectionVault + ChatConnections,
 * with P1 shared-key opt-in and P2 unified redaction.
 */
class ChatConnectionsBatch1Test {
  @TempDir Path dir;
  private final ObjectMapper json = new ObjectMapper();
  private final AuthService auth = mock(AuthService.class);
  private ConnectionVault vault;
  private ChatGateway gateway;
  private Account alice;
  private Account bob;

  @BeforeEach void setup() {
    vault = new ConnectionVault(json, dir.resolve("vault").toString(), "",
        dir.resolve("master.key").toString());
    gateway = new ChatGateway(json);
    alice = account();
    bob = account();
    when(auth.current()).thenReturn(alice);
  }

  private Account account() {
    var account = new Account();
    account.id = UUID.randomUUID().toString();
    return account;
  }

  private ChatConnections controller(boolean sharedEnabled, String serverKey) {
    return new ChatConnections(auth, vault, gateway, json,
        "https://api.deepseek.com/v1", "openai", "https://api.deepseek.com/v1",
        "deepseek-chat", serverKey, sharedEnabled);
  }

  private ChatConnections.Input personalInput(String key) {
    return new ChatConnections.Input("我的连接", "openai", "https://api.deepseek.com/v1",
        "deepseek-chat", List.of("deepseek-chat"), key);
  }

  @SuppressWarnings("unchecked")
  private List<ChatConnections.View> views(ChatConnections controller) {
    return (List<ChatConnections.View>) controller.list().get("connections");
  }

  private ConnectionVault.Connection connection(String key) {
    return new ConnectionVault.Connection("c1", "t", "openai",
        "https://api.deepseek.com/v1", List.of("deepseek-chat"), key);
  }

  private ChatGateway.TurnRequest turnRequest() {
    return new ChatGateway.TurnRequest("",
        List.of(new ChatGateway.ChatMessage("user", "hi", null, null, null)),
        List.of(), 1024, null);
  }

  @Test void vaultRoundTripAndKeyNeverLeavesServer() throws Exception {
    var controller = controller(false, "");
    var view = controller.create(personalInput("sk-personal-secret-123"));
    assertFalse(view.shared());
    assertTrue(view.quotaNote().contains("个人额度"));
    assertFalse(view.toString().contains("sk-personal-secret-123"));
    assertFalse(json.writeValueAsString(controller.list()).contains("sk-personal-secret-123"));

    Path file = dir.resolve("vault").resolve(alice.id + ".vault");
    assertTrue(Files.exists(file));
    assertFalse(new String(Files.readAllBytes(file), StandardCharsets.ISO_8859_1)
        .contains("sk-personal-secret-123"));

    var reopened = new ConnectionVault(json, dir.resolve("vault").toString(), "",
        dir.resolve("master.key").toString());
    var stored = reopened.read(alice.id);
    assertEquals(1, stored.size());
    assertEquals("sk-personal-secret-123", stored.get(0).key());
    assertEquals(List.of("deepseek-chat"), stored.get(0).models());
    assertFalse(stored.get(0).toString().contains("sk-personal-secret-123"));
  }

  @Test void sharedDisabledByDefaultEvenWithServerKey() {
    // P1: FRAME_CHAT_API_KEY configured but FRAME_CHAT_SHARED_ENABLED off (the default):
    // the shared connection is absent from the list and indistinguishable from nonexistent.
    var controller = controller(false, "sk-server-secret-456");
    assertEquals(Boolean.FALSE, controller.list().get("sharedEnabled"));
    assertTrue(views(controller).stream().noneMatch(v -> v.shared() || v.id().equals("server")));

    var chat = assertThrows(ResponseStatusException.class,
        () -> controller.chat("server", new ChatConnections.Message("hi", null, null)));
    assertEquals(HttpStatus.NOT_FOUND, chat.getStatusCode());
    var test = assertThrows(ResponseStatusException.class, () -> controller.test("server"));
    assertEquals(HttpStatus.NOT_FOUND, test.getStatusCode());
    var agent = assertThrows(ResponseStatusException.class, () -> controller.agent("server",
        new ChatConnections.AgentInput(null, null, "",
            List.of(new ChatGateway.ChatMessage("user", "hi", null, null, null)),
            List.of(), null, null)));
    assertEquals(HttpStatus.NOT_FOUND, agent.getStatusCode());
    assertEquals("", controller.visionConfig().get("model"));
    var vision = assertThrows(ResponseStatusException.class,
        () -> controller.vision(new ChatConnections.VisionInput("x", List.of("/9j/abc"), true)));
    assertEquals(HttpStatus.SERVICE_UNAVAILABLE, vision.getStatusCode());
  }

  @Test void sharedEnabledMarksSharedAndQuotaOwner() throws Exception {
    var controller = controller(true, "sk-server-secret-456");
    controller.create(personalInput("sk-personal-secret-123"));
    assertEquals(Boolean.TRUE, controller.list().get("sharedEnabled"));
    var listed = views(controller);
    assertEquals(2, listed.size());
    var shared = listed.stream().filter(ChatConnections.View::shared).findFirst().orElseThrow();
    assertEquals("server", shared.id());
    assertTrue(shared.quotaNote().contains("服务端共享额度"));
    var personal = listed.stream().filter(v -> !v.shared()).findFirst().orElseThrow();
    assertTrue(personal.quotaNote().contains("个人额度"));
    assertFalse(json.writeValueAsString(controller.list()).contains("sk-server-secret-456"));

    // Opt-in without a key still yields no shared connection.
    var noKey = controller(true, "");
    assertEquals(Boolean.FALSE, noKey.list().get("sharedEnabled"));
    assertTrue(views(noKey).stream().noneMatch(ChatConnections.View::shared));
  }

  @Test void personalCrudIsolatedPerAccount() {
    var controller = controller(false, "");
    var mine = controller.create(personalInput("sk-alice-secret-789"));

    when(auth.current()).thenReturn(bob);
    assertTrue(views(controller).isEmpty());
    assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
        () -> controller.edit(mine.id(),
            new ChatConnections.Edit("改名", List.of("deepseek-chat")))).getStatusCode());
    assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
        () -> controller.remove(mine.id())).getStatusCode());
    assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
        () -> controller.chat(mine.id(),
            new ChatConnections.Message("hi", null, null))).getStatusCode());
    assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
        () -> controller.connectionModels(mine.id())).getStatusCode());

    when(auth.current()).thenReturn(alice);
    var edited = controller.edit(mine.id(),
        new ChatConnections.Edit("新名字", List.of("deepseek-chat", "deepseek-reasoner")));
    assertEquals("新名字", edited.name());
    assertEquals(2, edited.models().size());
    assertEquals(Boolean.TRUE, controller.remove(mine.id()).get("deleted"));
    assertTrue(views(controller).isEmpty());
  }

  @SuppressWarnings("unchecked")
  private ChatGateway gatewayReturning(int status, String body) throws Exception {
    var result = new ChatGateway(json);
    HttpClient client = mock(HttpClient.class);
    HttpResponse<byte[]> reply = mock(HttpResponse.class);
    when(reply.statusCode()).thenReturn(status);
    when(reply.body()).thenReturn(body.getBytes(StandardCharsets.UTF_8));
    when(client.send(any(HttpRequest.class),
        ArgumentMatchers.<HttpResponse.BodyHandler<byte[]>>any())).thenReturn(reply);
    ReflectionTestUtils.setField(result, "http", client);
    return result;
  }

  @Test void nonStreamUpstreamErrorRedacted() throws Exception {
    // P2: an upstream error body containing the key must not be echoed to the client.
    String key = "sk-upstream-secret-999";
    var unauthorized = gatewayReturning(401,
        "{\"error\":{\"message\":\"invalid key " + key + " raw-upstream-marker\"}}");
    var error = assertThrows(ResponseStatusException.class,
        () -> unauthorized.turn(connection(key), turnRequest(), null));
    assertFalse(error.getReason().contains(key));
    assertFalse(error.getReason().contains("raw-upstream-marker"));
    assertTrue(error.getReason().contains("拒绝认证"));

    var overflow = gatewayReturning(400,
        "context_length_exceeded for key " + key + " raw-upstream-marker");
    var overflowError = assertThrows(ResponseStatusException.class,
        () -> overflow.turn(connection(key), turnRequest(), null));
    assertFalse(overflowError.getReason().contains(key));
    assertFalse(overflowError.getReason().contains("raw-upstream-marker"));
    assertTrue(overflowError.getReason().contains("上下文限制"));

    var direct = ChatGateway.upstreamFailure(connection(key), 500, "boom " + key, true);
    assertFalse(direct.getReason().contains(key));
  }

  @Test void nonStreamReplyRedactedIncludingToolCalls() throws Exception {
    String key = "sk-echo-secret-111";
    String body = "{\"choices\":[{\"message\":{\"content\":\"your key is " + key + " ok\","
        + "\"tool_calls\":[{\"id\":\"call_1\",\"function\":{\"name\":\"lookup\","
        + "\"arguments\":\"{\\\"q\\\":\\\"" + key + "\\\"}\"}}]}}],"
        + "\"usage\":{\"prompt_tokens\":3,\"completion_tokens\":5}}";
    var reply = gatewayReturning(200, body).turn(connection(key), turnRequest(), null);
    assertFalse(reply.text().contains(key));
    assertTrue(reply.text().contains("[已隐藏]"));
    assertEquals(1, reply.toolCalls().size());
    assertFalse(String.valueOf(reply.toolCalls().get(0).arguments()).contains(key));
    assertTrue(String.valueOf(reply.toolCalls().get(0).arguments().get("q")).contains("[已隐藏]"));
  }

  @Test void chatSendRedacted() throws Exception {
    String key = "sk-chat-secret-222";
    String body = "{\"choices\":[{\"message\":{\"content\":\"echo " + key + "\"}}]}";
    String text = gatewayReturning(200, body).send(connection(key), "hi", false, null);
    assertFalse(text.contains(key));
    assertTrue(text.contains("[已隐藏]"));
  }

  @SuppressWarnings("unchecked")
  @Test void streamUpstreamErrorRedactedSameAsNonStream() throws Exception {
    String key = "sk-stream-secret-333";
    var result = new ChatGateway(json);
    HttpClient client = mock(HttpClient.class);
    HttpResponse<InputStream> reply = mock(HttpResponse.class);
    when(reply.statusCode()).thenReturn(429);
    when(reply.body()).thenReturn(new ByteArrayInputStream(
        ("rate limited " + key + " raw-upstream-marker").getBytes(StandardCharsets.UTF_8)));
    when(client.send(any(HttpRequest.class),
        ArgumentMatchers.<HttpResponse.BodyHandler<InputStream>>any())).thenReturn(reply);
    ReflectionTestUtils.setField(result, "http", client);

    var error = assertThrows(ResponseStatusException.class,
        () -> result.turnStream(connection(key), turnRequest(), null,
            new ChatGateway.StreamListener() {
              @Override public void thinking(String delta) {}
              @Override public void text(String delta) {}
            }));
    assertFalse(error.getReason().contains(key));
    assertFalse(error.getReason().contains("raw-upstream-marker"));
    assertTrue(error.getReason().contains("限流"));
  }
}
