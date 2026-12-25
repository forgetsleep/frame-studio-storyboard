package com.videoworkflow.controller;

import com.fasterxml.jackson.databind.*;
import com.videoworkflow.provider.*;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.Map;
import java.util.List;
import java.util.concurrent.Semaphore;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/frame/assistant")
public class StudioChatController {
  private final AccountModels models;

  private final ObjectMapper json;
  private final Semaphore slots = new Semaphore(2);

  public StudioChatController(AccountModels models, ObjectMapper json) {
    this.models = models;

    this.json = json;
  }

  @GetMapping
  public Map<String,Object> model() {
    var ai=models.current();
    return Map.of("provider",ai.name(),"model",ai.model(),"ready",ai.configured());
  }

  @PostMapping("/tools")
  public JsonNode tools(@RequestBody JsonNode input) {
    var ai=models.current();
    String task=input.path("task").asText();
    String payload=input.toString();
    if(payload.length()>24000 || task.isBlank())throw new ResponseStatusException(BAD_REQUEST,"创作内容过长或任务为空");
    if(!slots.tryAcquire())throw new ResponseStatusException(TOO_MANY_REQUESTS,"模型忙，请稍后重试");
    try {
      var shape = input.has("fields") ? Map.of("type","object","required",List.of("values"),
        "properties",Map.of("values",Map.of("type","array","items",Map.of("type","string")))) : Map.of("type","object");
      return json.readTree(ai.structured("按任务要求完成短视频创作。请只返回符合 format 或 instruction 约定的 JSON 对象，不要代码围栏。",payload,shape));
    } catch (ProviderFailure e) {
      throw new ResponseStatusException(BAD_GATEWAY,e.getMessage());
    } catch(Exception e) {
      throw new ResponseStatusException(BAD_GATEWAY,"模型未返回有效的创作内容");
    } finally { slots.release(); }
  }

  public record Prompt(@NotBlank @Size(max=500) String message,
      @NotBlank @Size(max=30) String platform, @Min(2) @Max(12) int count,
      @Min(2) @Max(600) int seconds, boolean muted,
      @NotNull @Size(max=10000) String context) {}

  private Map<String,Object> schema(int count) {
    var text = Map.of("type","string");
    var shot = Map.of("type","object","additionalProperties",false,
        "required",List.of("title","desc","voice","size","camera"),
        "properties",Map.of("title",text,"desc",text,"voice",text,"size",text,"camera",text));
    return Map.of("type","object","additionalProperties",false,"required",List.of("reply","shots"),
        "properties",Map.of("reply",text,"shots",Map.of("type","array","items",shot,
            "minItems",count,"maxItems",count)));
  }

  public record Rewrite(@NotBlank @Size(max=500) String instruction,
      @NotEmpty @Size(max=12) List<@Size(max=4000) String> fields) {}

  @PostMapping("/rewrite")
  public JsonNode rewrite(@Valid @RequestBody Rewrite input) {
    var ai=models.current();
    if (!slots.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS,"请稍后重试");
    try {
      int size = input.fields().size();
      var schema = Map.of("type","object","required",List.of("values"),"properties",
          Map.of("values",Map.of("type","array","minItems",size,"maxItems",size,"items",Map.of("type","string"))));
      var answer = json.readTree(ai.structured(
          "你是中文短视频编剧，按 instruction 改写 fields 的各项内容，原顺序和换行保持一致。仅返回 JSON 对象，values 为改写后的字符串数组。不要解释。",
          json.writeValueAsString(input),schema));
      var values = answer.path("values");
      if (!values.isArray() || values.size()!=size) throw new IllegalArgumentException();
      for(var value:values)
        if (!value.isTextual() || value.asText().isBlank() || value.asText().length()>4000)
          throw new IllegalArgumentException();
      return values;
    } catch(Exception e) {
      throw new ResponseStatusException(BAD_GATEWAY,"模型没有返回可应用的修改，请检查配置或缩短输入");
    } finally {
      slots.release();
    }
  }

  @PostMapping
  public JsonNode create(@Valid @RequestBody Prompt input) {
    var ai=models.current();
    if (input.seconds() < input.count()) throw new ResponseStatusException(BAD_REQUEST,"每镜至少 1 秒");
    if (!ai.configured()) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"请先配置后端文本模型");
    if (!slots.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS,"模型忙，请稍后重试");
    try {
      String instruction = """
          你是绘镜的中文短片导演。结合历史、原提纲与最新要求，给出简短具体的中文回复和完整新版分镜。
          只修改用户指定的部分。按平台与时长设计可实际拍摄的动作，不要重复镜头。
          只输出 JSON 对象，reply 用一两句说明本片具体的创作思路或修改点，shots 为镜头数组。
          每镜有 title 镜头标题、desc 具体画面和动作、voice 可直接朗读的一句口语文案、size 景别、camera 运镜。禁止填入字段名或占位词。
          所有字段均为字符串。muted 为 true 时所有 voice 为空。shots 必须恰好有 %d 项。
          """.formatted(input.count());
      JsonNode result = json.readTree(ai.structured(instruction,json.writeValueAsString(input),schema(input.count())));
      if (result == null || !result.path("reply").isTextual() || result.path("reply").asText("").isBlank() || result.path("reply").asText().length()>1200 ||
          !result.path("shots").isArray() || result.path("shots").size()!=input.count())
        throw new IllegalArgumentException();
      for (var shot : result.path("shots")) {
        for (String key : new String[]{"title","desc","size","camera","voice"}) {
          if (!shot.path(key).isTextual() || shot.path(key).asText().length()>500 ||
              (!key.equals("voice") && shot.path(key).asText().isBlank()))
            throw new IllegalArgumentException();
        }
      }
      return result;
    } catch (ProviderFailure e) {
      throw new ResponseStatusException(BAD_GATEWAY,e.getMessage());
    } catch (Exception e) {
      throw new ResponseStatusException(BAD_GATEWAY,"模型不可用或分镜格式不完整，请重试。原稿已保留");
    } finally {
      slots.release();
    }
  }
}
