package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import javax.xml.parsers.DocumentBuilderFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * Server-side web search for the agent. Provider endpoints are fixed here;
 * the browser can only send a query, never an arbitrary URL. API keys stay in
 * backend configuration and are never returned to clients.
 */
@Component
final class SearchGateway {
  record Result(String title, String url, String snippet) {}
  record Reply(String provider, List<Result> results) {}

  private static final String USER_AGENT = "FrameStudio-Huijing/0.6.0";
  private static final int MAX_RESPONSE_BYTES = 1_048_576;

  private final ObjectMapper json;
  private final String provider;
  private final String apiKey;
  private final String bingEndpoint;
  private final HttpClient http = HttpClient.newBuilder()
      .connectTimeout(Duration.ofSeconds(6))
      .followRedirects(HttpClient.Redirect.NEVER)
      .build();

  SearchGateway(
      ObjectMapper json,
      @Value("${app.search.provider:bing}") String provider,
      @Value("${app.search.api-key:}") String apiKey,
      @Value("${app.search.bing-endpoint:https://www.bing.com/search}") String bingEndpoint) {
    this.json = json;
    this.provider = provider == null || provider.isBlank() ? "bing" : provider.strip().toLowerCase(Locale.ROOT);
    this.apiKey = apiKey == null ? "" : apiKey.strip();
    String endpoint = bingEndpoint == null ? "" : bingEndpoint.strip().replaceAll("/+$", "");
    this.bingEndpoint = endpoint.isEmpty() ? "https://www.bing.com/search" : endpoint;
  }

  String providerName() {
    return provider;
  }

  Reply search(String query, int count) {
    return switch (provider) {
      case "bing" -> new Reply("bing", bing(query, count));
      case "brave" -> {
        requireKey("Brave");
        yield new Reply("brave", brave(query, count));
      }
      case "tavily" -> {
        requireKey("Tavily");
        yield new Reply("tavily", tavily(query, count));
      }
      case "serper" -> {
        requireKey("Serper");
        yield new Reply("serper", serper(query, count));
      }
      default -> throw new ResponseStatusException(
          HttpStatus.SERVICE_UNAVAILABLE, "网络搜索服务配置无效，请检查后端 app.search.provider");
    };
  }

  private void requireKey(String name) {
    if (apiKey.isBlank())
      throw new ResponseStatusException(
          HttpStatus.SERVICE_UNAVAILABLE,
          "网络搜索服务尚未配置，请在后端设置 app.search.api-key（当前提供方：" + name + "），或将 app.search.provider 设为 bing");
  }

  static String encode(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
  }

  static String bingUrl(String endpoint, String query, int count) {
    return endpoint + "?format=rss&count=" + count + "&q=" + encode(query);
  }

  static String braveUrl(String query, int count) {
    return "https://api.search.brave.com/res/v1/web/search?q=" + encode(query) + "&count=" + count;
  }

