package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@Component
public class StudioModels {
  public record Choice(String id, String model, boolean available) {}
  private final boolean enabled;
  private final ObjectMapper json;
  private final Path keyPath = Path.of(System.getProperty("user.home"), ".config", "frame-studio", "gemini.key");
  private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8))
      .followRedirects(HttpClient.Redirect.NEVER).proxy(HttpClient.Builder.NO_PROXY).build();
  private static final String LOCAL = "qwen3:4b";
  private static final String CLOUD = "gemini-3.1-flash-lite";
  private static final URI OLLAMA = URI.create("http://127.0.0.1:11434/api/chat");
  private static final URI GOOGLE = URI.create("https://generativelanguage.googleapis.com/v1beta/models/"
      + CLOUD + ":generateContent");

  public StudioModels(ObjectMapper json, @Value("${app.ai.dual:false}") boolean enabled) {
    this.enabled = enabled;
    this.json = json;
  }

  private String key() {
    return enabled ? serverKey() : "";
  }

  String serverKey() {
    try {
      if (Files.isRegularFile(keyPath, LinkOption.NOFOLLOW_LINKS) && Files.size(keyPath)<512)
        return Files.readString(keyPath).strip();
    } catch (IOException ignored) { }
    return "";
  }

  public boolean enabled() { return enabled; }

  public List<Choice> choices(boolean manager) {
    if (!enabled) return List.of();
    return List.of(new Choice("ollama", LOCAL, true),
        new Choice("gemini", CLOUD, manager && !key().isBlank()));
  }

  public Choice select(String id, boolean manager) {
    String selected = id == null || id.isBlank() ? "ollama" : id;
    return choices(manager).stream().filter(c -> c.id().equals(selected) && c.available())
        .findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
            "所选模型不可用，请检查管理员权限及密钥后刷新"));
  }

  private ObjectNode schema() {
    ObjectNode text = json.createObjectNode().put("type","string");
    ObjectNode shot = object("id","visual","framing","spoken","subtitle","order","durationSeconds");
    ObjectNode fields = (ObjectNode) shot.get("properties");
    for (String numeric : List.of("order","durationSeconds"))
      fields.putObject(numeric).put("type","integer").put("minimum",1);
    ObjectNode need = object("description","status");
    ((ObjectNode)need.at("/properties/status")).putArray("enum").add("TO_SHOOT").add("TO_SOURCE");
    ObjectNode plan = object("titles","positioning","hook","advice","script","shots","assetNeeds","productionAdvice");
    ObjectNode properties = (ObjectNode) plan.get("properties");
    properties.set("titles",array(text,3));
    properties.set("shots",array(shot,40));
    properties.set("assetNeeds",array(need,12));
    return plan;
  }

  private ObjectNode array(JsonNode item, int max) {
    return json.createObjectNode().put("type","array").put("minItems",1).put("maxItems",max).set("items",item);
  }

  private ObjectNode object(String... names) {
    ObjectNode node = json.createObjectNode().put("type","object");
    ObjectNode fields = node.putObject("properties");
    var required = node.putArray("required");
    for (String name : names) {
      fields.putObject(name).put("type","string");
      required.add(name);
    }
    return node;
  }

  public String generate(Choice choice, String system, String input) throws Exception {
    boolean local = "ollama".equals(choice.id());
    String rules = system + "使用简体中文。主题必须具体反映在脚本、画面、字幕中。给3个标题。"
        + "初稿优先5个镜头，id 用 s1、s2 等。各镜头时长之和等于要求时长。简洁，避免重复。";
    HttpRequest.Builder request = HttpRequest.newBuilder(local ? OLLAMA : GOOGLE)
        .header("Content-Type","application/json").timeout(Duration.ofSeconds(180));
    Map<String,Object> body;
    if (local) {
      body = Map.of("model", choice.model(), "stream", false, "think", false, "format", schema(),
          "options", Map.of("temperature",0.35,"num_ctx",8192,"num_predict",4096),
          "messages", List.of(Map.of("role","system","content",rules),Map.of("role","user","content",input)));
    } else {
      String token = key();
      if (token.isBlank()) throw new ProviderFailure("缺少 Gemini 密钥",false);
      request.header("x-goog-api-key",token);
      body = Map.of("systemInstruction", Map.of("parts",List.of(Map.of("text",rules))),
          "contents",List.of(Map.of("role","user","parts",List.of(Map.of("text",input)))),
          "generationConfig",Map.of("responseMimeType","application/json","responseJsonSchema",schema()));
    }
    try {
      var response = client.send(request.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),
          info -> new LimitedBodySubscriber());
      if (response.statusCode()==429) throw new ProviderFailure("模型额度或速率受限，请稍后再试",false);
      if (response.statusCode()!=200) throw new ProviderFailure(
          choice.id()+" 请求失败 HTTP "+response.statusCode()+(local?"，请检查本地模型":"，请检查密钥、区域和模型权限"),false);
      var result = json.readTree(response.body());
      String content = result.at(local?"/message/content":"/candidates/0/content/parts/0/text").asText("");
      if (content.isBlank()) throw new ProviderFailure("模型没有返回可用的方案",false);
      return content;
    } catch (IOException ex) {
      throw new ProviderFailure(local?"Ollama 连接失败或超时，请检查本地服务":"无法连接 Gemini，请检查网络",false);
    }
  }
}
