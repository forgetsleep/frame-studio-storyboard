package com.videoworkflow.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.videoworkflow.provider.*;
import java.util.*;
import java.util.concurrent.Semaphore;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/frame/assistant/settings")
public class ModelSettingsController {
  private final AccountModels models;
  private final ObjectMapper json;
  private final Semaphore tests = new Semaphore(2);

  public ModelSettingsController(AccountModels models,ObjectMapper json) {
    this.models=models;
    this.json=json;
  }
  @GetMapping
  public Map<String,Object> read() {return models.settings();}
  @GetMapping("/installed")
  public List<String> installed() {return models.installed();}
  @PutMapping
  public Map<String,Object> save(@RequestBody AccountModels.Input input) {return models.save(input);}
  @DeleteMapping("/{name}")
  public Map<String,Object> forget(@PathVariable String name) {return models.forget(name);}

  @PostMapping("/test")
  public Map<String,Object> probe(@RequestBody AccountModels.Input input) {
    var ai=models.candidate(input);
    if(!tests.tryAcquire())throw new ResponseStatusException(TOO_MANY_REQUESTS,"连接测试繁忙");
    long start=System.nanoTime();
    try {
      var shape=Map.of("type","object","required",List.of("ok"),"properties",
          Map.of("ok",Map.of("type","boolean")));
      var raw=ai.structured("Return only this JSON object: {\"ok\":true}","Ping",shape);
      if(!json.readTree(raw).path("ok").asBoolean()) throw new IllegalArgumentException();
      return Map.of("ok",true,"model",ai.model(),"ms",(System.nanoTime()-start)/1000000);
    } catch (ProviderFailure e) {
      throw new ResponseStatusException(BAD_GATEWAY,e.getMessage());
    } catch(Exception e) {
      throw new ResponseStatusException(BAD_GATEWAY,"模型未返回预期 JSON，请检查模型 ID 与接口兼容性");
    } finally {tests.release();}
  }
}
