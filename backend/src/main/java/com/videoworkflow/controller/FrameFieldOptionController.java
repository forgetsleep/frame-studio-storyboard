package com.videoworkflow.controller;

import com.videoworkflow.service.FrameFieldOptionService;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

/** 我的选项：用户级，跨镜头跨项目复用。系统预置不在后端，前端写死不可改删。 */
@RestController
@RequestMapping("/api/frame/field-options")
public class FrameFieldOptionController {
  private final FrameFieldOptionService service;

  public FrameFieldOptionController(FrameFieldOptionService service) {
    this.service = service;
  }

  public record Input(String fieldKey, String value, String description) {}

  @GetMapping
  public Map<String, Object> list() {
    return service.list();
  }

  @PostMapping
  public Map<String, Object> create(@RequestBody Input input) {
    return service.create(input == null ? null : input.fieldKey(),
        input == null ? null : input.value(),
        input == null ? null : input.description());
  }

  @PutMapping("/{id}")
  public Map<String, Object> update(@PathVariable String id, @RequestBody Input input) {
    return service.update(id,
        input == null ? null : input.value(),
        input == null ? null : input.description());
  }

  @DeleteMapping("/{id}")
  public Map<String, Object> delete(@PathVariable String id) {
    return service.delete(id);
  }
}
