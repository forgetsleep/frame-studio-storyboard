package com.videoworkflow.controller;

import com.videoworkflow.provider.StoryboardImages;
import com.videoworkflow.service.AccessService;
import java.util.*;
import com.videoworkflow.provider.LocalDrawing;
import jakarta.servlet.http.HttpSession;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.FORBIDDEN;

@RestController
@RequestMapping("/api/ai")
public class StoryboardImageController {
  private final AccessService access;
  private final StoryboardImages images;

  private final LocalDrawing local;

  public StoryboardImageController(AccessService access, StoryboardImages images, LocalDrawing local) {
    this.local = local;
    this.access = access;
    this.images = images;
  }

  private String attribute() {
    if (!access.manager()) throw new ResponseStatusException(FORBIDDEN,"仅管理员可配置绘图");
    return "studio.drawing." + access.auth.current().id;
  }

  @GetMapping("/images/session")
  public Object status(HttpSession session) {
    boolean custom = session.getAttribute(attribute()) != null;
    return Map.of("model",StoryboardImages.MODEL,"custom",custom,"server",images.enabled());
  }

  @PutMapping("/images/session")
  public Object configure(HttpSession session, @RequestBody Map<String,String> input) {
    String name = attribute();
    String token = input.get("key");
    images.checkModel(token);
    session.setAttribute(name,token);
    return status(session);
  }

  @DeleteMapping("/images/session")
  public Object disconnect(HttpSession session) {
    session.removeAttribute(attribute());
    return status(session);
  }

  @GetMapping("/providers")
  public Object providers(HttpSession session) {
    boolean manager = access.manager();
    if (manager && local.ready()) {
      return Map.of("providers",List.of(Map.of("kind","image","name",LocalDrawing.NAME,"references",false)),
          "message","");
    }
    boolean ready = manager && (session.getAttribute(attribute()) != null || images.enabled());
    var choice = Map.of("kind","image","name",StoryboardImages.MODEL,"references",true);
    return Map.of("providers",ready ? List.of(choice) : List.of(),
        "message",ready ? "" : manager ? "未启用云端绘图，仍可使用构图示意。" : "仅系统管理员可使用云端绘图。");
  }

  @PostMapping("/images/generate")
  public Object generate(@RequestBody StoryboardImages.Input input, HttpSession session) {
    return render(input,false,session);
  }

  @PostMapping("/images/refine")
  public Object refine(@RequestBody StoryboardImages.Input input, HttpSession session) {
    return render(input,true,session);
  }

  private Object render(StoryboardImages.Input input, boolean edit, HttpSession session) {
    if (!access.manager()) throw new ResponseStatusException(FORBIDDEN,"仅系统管理员可使用云端绘图");
    if (LocalDrawing.NAME.equals(input.model()))
      return Map.of("images",List.of(local.render(input,edit)));
    return Map.of("images",List.of(images.render(input,edit,(String)session.getAttribute(attribute()))));
  }
}
