package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.entity.StudioModelSettings;
import com.videoworkflow.repository.StudioModelSettingsRepository;
import com.videoworkflow.service.AuthService;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class AccountModels {
  private static final String LOCAL = "http://127.0.0.1:11434";
  private static final Map<String,String> URLS = Map.of(
      "gemini","https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      "openai","https://api.openai.com/v1/chat/completions",
      "deepseek","https://api.deepseek.com/chat/completions",
      "openrouter","https://openrouter.ai/api/v1/chat/completions");
  private final StudioModelSettingsRepository repo;
  private final AuthService auth;
  private final AiProvider fallback;
  private final ObjectMapper json;
  private final StudioKeyStore keys;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
      .followRedirects(HttpClient.Redirect.NEVER).build();

  public AccountModels(StudioModelSettingsRepository repo, AuthService auth, AiProvider fallback,
      ObjectMapper json, StudioKeyStore keys) {
    this.repo=repo; this.auth=auth; this.fallback=fallback; this.json=json; this.keys=keys;
  }

  public record Input(String provider, String model, String key) {
    @Override public String toString() { return "Model settings (redacted)"; }
  }

  private StudioModelSettings load() {
    String id=auth.current().id;
    return repo.findById(id).orElseGet(()->{
      var s=new StudioModelSettings();
      s.accountId=id;
      return s;
    });
  }

  private ObjectNode profiles(StudioModelSettings s) {
    try { return (ObjectNode)json.readTree(s.profiles); }
    catch(Exception e) { throw new ResponseStatusException(INTERNAL_SERVER_ERROR,"模型设置无法读取"); }
  }

  public AiProvider current() {
    var s=load();
    if(s.selected==null) return fallback;
    var profile=profiles(s).path(s.selected);
    return build(s,new Input(s.selected,profile.path("model").asText(),null));
  }

  private String secret(StudioModelSettings s,String provider,String value,boolean encrypt) {
    try {return keys.protect(s.accountId,provider,value,encrypt);}
    catch(Exception e){throw new ResponseStatusException(INTERNAL_SERVER_ERROR,"无法使用本机密钥文件，请检查权限或重新设置 API Key");}
  }

  private AiProvider build(StudioModelSettings s, Input input) {
    String name=Objects.toString(input.provider(),"");
    String model=Objects.toString(input.model(),"").strip();
    if(!model.matches("[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,149}"))
      throw new ResponseStatusException(BAD_REQUEST,"请填写模型 ID");
    boolean local="ollama".equals(name);
    String token="";
    if(!local) {
      if(!URLS.containsKey(name))throw new ResponseStatusException(BAD_REQUEST,"未知服务商");
      token=Objects.toString(input.key(),"").strip();
      if(token.isEmpty()){
        String saved=profiles(s).path(name).path("secret").asText("");
        if(saved.isEmpty())throw new ResponseStatusException(BAD_REQUEST,"请填写 API Key");
        token=secret(s,name,saved,false);
      }
      if(!token.matches("[!-~]{6,2048}"))throw new ResponseStatusException(BAD_REQUEST,"密钥格式不正确");
    } else if(model.contains(":cloud") || model.endsWith("-cloud")){
      throw new ResponseStatusException(BAD_REQUEST,"请选择本机模型");
    }
    return new ConfiguredAiProvider(json,local?"ollama":"openai-compatible",model,token,
        URLS.getOrDefault(name,""),LOCAL+"/api/chat",120,http);
  }

  public AiProvider candidate(Input in) {return build(load(),in);}

  public Map<String,Object> settings() {
    var s=load();
    Map<String,Object> list=new HashMap<>();
    profiles(s).fields().forEachRemaining(e->list.put(e.getKey(),Map.of(
        "model",e.getValue().path("model").asText(),"hasKey",e.getValue().has("secret"))));
    return Map.of("selected",Objects.toString(s.selected,"default"),"profiles",list,
        "defaultModel",fallback.model(),"defaultProvider",fallback.name());
  }

  public List<String> installed(){
    auth.current();
    try {
      var req=HttpRequest.newBuilder(URI.create(LOCAL+"/api/tags")).timeout(Duration.ofSeconds(3)).GET().build();
      var data=json.readTree(http.send(req,HttpResponse.BodyHandlers.ofString()).body());
      var names=new ArrayList<String>();
      for(var entry:data.path("models")){
        String n=entry.path("name").asText();
        if(!entry.hasNonNull("remote_model")&&!n.contains(":cloud")&&!n.endsWith("-cloud"))names.add(n);
      }
      return names;
    } catch(Exception e){return List.of();}
  }

  @Transactional
  public Map<String,Object> save(Input input) {
    var s=load();
    var model=build(s,input);
    var all=profiles(s);
    var profile=all.withObject("/"+input.provider());
    profile.put("model",model.model());
    if(!"ollama".equals(input.provider()) && input.key()!=null&&!input.key().isBlank())
      profile.put("secret",secret(s,input.provider(),input.key().strip(),true));
    s.selected=input.provider();
    s.profiles=all.toString();
    repo.saveAndFlush(s);
    return settings();
  }

  @Transactional
  public Map<String,Object> forget(String name) {
    var s=load();
    var all=profiles(s);
    all.remove(name);
    if(name.equals(s.selected))s.selected=null;
    s.profiles=all.toString();
    repo.saveAndFlush(s);
    return settings();
  }
}
