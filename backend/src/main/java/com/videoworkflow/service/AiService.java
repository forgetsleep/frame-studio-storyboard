package com.videoworkflow.service;

import com.videoworkflow.provider.AiProvider;
import jakarta.validation.constraints.*;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Compatibility endpoint for existing script clients; new creation uses persisted asynchronous jobs. */
@Service
public class AiService {
  public record SuggestInput(@NotBlank @Size(max = 2000) String prompt) {
  }
  private final AccessService access;
  private final PipelineService pipeline;
  private final AiProvider provider;
  public AiService(AccessService access, PipelineService pipeline, AiProvider provider) {
    this.access = access;
    this.pipeline = pipeline;
    this.provider = provider;
  }
  public Map<String, String> suggest(String id, SuggestInput input) {
    var p = access.read(id);
    pipeline.requireMutable(p);
    try {
      return Map.of("content", provider.generate("请提供中文可编辑的短视频脚本草稿，不得声称已完成拍摄、审核或发布。", input.prompt()));
    }
    catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"AI请求已中断");
    }
    catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"AI不可用或尚未配置，请继续手动编写脚本");
    }
  }
}
