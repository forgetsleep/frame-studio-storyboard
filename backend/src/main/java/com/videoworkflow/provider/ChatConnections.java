package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.videoworkflow.provider.ConnectionVault.Connection;
import com.videoworkflow.service.AuthService;
import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

@RestController
@RequestMapping("/api/me/chat-connections")
class ChatConnections {
  record View(String id,String name,String protocol,String baseUrl,String model,List<String> models,boolean shared,boolean enabled,String quotaNote) {}
  record Input(String name,String protocol,String baseUrl,String model,List<String> models,String apiKey) {
    @Override public String toString(){return "Input[redacted]";}
  }
  record Edit(String name,List<String> models) {}
  record Message(String text,String session,String model) {}
  record AgentInput(String model,String session,String system,List<ChatGateway.ChatMessage> messages,List<ChatGateway.ToolSpec> tools,Integer maxTokens,String thinkingEffort) {}
  record Reply(String text) {}
  record VisionInput(String text,List<String> images,boolean confirmed) {}
  @Value("${app.chat.server.vision-model:}") private String visionModel="";
  @GetMapping("/server/vision")
  Map<String,String> visionConfig(){
    auth.current();
    boolean available=shared!=null && "openai".equals(shared.protocol()) && validModel("openai",visionModel);
    return Map.of("model",available?visionModel:"","host",available?URI.create(shared.baseUrl()).getHost():"");
  }
  @PostMapping("/server/vision")
  Reply vision(@RequestBody VisionInput in){
    if(visionConfig().get("model").isEmpty())
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"未启用视觉模型");
    if(!in.confirmed() || in.text()==null || in.text().isBlank() || in.text().length()>16000 ||
       in.images()==null || in.images().isEmpty() || in.images().size()>5)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请确认检查内容与图片数量");
    for(String img:in.images()){
      if(img==null || img.length()>3000000 || !img.startsWith("/9j/"))
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请使用压缩后的 JPEG 图片");
      try{Base64.getDecoder().decode(img);}
      catch(IllegalArgumentException e){throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"图片编码无效");}
    }
    return new Reply(limited(()->gateway.vision(shared.withModel(visionModel),in.text(),in.images(),UUID.randomUUID().toString())));
  }
  record ModelList(List<String> models,boolean truncated) {}
  private static final List<String> PROTOCOLS=List.of("openai","responses","gemini","anthropic","api-key");
  private static final int MAX_MODELS=4;
  private final AuthService auth;
  private final ConnectionVault vault;
  private final ChatGateway gateway;
  private final ObjectMapper json;
  private final Set<String> bases=new LinkedHashSet<>();
  // P1: the shared (server-key) connection exists only when explicitly enabled;
  // when disabled it is absent everywhere (list/get/vision/background all see "不存在").
  private final boolean sharedEnabled;
  private final Connection shared;
  private final Semaphore capacity=new Semaphore(6);

  ChatConnections(AuthService auth,ConnectionVault vault,ChatGateway gateway,ObjectMapper json,
      @Value("${app.chat.allowed-bases:}") String allowed,
      @Value("${app.chat.server.protocol:openai}") String protocol,
      @Value("${app.chat.server.base-url:}") String base,
      @Value("${app.chat.server.model:}") String model,
      @Value("${app.chat.server.api-key:}") String key,
      @Value("${app.chat.shared-enabled:false}") boolean sharedEnabled) {
    this.auth=auth; this.vault=vault; this.gateway=gateway; this.json=json;
    this.sharedEnabled=sharedEnabled;
    for(String item:allowed.split(","))if(!item.isBlank())bases.add(baseUrl(item));
    // FRAME_CHAT_API_KEY alone never enables sharing; FRAME_CHAT_SHARED_ENABLED must opt in.
    shared=!sharedEnabled||key.isBlank()?null:validate("server",new Input("服务端默认",protocol,base,model,null,key),true);
  }

  static boolean validModel(String protocol,String model) {
    return model!=null&&model.matches("[A-Za-z0-9][A-Za-z0-9._:/@-]{0,159}")
        &&(!"gemini".equals(protocol)||model.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,159}"));
  }

  static String baseUrl(String input){
    String value=input==null?"":input.strip().replaceAll("/+$","");
    try {
      URI uri=URI.create(value);
      if("https".equals(uri.getScheme()) && uri.getHost()!=null && uri.getUserInfo()==null
          && uri.getRawQuery()==null && uri.getRawFragment()==null && uri.normalize().equals(uri)
          && uri.getRawPath().matches("[A-Za-z0-9._~/-]*"))return value;
    }catch(IllegalArgumentException ignored){}
    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请填写 HTTPS 基础地址，不含凭据、参数或片段");
  }

  private static String cleanKey(String raw) {
    return Objects.toString(raw,"").strip().replaceFirst("(?i)^Bearer\\s+","");
  }

  private static List<String> collectModels(List<String> models,String single) {
    List<String> source=models!=null&&!models.isEmpty()?models:single==null?List.of():List.of(single);
    var result=new ArrayList<String>();
    for(String raw:source){
      String value=Objects.toString(raw,"").strip();
      if(!value.isEmpty()&&!result.contains(value))result.add(value);
    }
    return result;
  }

  private Connection validate(String id,Input in,boolean server){
    String name=Objects.toString(in.name(),"").strip(),protocol=Objects.toString(in.protocol(),"");
    String url=baseUrl(in.baseUrl());
    if(!server&&!bases.contains(url))throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"此网关未放行，请在后端配置完整的基础地址");
    if(!PROTOCOLS.contains(protocol)||name.isBlank()||name.length()>60)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请核对连接名和接口格式");
    List<String> models=collectModels(in.models(),in.model());
    if(models.isEmpty()||models.size()>MAX_MODELS)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请填写 1 至 4 个模型 ID");
    String key=cleanKey(in.apiKey());
    if(!key.matches("[!-~]{8,4096}"))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请仅在密钥栏填写有效的 API Key，不能包含空格或换行");
    for(String model:models) {
      if(!validModel(protocol,model))
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"模型 ID 格式不正确，请从模型列表中选择或核对名称");
      if(name.contains(key)||model.contains(key))
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请仅在密钥栏填写有效的 API Key，不能包含空格或换行");
    }
    return new Connection(id,name,protocol,url,models,key);
  }

  private Connection probe(String protocol,String baseUrl,String apiKey){
    String url=baseUrl(baseUrl),key=cleanKey(apiKey);
    if(!bases.contains(url))throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"此网关未放行，请在后端配置完整的基础地址");
    if(!PROTOCOLS.contains(Objects.toString(protocol,"")))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"接口格式无效");
    if(!key.matches("[!-~]{8,4096}"))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请仅在密钥栏填写有效的 API Key，不能包含空格或换行");
    return new Connection("probe","probe",protocol,url,List.of("probe"),key);
  }

  private View view(Connection c){
    boolean isShared=c==shared;
    return new View(c.id(),c.name(),c.protocol(),c.baseUrl(),c.model(),c.models(),isShared,
        isShared||bases.contains(c.baseUrl()),
        isShared?"服务端共享额度：所有已登录账号共用，消耗服务端配置的 API Key 额度"
                :"个人额度：使用你自己的 API Key");
  }
  private Connection personal(String actor,String id){
    Connection c=vault.read(actor).stream().filter(item->item.id().equals(id)).findFirst()
        .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"个人连接不存在"));
    if(!bases.contains(c.baseUrl()))throw new ResponseStatusException(HttpStatus.FORBIDDEN,"此网关已停用");
    return c;
  }
  String backgroundTurn(String actor,String id,String model,String system,String content) {
    Connection stored=shared!=null && shared.id().equals(id)?shared:personal(actor,id);
    var target=stored.withModel(selectedModel(stored,model));
    if(content.length()>800000)throw new IllegalArgumentException("本批内容过长，请缩小范围");
    var req=new ChatGateway.TurnRequest(system,List.of(new ChatGateway.ChatMessage("user",content,null,null,null)),
        List.of(),ChatGateway.DEFAULT_MAX_TOKENS,null);
    return limited(()->gateway.turn(target,req,UUID.randomUUID().toString()).text());
  }

  private Connection get(String id){
    String actor=auth.current().id;
    if(shared!=null&&shared.id().equals(id))return shared;
    return personal(actor,id);
  }
  private <T> T limited(Supplier<T> action){
    if(!capacity.tryAcquire())throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"请求繁忙，请稍后再试");
    try{return action.get();}finally{capacity.release();}
  }
  private ModelList modelList(ChatGateway.ModelList list){return new ModelList(list.models(),list.truncated());}
  private static boolean validRole(String role){return "user".equals(role)||"assistant".equals(role)||"tool".equals(role);}
  private static String validSession(String raw){return raw!=null&&raw.matches("[A-Za-z0-9._:-]{1,80}")?raw:null;}
  private String selectedModel(Connection c,String requested){
    String selected=requested==null||requested.isBlank()?c.model():requested.strip();
    if(!c.models().contains(selected))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"所选模型不在此连接中，请重新选择");
    return selected;
  }

  @GetMapping Map<String,Object> list(){
    var items=new ArrayList<View>();
    String actor=auth.current().id;
    if(shared!=null)items.add(view(shared));
    vault.read(actor).forEach(c->items.add(view(c)));
    return Map.of("connections",items,"allowedBases",bases,"sharedEnabled",sharedEnabled&&shared!=null);
  }
  @PostMapping View create(@RequestBody Input in){
    String actor=auth.current().id;
    Connection c=validate(UUID.randomUUID().toString(),in,false);
    vault.change(actor,null,c);
    return view(c);
  }
  @PatchMapping("/{id}") View edit(@PathVariable String id,@RequestBody Edit in){
    String actor=auth.current().id;
    Connection old=personal(actor,id);
    Connection updated=validate(id,new Input(in.name(),old.protocol(),old.baseUrl(),null,in.models(),old.key()),false);
    vault.change(actor,id,updated);
    return view(updated);
  }
  @DeleteMapping("/{id}") Map<String,Boolean> remove(@PathVariable String id){
    vault.change(auth.current().id,id,null);
    return Map.of("deleted",true);
  }
  @PostMapping("/models") ModelList previewModels(@RequestBody Input in){
    auth.current();
    Connection probe=probe(in.protocol(),in.baseUrl(),in.apiKey());
    return limited(()->modelList(gateway.models(probe)));
  }
  @PostMapping("/{id}/models") ModelList connectionModels(@PathVariable String id){
    Connection c=personal(auth.current().id,id);
    return limited(()->modelList(gateway.models(c)));
  }
  @PostMapping("/{id}/test") Map<String,Boolean> test(@PathVariable String id){
    Connection c=get(id);
    limited(()->gateway.send(c,"Reply only with OK.",true,null));
    return Map.of("ok",true);
  }
  @PostMapping("/{id}/chat") Reply chat(@PathVariable String id,@RequestBody Message body){
    Connection c=get(id);
    if(body.text()==null||body.text().isBlank()||body.text().length()>32000)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请输入内容，单次输入不超过 32000 字符");
    String selected=selectedModel(c,body.model());
    String session=validSession(body.session());
    return new Reply(limited(()->gateway.send(c.withModel(selected),body.text(),false,session)));
  }
  private Prepared prepare(String id,AgentInput in) {
    if(in==null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请求内容无效");
    Connection stored=get(id);
    String system=in.system()==null?"":in.system();
    if(system.length()>60000)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"系统提示过长");
    List<ChatGateway.ChatMessage> messages=in.messages()==null?List.of():in.messages();
    if(messages.isEmpty()||messages.size()>200)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"会话消息数量需在 1 至 200 条之间");
    long chars=0;
    for(var m:messages){
      if(m==null||!validRole(m.role()))
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"会话消息角色无效");
      String content=m.content()==null?"":m.content();
      if(content.length()>800000)
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"单条消息过长，请压缩上下文");
      chars+=content.length();
      if("tool".equals(m.role())&&(m.toolCallId()==null||m.toolCallId().isBlank()))
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"工具结果缺少调用 ID");
      if("assistant".equals(m.role())&&m.toolCalls()!=null){
        if(m.toolCalls().size()>16)
          throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"单条消息的工具调用过多");
        for(var call:m.toolCalls()){
          if(call==null||call.id()==null||call.id().isBlank()||call.name()==null||call.name().isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"工具调用格式无效");
          chars+=call.name().length()+200;
        }
      }
    }
    if(chars>2_000_000)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"会话内容过大，请先压缩上下文");
    List<ChatGateway.ToolSpec> tools=in.tools()==null?List.of():in.tools();
    if(tools.size()>24)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"工具数量过多");
    for(var t:tools){
      if(t==null||t.name()==null||!t.name().matches("[A-Za-z0-9_-]{1,64}")||t.description()==null||t.description().length()>4000)
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"工具定义无效");
    }
    int max=in.maxTokens()==null?ChatGateway.DEFAULT_MAX_TOKENS:in.maxTokens();
    if(max<64||max>ChatGateway.MAX_MAX_TOKENS)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"输出长度需在 64 至 "+ChatGateway.MAX_MAX_TOKENS+" 之间");
    String effort=in.thinkingEffort()==null||in.thinkingEffort().isBlank()?null:in.thinkingEffort().strip();
    if(effort!=null&&!List.of("low","medium","high").contains(effort))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"思考强度参数无效");
    Connection target=stored.withModel(selectedModel(stored,in.model()));
    var req=new ChatGateway.TurnRequest(system,messages,tools,max,effort);
    String session=validSession(in.session());
    return new Prepared(target,req,session);
  }

  private record Prepared(Connection target,ChatGateway.TurnRequest req,String session) {}

  private void writeSse(OutputStream out,String event,Object data) {
    try {
      out.write(("event: "+event+"\ndata: "+json.writeValueAsString(data)+"\n\n").getBytes(StandardCharsets.UTF_8));
      out.flush();
    } catch(IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  @PostMapping("/{id}/agent") ChatGateway.TurnReply agent(@PathVariable String id,@RequestBody AgentInput in){
    Prepared p=prepare(id,in);
    return limited(()->gateway.turn(p.target(),p.req(),p.session()));
  }

  @PostMapping(value="/{id}/agent/stream",produces=MediaType.TEXT_EVENT_STREAM_VALUE)
  ResponseEntity<StreamingResponseBody> agentStream(@PathVariable String id,@RequestBody AgentInput in){
    Prepared p=prepare(id,in);
    if(!capacity.tryAcquire())
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"请求繁忙，请稍后再试");
    StreamingResponseBody body=out->{
      try {
        ChatGateway.TurnReply reply=gateway.turnStream(p.target(),p.req(),p.session(),new ChatGateway.StreamListener(){
          @Override public void thinking(String delta){ writeSse(out,"thinking",Map.of("delta",delta)); }
          @Override public void text(String delta){ writeSse(out,"text",Map.of("delta",delta)); }
        });
        writeSse(out,"done",reply);
      } catch(ResponseStatusException e) {
        writeSse(out,"error",Map.of("message",ChatGateway.redact(p.target(),
            Objects.toString(e.getReason(),"模型调用失败，请稍后重试"))));
      } catch(Exception e) {
        writeSse(out,"error",Map.of("message","模型连接中断，请稍后重试"));
      } finally {
        capacity.release();
      }
    };
    return ResponseEntity.ok().contentType(new MediaType("text","event-stream",StandardCharsets.UTF_8))
        .header("Cache-Control","no-cache, no-transform")
        .header("X-Accel-Buffering","no")
        .body(body);
  }
}
