package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class ConfiguredAiProvider implements AiProvider {
  private final ObjectMapper json;
  private final String provider;
  private final String model;
  private final String key;
  private final String httpsUrl;
  private final String localUrl;
  private final int timeout;
  private final HttpClient client;
  @org.springframework.beans.factory.annotation.Autowired
  public ConfiguredAiProvider(ObjectMapper json,
      @Value("${app.ai.provider:disabled}") String provider,
      @Value("${AI_MODEL:}") String model,
      @Value("${AI_API_KEY:}") String key,
      @Value("${AI_CHAT_URL:}") String httpsUrl,
      @Value("${app.ai.ollama-url:http://127.0.0.1:11434/api/chat}") String localUrl,
      @Value("${app.ai.timeout-seconds:60}") int timeout) {
    this(json, provider, model, key, httpsUrl, localUrl, timeout, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build());
  }
  ConfiguredAiProvider(ObjectMapper json, String provider, String model, String key, String httpsUrl, String localUrl, int timeout, HttpClient client) {
    this.client = client;
    this.json = json;
    this.provider = provider;
    this.model = model;
    this.key = key;
    this.httpsUrl = httpsUrl;
    this.localUrl = localUrl;
    this.timeout = Math.max(1, Math.min(timeout, 120));
  }
  @Override
  public boolean configured() {
    return !model.isBlank() && (provider.equals("ollama") && !localUrl.isBlank()
        || provider.equals("openai-compatible") && !key.isBlank() && !httpsUrl.isBlank());
  }

  @Override public String name() {
    return provider;
  }
  @Override public String model() {
    return model;
  }
  @Override public String generate(String system, String input) throws Exception {
    return structured(system, input, null);
  }
  @Override public String structured(String system, String input, Object schema) throws Exception {
    boolean local = provider.equals("ollama");
    if (!local && !provider.equals("openai-compatible"))
      throw new ProviderFailure("AI未配置；可继续手动创建方案", false);
    if (model.isBlank() || (!local && (key.isBlank() || httpsUrl.isBlank())))
      throw new ProviderFailure("AI配置不完整；请由管理员配置后端，或继续手动创建", false);
    URI uri;
    try {
      uri = URI.create(local?localUrl:httpsUrl);
      boolean valid = uri.getUserInfo() == null && uri.getFragment() == null && uri.getHost() != null;
      if (local)valid &= "http".equals(uri.getScheme()) && Set.of("127.0.0.1","localhost","[::1]").contains(uri.getHost());
      else valid &= "https".equals(uri.getScheme());
      if (!valid)
        throw new IllegalArgumentException();
    }
    catch (IllegalArgumentException e) {
      throw new ProviderFailure("AI后端地址不符合本地HTTP或外部HTTPS配置约束", false);
    }
    var body = new LinkedHashMap<String, Object>();
    body.put("model", model);
    body.put("messages", List.of(Map.of("role","system","content", system), Map.of("role","user","content", input)));
    if (local) {
      body.put("stream", false);
      body.put("format",schema == null ? "json" : schema);
      if (schema != null) body.put("think",false);
      if (schema != null) body.put("options", Map.of("num_ctx",8192,"temperature",0.4));
    }
    if (!local && schema != null) {
      body.put("response_format",Map.of("type","json_object"));
    }
    var builder = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(timeout)).header("Content-Type","application/json");
    if (!local)builder.header("Authorization","Bearer "+key);
    var request = builder.POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build();
    var pending = client.sendAsync(request, info->new LimitedBodySubscriber());
    try {
      var response = pending.get(timeout, java.util.concurrent.TimeUnit.SECONDS);
      if (response.statusCode() == 429)
        throw new ProviderFailure("AI限流或免费额度耗尽；请稍后重试，不会切换付费服务", true);
      if (response.statusCode()/100 != 2)
        throw new ProviderFailure("AI服务不可用或认证失败（HTTP "+response.statusCode()+"）", response.statusCode() >= 500);
      var bytes = response.body();
      if (bytes.length>262144)
        throw new ProviderFailure("AI响应超过大小限制", false);
      var data = json.readTree(bytes);
      String content = local?data.path("message").path("content").asText():data.path("choices").path(0).path("message").path("content").asText();
      if (content.isBlank() || content.length()>80000)
        throw new ProviderFailure("AI响应为空或超过限制", false);
      return content;
    } catch (java.util.concurrent.TimeoutException e) {
      pending.cancel(true);
      throw new ProviderFailure("AI调用超时；原方案保留，可手动继续", true);
    } catch (InterruptedException e) {
      pending.cancel(true);
      throw e;
    } catch (java.util.concurrent.ExecutionException e) {
      if (e.getCause() instanceof java.net.http.HttpTimeoutException)
        throw new ProviderFailure("AI调用超时；原方案保留，可手动继续", true);
      throw new ProviderFailure("AI连接失败或响应超过大小限制，请检查服务状态", true);
    } catch (java.io.IOException e) {
      throw new ProviderFailure("AI响应格式错误", false);
    }
  }
}
