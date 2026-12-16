package com.videoworkflow.controller;

import com.videoworkflow.provider.StoryboardImages;
import com.videoworkflow.service.AccessService;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.FORBIDDEN;

@RestController
@RequestMapping("/api/ai")
public class StoryboardImageController {
  private final AccessService access;
  private final StoryboardImages images;

  public StoryboardImageController(AccessService access, StoryboardImages images) {
    this.access = access;
    this.images = images;
  }

  @GetMapping("/providers")
  public Object providers() {
    boolean manager = access.manager();
    boolean ready = manager && images.enabled();
    var choice = Map.of("kind","image","name",StoryboardImages.MODEL,"references",true);
    return Map.of("providers",ready ? List.of(choice) : List.of(),
        "message",ready ? "" : manager ? "未启用云端绘图，仍可使用构图示意。" : "仅系统管理员可使用云端绘图。");
  }

  @PostMapping("/images/generate")
  public Object generate(@RequestBody StoryboardImages.Input input) {
    return render(input,false);
  }

  @PostMapping("/images/refine")
  public Object refine(@RequestBody StoryboardImages.Input input) {
    return render(input,true);
  }

  private Object render(StoryboardImages.Input input, boolean edit) {
    if (!access.manager()) throw new ResponseStatusException(FORBIDDEN,"仅系统管理员可使用云端绘图");
    return Map.of("images",List.of(images.render(input,edit)));
  }
}