  private List<Result> bing(String query, int count) {
    try {
      HttpRequest request = HttpRequest.newBuilder(URI.create(bingUrl(bingEndpoint, query, count)))
          .timeout(Duration.ofSeconds(15))
          .header("Accept", "application/rss+xml, application/xml, text/xml")
          .header("User-Agent", USER_AGENT)
          .GET().build();
      HttpResponse<InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream body = response.body()) {
        if (response.statusCode() < 200 || response.statusCode() >= 300)
          throw upstreamFailure(response.statusCode());
        return parseBing(readLimited(body, MAX_RESPONSE_BYTES), count);
      }
    } catch (ResponseStatusException e) {
      throw e;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "请求已中断");
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "网络搜索服务暂时不可用，请稍后再试");
    }
  }

  private List<Result> brave(String query, int count) {
    try {
      HttpRequest request = HttpRequest.newBuilder(URI.create(braveUrl(query, count)))
          .timeout(Duration.ofSeconds(15))
          .header("Accept", "application/json")
          .header("User-Agent", USER_AGENT)
          .header("X-Subscription-Token", apiKey)
          .GET().build();
      HttpResponse<InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream body = response.body()) {
        if (response.statusCode() < 200 || response.statusCode() >= 300)
          throw upstreamFailure(response.statusCode());
        return parseBrave(json, readLimited(body, MAX_RESPONSE_BYTES), count);
      }
    } catch (ResponseStatusException e) {
      throw e;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "请求已中断");
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "网络搜索服务暂时不可用，请稍后再试");
    }
  }

  private List<Result> tavily(String query, int count) {
    return postJson(
        "https://api.tavily.com/search",
        Map.of(),
        Map.of("api_key", apiKey, "query", query, "max_results", count, "search_depth", "basic"),
        (raw) -> parseTavily(json, raw, count));
  }

  private List<Result> serper(String query, int count) {
    return postJson(
        "https://google.serper.dev/search",
        Map.of("X-API-KEY", apiKey),
        Map.of("q", query, "num", count),
        (raw) -> parseSerper(json, raw, count));
  }

  private interface Parser {
    List<Result> parse(String raw) throws IOException;
  }

  private List<Result> postJson(
      String url, Map<String, String> headers, Map<String, Object> payload, Parser parser) {
    try {
      HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
          .timeout(Duration.ofSeconds(15))
          .header("Accept", "application/json")
          .header("Content-Type", "application/json")
          .header("User-Agent", USER_AGENT);
      headers.forEach(builder::header);
      HttpRequest request = builder
          .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(payload), StandardCharsets.UTF_8))
          .build();
      HttpResponse<InputStream> response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream body = response.body()) {
        if (response.statusCode() < 200 || response.statusCode() >= 300)
          throw upstreamFailure(response.statusCode());
        return parser.parse(readLimited(body, MAX_RESPONSE_BYTES));
      }
    } catch (ResponseStatusException e) {
      throw e;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "请求已中断");
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "网络搜索服务暂时不可用，请稍后再试");
    }
  }

  private ResponseStatusException upstreamFailure(int code) {
    if (code == 429 || code == 432 || code == 433)
      return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "网络搜索请求过于频繁，请稍后再试");
    if (code == 401 || code == 403)
      return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "网络搜索服务认证失败，请检查后端搜索配置");
    return new ResponseStatusException(HttpStatus.BAD_GATEWAY, "网络搜索服务暂时不可用，请稍后再试");
  }

  private static String readLimited(InputStream stream, int limit) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[8192];
    int total = 0, read;
    while (total < limit && (read = stream.read(buffer, 0, Math.min(buffer.length, limit - total))) != -1) {
      out.write(buffer, 0, read);
      total += read;
    }
    return out.toString(StandardCharsets.UTF_8);
  }

  static List<Result> parseBing(String xml, int count) {
    try {
      DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
      factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
      factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
      factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
      factory.setXIncludeAware(false);
      factory.setExpandEntityReferences(false);
      factory.setNamespaceAware(false);
      Document document = factory.newDocumentBuilder()
          .parse(new ByteArrayInputStream(xml.getBytes(StandardCharsets.UTF_8)));
      NodeList items = document.getElementsByTagName("item");
      List<Result> results = new ArrayList<>();
      for (int i = 0; i < items.getLength() && results.size() < count; i++) {
        Node node = items.item(i);
        if (!(node instanceof Element item)) continue;
        String title = childText(item, "title");
        String link = childText(item, "link");
        String description = childText(item, "description");
        add(results, title, link, description, count);
      }
      return List.copyOf(results);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "网络搜索结果解析失败");
    }
  }

  private static String childText(Element parent, String tag) {
    NodeList children = parent.getChildNodes();
    for (int i = 0; i < children.getLength(); i++) {
      Node child = children.item(i);
      if (child instanceof Element element && tag.equals(element.getTagName()))
        return element.getTextContent() == null ? "" : element.getTextContent();
    }
    return "";
  }

  static List<Result> parseBrave(ObjectMapper json, String raw, int count) throws IOException {
    JsonNode data = json.readTree(raw);
    List<Result> results = new ArrayList<>();
    for (JsonNode item : data.path("web").path("results")) {
      add(results,
          item.path("title").asText(""),
          item.path("url").asText(""),
          item.path("description").asText(""),
          count);
      if (results.size() >= count) break;
    }
    return List.copyOf(results);
  }

  static List<Result> parseTavily(ObjectMapper json, String raw, int count) throws IOException {
    JsonNode data = json.readTree(raw);
    List<Result> results = new ArrayList<>();
    for (JsonNode item : data.path("results")) {
      add(results,
          item.path("title").asText(""),
          item.path("url").asText(""),
          item.path("content").asText(""),
          count);
      if (results.size() >= count) break;
    }
    return List.copyOf(results);
  }

  static List<Result> parseSerper(ObjectMapper json, String raw, int count) throws IOException {
    JsonNode data = json.readTree(raw);
    List<Result> results = new ArrayList<>();
    for (JsonNode item : data.path("organic")) {
      add(results,
          item.path("title").asText(""),
          item.path("link").asText(""),
          item.path("snippet").asText(""),
          count);
      if (results.size() >= count) break;
    }
    return List.copyOf(results);
  }

  private static void add(List<Result> results, String title, String url, String snippet, int count) {
    if (results.size() >= count) return;
    String cleanUrl = trim(url, 2000);
    if (!cleanUrl.matches("(?i)^https?://[^\\s]+")) return;
    String cleanTitle = clip(cleanSnippet(title), 200);
    if (cleanTitle.isEmpty()) {
      try {
        cleanTitle = URI.create(cleanUrl).getHost();
      } catch (Exception ignored) {
        cleanTitle = cleanUrl;
      }
    }
    if (cleanTitle == null || cleanTitle.isBlank()) return;
    Set<String> seen = new LinkedHashSet<>();
    for (Result existing : results) seen.add(existing.url());
    if (seen.contains(cleanUrl)) return;
    results.add(new Result(cleanTitle, cleanUrl, clip(cleanSnippet(snippet), 400)));
  }

  static String cleanSnippet(String raw) {
    if (raw == null) return "";
    String value = raw.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ");
    value = value.replaceAll("(?s)<[^>]*>", "");
    value = value
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'");
    return value.replaceAll("\\s+", " ").strip();
  }

  private static String trim(String value, int max) {
    String clean = value == null ? "" : value.strip();
    return clean.length() > max ? clean.substring(0, max) : clean;
  }

  private static String clip(String value, int max) {
    if (value == null) return "";
    String clean = value.strip();
    return clean.length() > max ? clean.substring(0, max) + "…" : clean;
  }
}
