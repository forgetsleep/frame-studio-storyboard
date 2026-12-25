package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.*;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Component
public class StoryboardImages {
  public static final String MODEL = "gemini-3.1-flash-image";
  private static final URI ENDPOINT = URI.create(
      "https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent");
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8))
      .followRedirects(HttpClient.Redirect.NEVER).proxy(HttpClient.Builder.NO_PROXY).build();
  private final Semaphore slots = new Semaphore(1);
  private final Supplier<String> key;
  private final ObjectMapper json;
  private final URI endpoint;

  @Autowired
  public StoryboardImages(ObjectMapper json, StudioModels models, @Value("${app.ai.images:false}") boolean enabled) {
    this(json, ENDPOINT, enabled ? models::serverKey : () -> "");
  }

  StoryboardImages(ObjectMapper json, URI endpoint, Supplier<String> key) {
    this.json = json;
    this.endpoint = endpoint;
    this.key = key;
  }

  public record Input(String model, Payload payload, boolean confirmed) {}
  public record Payload(String prompt, String ratio, int count, List<String> references,
                        String image, String edit, String negative, List<Double> area, String continuity, List<Double> outline,
                        Double strength, boolean preserveLayout, String framing, String angle) {
    public Payload(String prompt,String ratio,int count,List<String> references,String image,String edit,String negative) {
      this(prompt,ratio,count,references,image,edit,negative,null,null,null,null,false,null,null);
    }
  }

  public boolean enabled() { return !key.get().isBlank(); }

  private static ResponseStatusException invalid() {
    return new ResponseStatusException(BAD_REQUEST, "请检查提示词、图片格式和尺寸，每次仅支持一张输出");
  }

  private static String aspect(String ratio) {
    if (ratio == null || ratio.isBlank()) return "16:9";
    if (!ratio.matches("[1-9][0-9]{0,4}:[1-9][0-9]{0,4}")) throw invalid();
    var parts = ratio.split(":");
    double value = Double.parseDouble(parts[0]) / Double.parseDouble(parts[1]);
    return List.of("16:9","9:16","1:1","3:4","4:3","2:3","3:2","4:5","5:4","21:9").stream()
        .min(Comparator.comparingDouble(item -> {
          var pair = item.split(":");
          return Math.abs(Double.parseDouble(pair[0])/Double.parseDouble(pair[1]) - value);
        })).orElseThrow();
  }

  private static void picture(ObjectNode part, String url) {
    if (url == null || url.length() > 10_000_000) throw invalid();
    int comma = url.indexOf(',');
    if (comma<0 || comma>30 || !url.substring(0,comma).matches("data:image/(png|jpeg|webp);base64"))
      throw invalid();
    String data = url.substring(comma+1);
    if (data.isEmpty()) throw invalid();
    try { Base64.getDecoder().decode(data); }
    catch (IllegalArgumentException e) { throw invalid(); }
    part.putObject("inlineData").put("mimeType",url.substring(5,comma-7)).put("data",data);
  }

  private ObjectNode body(Payload p, boolean edit) {
    if (p == null || p.count != 1 || p.prompt == null || p.prompt.isBlank()) throw invalid();
    String prompt = p.prompt + "\n" + Objects.toString(p.edit,"") + "\n避免：" + Objects.toString(p.negative,"");
    if (prompt.length()>16000 || edit != (p.image != null)) throw invalid();
    var root = json.createObjectNode();
    var parts = root.putArray("contents").addObject().putArray("parts");
    if (edit) picture(parts.addObject(),p.image);
    if (p.references!=null) {
      if (p.references.size()>3) throw invalid();
      for (var ref:p.references) picture(parts.addObject(),ref);
    }
    parts.addObject().put("text",prompt);
    var config = root.putObject("generationConfig");
    config.putArray("responseModalities").add("IMAGE");
    config.putObject("imageConfig").put("aspectRatio",aspect(p.ratio));
    return root;
  }

  public void checkModel(String token) {
    if (token == null || !token.matches("[A-Za-z0-9_.-]{20,256}"))
      throw new ResponseStatusException(BAD_REQUEST,"请检查绘图密钥格式");
    var url = URI.create(endpoint.toString().replace(":generateContent",""));
    var request = HttpRequest.newBuilder(url).timeout(Duration.ofSeconds(12))
        .header("x-goog-api-key",token).GET().build();
    try {
      var response = http.send(request, info -> new LimitedBodySubscriber(100000));
      if (response.statusCode()!=200 || !("models/"+MODEL).equals(json.readTree(response.body()).path("name").asText()))
        throw new ResponseStatusException(BAD_GATEWAY,"无法读取绘图模型，请检查密钥和模型权限");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(SERVICE_UNAVAILABLE,"检测已中断");
    } catch (IOException e) {
      throw new ResponseStatusException(BAD_GATEWAY,"无法连接 Google 绘图服务");
    }
  }

  public String render(Input input, boolean edit) {
    return render(input,edit,null);
  }

  public String render(Input input, boolean edit, String sessionKey) {
    if (input == null || !input.confirmed || !MODEL.equals(input.model)) throw invalid();
    String token = sessionKey == null ? key.get() : sessionKey;
    if (token.isBlank()) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"管理员尚未启用绘图服务");
    if (!slots.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS,"已有画面正在生成，请稍后再试");
    try {
      var request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(75))
          .header("Content-Type","application/json").header("x-goog-api-key",token)
          .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body(input.payload,edit)))).build();
      var response = http.send(request, info -> new LimitedBodySubscriber(16_000_000));
      if (response.statusCode()==429) {
        String detail = new String(response.body(),java.nio.charset.StandardCharsets.UTF_8);
        boolean noFreeQuota = detail.contains("free_tier") && detail.contains("limit: 0,");
        throw new ResponseStatusException(TOO_MANY_REQUESTS, noFreeQuota
            ? "当前 Google 项目免费生图额度为 0，请在 AI Studio 核对计费项目或更换有额度的密钥"
            : "绘图额度或频率受限，请检查配额");
      }
      if (response.statusCode()!=200)
        throw new ResponseStatusException(BAD_GATEWAY,"绘图服务拒绝请求，请检查模型权限和计费设置");
      var result = json.readTree(response.body());
      if (result!=null) for (var part:result.at("/candidates/0/content/parts")) {
        if (part.path("thought").asBoolean()) continue;
        var image = part.path("inlineData");
        String mime = image.path("mimeType").asText("");
        String data = image.path("data").asText("");
        if (!mime.matches("image/(png|jpeg|webp)") || data.isEmpty()) continue;
        Base64.getDecoder().decode(data);
        return "data:"+mime+";base64,"+data;
      }
      throw new ResponseStatusException(BAD_GATEWAY,"没有收到图片，请调整画面描述");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(SERVICE_UNAVAILABLE,"绘图请求已中断");
    } catch (IOException | IllegalArgumentException e) {
      throw new ResponseStatusException(BAD_GATEWAY,"未能取得画面，请先检查请求记录再重试");
    } finally {
      slots.release();
    }
  }
}
