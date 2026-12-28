package com.videoworkflow.provider;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.*;
import com.videoworkflow.provider.ConnectionVault.Connection;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
final class ChatGateway {
  static final int DEFAULT_MAX_TOKENS=16384;
  static final int MAX_MAX_TOKENS=32768;
  private static final int MAX_MODELS=300;
  private static final String TRUNCATED_NOTE="\n\n> 提示：模型输出达到长度上限，以上内容可能被截断；可发送「继续」或让模型分步输出。";
  private static final Set<String> NON_CHAT_TYPES=Set.of(
      "embedding","embeddings","decision","image","images","video","audio","speech","transcription","tts","moderation","rerank");
  private final ObjectMapper json;
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8))
      .followRedirects(HttpClient.Redirect.NEVER).build();
  ChatGateway(ObjectMapper json) { this.json=json; }

  record Request(URI url, String header, String prefix, Map<String,Object> body) {}
  record ModelList(List<String> models, boolean truncated) {}
  record ToolCall(String id,String name,Map<String,Object> arguments) {}
  record ChatMessage(String role,String content,List<ToolCall> toolCalls,String toolCallId,String name) {}
  record ToolSpec(String name,String description,Map<String,Object> inputSchema) {}
  record TurnRequest(String system,List<ChatMessage> messages,List<ToolSpec> tools,Integer maxTokens,String thinkingEffort) {
    TurnRequest(String system,List<ChatMessage> messages,List<ToolSpec> tools,Integer maxTokens){
      this(system,messages,tools,maxTokens,null);
    }
  }
  record TurnReply(String text,List<ToolCall> toolCalls,Integer inputTokens,Integer outputTokens) {}
  interface StreamListener { void thinking(String delta); void text(String delta); }
  private interface SseHandler { void onEvent(String event,String data); }
  private static final class ToolAcc {
    String id=""; String name=""; final StringBuilder args=new StringBuilder();
  }

  static Request request(Connection c, String text, boolean test) {
    String base=c.baseUrl(), model=c.model();
    int limit=test?64:4096;
    var messages=List.of(Map.of("role","user","content",text));
    return switch(c.protocol()) {
      case "anthropic" -> new Request(URI.create(base+"/messages"),"x-api-key","",
          Map.of("model",model,"max_tokens",limit,"messages",messages));
      case "gemini" -> new Request(URI.create(base+"/models/"+model+":generateContent"),"x-goog-api-key","",
          Map.of("contents",List.of(Map.of("parts",List.of(Map.of("text",text)))),"generationConfig",Map.of("maxOutputTokens",limit)));
      case "responses" -> new Request(URI.create(base+"/responses"),"Authorization","Bearer ",
          Map.of("model",model,"input",text,"max_output_tokens",limit,"store",false));
      case "openai","api-key" -> {
        boolean bearer=c.protocol().equals("openai");
        yield new Request(URI.create(base+"/chat/completions"),bearer?"Authorization":"api-key",bearer?"Bearer ":"",
            Map.of("model",model,"messages",messages,"stream",false,"max_tokens",limit));
      }
      default -> throw new IllegalArgumentException();
    };
  }

  static Request modelListRequest(Connection c) {
    String base=c.baseUrl();
    return switch(c.protocol()) {
      case "anthropic" -> new Request(URI.create(base+"/models?limit=1000"),"x-api-key","",Map.of());
      case "gemini" -> new Request(URI.create(base+"/models?pageSize=1000"),"x-goog-api-key","",Map.of());
      case "responses" -> new Request(URI.create(base+"/models"),"Authorization","Bearer ",Map.of());
      case "openai","api-key" -> {
        boolean bearer=c.protocol().equals("openai");
        yield new Request(URI.create(base+"/models"),bearer?"Authorization":"api-key",bearer?"Bearer ":"",Map.of());
      }
      default -> throw new IllegalArgumentException();
    };
  }

  static List<String> parseModels(String protocol, JsonNode data) {
    var ids=new LinkedHashSet<String>();
    if(protocol.equals("gemini")) {
      for(var item:data.path("models")) {
        String name=item.path("name").asText("").strip();
        if(name.startsWith("models/"))name=name.substring(7);
        var methods=item.path("supportedGenerationMethods");
        if(methods.isArray()&&!containsText(methods,"generateContent"))continue;
        if(ChatConnections.validModel(protocol,name))ids.add(name);
      }
      return List.copyOf(ids);
    }
    JsonNode list=data.isArray()?data:data.path("data");
    for(var item:list) {
      if(item.has("type")&&NON_CHAT_TYPES.contains(item.path("type").asText("")))continue;
      String id=item.path("id").asText("").strip();
      if(ChatConnections.validModel(protocol,id))ids.add(id);
    }
    return List.copyOf(ids);
  }

  private static boolean containsText(JsonNode array,String expected) {
    for(var item:array)if(item.asText("").equals(expected))return true;
    return false;
  }

  static String extract(String protocol, JsonNode data) {
    StringBuilder result=new StringBuilder();
    switch(protocol) {
      case "anthropic" -> { for (var block:data.path("content")) if(block.path("type").asText().equals("text")) result.append(block.path("text").asText("")); }
      case "gemini" -> { for (var part:data.at("/candidates/0/content/parts")) if(!part.path("thought").asBoolean()) result.append(part.path("text").asText("")); }
      case "responses" -> { for (var output:data.path("output")) for(var item:output.path("content")) if(item.path("type").asText().equals("output_text")) result.append(item.path("text").asText("")); }
      default -> result.append(data.at("/choices/0/message/content").asText(""));
    }
    return result.toString().strip();
  }

  static Map<String,String> headers(Request r, Connection c, String session) {
    var headers=new LinkedHashMap<String,String>();
    headers.put("Accept","application/json");
    headers.put("User-Agent","FrameStudio-Huijing/0.6.0");
    String host=r.url().getHost();
    if(host!=null&&(host.equalsIgnoreCase("opencode.ai")||host.toLowerCase(Locale.ROOT).endsWith(".opencode.ai")))
      headers.put("x-opencode-session",session!=null&&session.matches("[A-Za-z0-9._:-]{1,80}")?session:c.id());
    return headers;
  }

  static boolean looksLikeContextOverflow(String lower) {
    if(lower==null)return false;
    return lower.contains("context_length")||lower.contains("context length")||lower.contains("context window")
        ||lower.contains("maximum context")||lower.contains("too many tokens")||lower.contains("prompt is too long")
        ||lower.contains("input is too long")||lower.contains("token limit")||lower.contains("context_limit")
        ||(lower.contains("context")&&(lower.contains("exceed")||lower.contains("too long")||lower.contains("overflow")));
  }

  // P2: upstream bodies are only classified, never echoed; every message still passes redact()
  // so no error path (streaming or not) can leak the API key or upstream raw text.
  static ResponseStatusException upstreamFailure(Connection c,int code,String body,boolean tools) {
    String low=body==null?"":body.toLowerCase(Locale.ROOT);
    String message;
    if(code==413||((code==400||code==422)&&looksLikeContextOverflow(low)))
      message="输入内容超出模型上下文限制，请压缩上下文后重试";
    else if((code==400||code==422)&&tools&&(low.contains("tool")||low.contains("function")))
      message="服务商拒绝了工具调用请求，请确认模型支持工具调用（HTTP "+code+"）";
    else message=switch(code){
      case 401,403 -> "服务商拒绝认证，请核对密钥、协议和模型权限";
      case 429 -> "服务商限流或额度不足";
      case 404 -> "接口或模型不存在，请检查基础地址和模型 ID";
      default -> "服务商返回 HTTP "+code+"，请核对协议、参数与模型";
    };
    return new ResponseStatusException(HttpStatus.BAD_GATEWAY,redact(c,message));
  }

  String send(Connection c, String text, boolean test, String session) {
    return sendRequest(c,request(c,text,test),session);
  }

  String vision(Connection c,String text,List<String> images,String session) {
    Request base=request(c,text,false);
    var parts=new ArrayList<Map<String,Object>>();
    parts.add(Map.of("type","text","text",text));
    for(String jpeg:images)parts.add(Map.of("type","image_url","image_url",Map.of("url","data:image/jpeg;base64,"+jpeg)));
    var body=new HashMap<>(base.body());
    body.put("messages",List.of(Map.of("role","user","content",parts)));
    return sendRequest(c,new Request(base.url(),base.header(),base.prefix(),body),session);
  }

  private String sendRequest(Connection c,Request r,String session) {
    try {
      var builder=HttpRequest.newBuilder(r.url()).timeout(Duration.ofSeconds(60))
          .header("Content-Type","application/json").header(r.header(),r.prefix()+c.key());
      headers(r,c,session).forEach(builder::header);
      if(c.protocol().equals("anthropic"))builder.header("anthropic-version","2023-06-01");
      var response=http.send(builder.POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(r.body()))).build(),
          info->new LimitedBodySubscriber());
      int code=response.statusCode();
      if(code<200||code>=300)throw upstreamFailure(c,code,new String(response.body(),StandardCharsets.UTF_8),false);
      String content=extract(c.protocol(), json.readTree(response.body()));
      if(content.isEmpty())throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"服务未返回可用文本，请检查模型和协议");
      return redact(c,content);
    }catch(ResponseStatusException e){throw e;}
    catch(InterruptedException e){Thread.currentThread().interrupt();throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"请求已中断");}
    catch(Exception e){throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"连接超时、网络不可达或响应格式不兼容");}
  }

  ModelList models(Connection c) {
    try {
      Request r=modelListRequest(c);
      var builder=HttpRequest.newBuilder(r.url()).timeout(Duration.ofSeconds(20))
          .header("Accept","application/json").header("User-Agent","FrameStudio-Huijing/0.6.0")
          .header(r.header(),r.prefix()+c.key());
      if(c.protocol().equals("anthropic"))builder.header("anthropic-version","2023-06-01");
      var response=http.send(builder.GET().build(), info->new LimitedBodySubscriber(1048576));
      int code=response.statusCode();
      if(code<200||code>=300)throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,redact(c,switch(code){
        case 401,403 -> "服务商拒绝认证，请检查 API Key 与接口格式";
        case 404,405 -> "该服务商不支持在此基础地址自动获取模型列表，请手动填写模型 ID";
        case 429 -> "服务商限流或额度不足，请稍后再试";
        default -> "获取模型列表失败，服务商返回 HTTP "+code;
      }));
      var all=parseModels(c.protocol(),json.readTree(response.body())).stream()
          .filter(id->!id.contains(c.key())).toList();
      if(all.isEmpty())throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"服务商返回了空的模型列表，请手动填写模型 ID");
      boolean truncated=all.size()>MAX_MODELS;
      return new ModelList(truncated?List.copyOf(all.subList(0,MAX_MODELS)):all,truncated);
    }catch(ResponseStatusException e){throw e;}
    catch(InterruptedException e){Thread.currentThread().interrupt();throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"请求已中断");}
    catch(Exception e){throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"连接超时、网络不可达或模型列表格式不兼容，请手动填写模型 ID");}
  }

  Request agentRequest(Connection c, TurnRequest req) {
    return agentRequest(c,req,false);
  }

  Request agentRequest(Connection c, TurnRequest req, boolean stream) {
    Map<String,Object> body=turnBody(c,req);
    if(stream) {
      if(c.protocol().equals("gemini"))
        return new Request(URI.create(c.baseUrl()+"/models/"+c.model()+":streamGenerateContent?alt=sse"),"x-goog-api-key","",body);
      body.put("stream",true);
    }
    return switch(c.protocol()) {
      case "anthropic" -> new Request(URI.create(c.baseUrl()+"/messages"),"x-api-key","",body);
      case "gemini" -> new Request(URI.create(c.baseUrl()+"/models/"+c.model()+":generateContent"),"x-goog-api-key","",body);
      case "responses" -> new Request(URI.create(c.baseUrl()+"/responses"),"Authorization","Bearer ",body);
      case "openai","api-key" -> {
        boolean bearer=c.protocol().equals("openai");
        yield new Request(URI.create(c.baseUrl()+"/chat/completions"),bearer?"Authorization":"api-key",bearer?"Bearer ":"",body);
      }
      default -> throw new IllegalArgumentException();
    };
  }

  static String redact(Connection c,String value) {
    if(value==null) return "";
    return c==null||c.key()==null||c.key().isEmpty()?value:value.replace(c.key(),"[已隐藏]");
  }

  // P2: one redaction口径 for streaming and non-streaming replies, including tool-call
  // ids/names/arguments a model might echo the key into.
  static TurnReply redactReply(Connection c,TurnReply reply) {
    var calls=new ArrayList<ToolCall>();
    for(ToolCall call:reply.toolCalls()==null?List.<ToolCall>of():reply.toolCalls())
      calls.add(new ToolCall(redact(c,call.id()),redact(c,call.name()),redactValue(c,call.arguments())));
    return new TurnReply(redact(c,reply.text()),List.copyOf(calls),reply.inputTokens(),reply.outputTokens());
  }

  @SuppressWarnings("unchecked")
  private static <T> T redactValue(Connection c,T value) {
    if(value instanceof String text) return (T)redact(c,text);
    if(value instanceof Map<?,?> map) {
      var out=new LinkedHashMap<String,Object>();
      map.forEach((k,v)->out.put(redact(c,String.valueOf(k)),redactValue(c,v)));
      return (T)out;
    }
    if(value instanceof List<?> list) {
      var out=new ArrayList<>();
      list.forEach(item->out.add(redactValue(c,item)));
      return (T)out;
    }
    return value;
  }

  private static String readLimited(InputStream stream,int limit) throws IOException {
    var out=new ByteArrayOutputStream();
    byte[] buffer=new byte[8192];
    int total=0,read;
    while(total<limit && (read=stream.read(buffer,0,Math.min(buffer.length,limit-total)))!=-1) {
      out.write(buffer,0,read);
      total+=read;
    }
    return out.toString(StandardCharsets.UTF_8);
  }

  private void readSse(InputStream stream,SseHandler handler) throws IOException {
    try(BufferedReader reader=new BufferedReader(new InputStreamReader(stream,StandardCharsets.UTF_8))) {
      String event=null,line;
      StringBuilder data=new StringBuilder();
      long total=0;
      while((line=reader.readLine())!=null) {
        total+=line.length()+1L;
        if(total>6_000_000L)
          throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"模型流式响应过长，已中止");
        if(line.isBlank()) {
          if(data.length()>0) {
            handler.onEvent(event,data.toString());
            event=null;
            data.setLength(0);
          }
          continue;
        }
        if(line.startsWith(":")) continue;
        if(line.startsWith("event:")) event=line.substring(6).strip();
        else if(line.startsWith("data:")) {
          String value=line.substring(5);
          if(value.startsWith(" ")) value=value.substring(1);
          if(data.length()>0) data.append('\n');
          data.append(value);
        }
      }
      if(data.length()>0) handler.onEvent(event,data.toString());
    }
  }

  private ResponseStatusException streamError(JsonNode error) {
    String message=error==null?"":error.isTextual()?error.asText(""):error.path("message").asText("");
    String low=message.toLowerCase(Locale.ROOT);
    if(looksLikeContextOverflow(low))
      return new ResponseStatusException(HttpStatus.BAD_GATEWAY,"输入内容超出模型上下文限制，请压缩上下文后重试");
    if(low.contains("rate limit")||low.contains("quota")||error.path("type").asText("").contains("overloaded"))
      return new ResponseStatusException(HttpStatus.BAD_GATEWAY,"服务商限流或额度不足");
    return new ResponseStatusException(HttpStatus.BAD_GATEWAY,"服务商在流式响应中返回错误，请检查模型与参数后重试");
  }

  private static String firstText(JsonNode node,String... fields) {
    for(String field:fields) {
      JsonNode value=node.path(field);
      if(value.isTextual()&&!value.asText("").isEmpty()) return value.asText("");
    }
    return "";
  }

  private final class StreamCollector implements SseHandler {
    private final String protocol;
    private final StreamListener listener;
    private final StringBuilder text=new StringBuilder();
    private final Map<Integer,ToolAcc> indexed=new LinkedHashMap<>();
    private final Map<String,ToolAcc> responses=new LinkedHashMap<>();
    private final List<String> responseOrder=new ArrayList<>();
    private final List<ToolCall> geminiCalls=new ArrayList<>();
    private Integer input=null,output=null;
    private TurnReply completed=null;
    private String finishReason="";
    private boolean sawThinking=false;

    StreamCollector(String protocol,StreamListener listener) {
      this.protocol=protocol; this.listener=listener;
    }

    private void emitText(String delta) {
      if(delta==null||delta.isEmpty()) return;
      text.append(delta);
      listener.text(delta);
    }

    private void emitThinking(String delta) {
      if(delta==null||delta.isEmpty()) return;
      sawThinking=true;
      listener.thinking(delta);
    }

    private void noteFinishReason(String raw) {
      String value=raw==null?"":raw.strip().toLowerCase(Locale.ROOT);
      if(value.isEmpty()||value.equals("null")) return;
      finishReason=value.equals("max_tokens")||value.equals("max_output_tokens")||value.equals("length")?"length":value;
    }

    private boolean truncated() {
      return "length".equals(finishReason);
    }

    private String emptyStreamMessage() {
      if(truncated()) return "模型输出达到长度上限，只返回了思考过程而未给出正文或工具调用；请简化问题或重试";
      if(sawThinking) return "模型只返回了思考过程，没有给出正文或工具调用；请简化问题或重试";
      return "模型未返回可用文本或工具调用，请重试或换用支持工具调用的模型";
    }

    private ToolAcc indexedAcc(int index) {
      return indexed.computeIfAbsent(index,key->new ToolAcc());
    }

    private String responseKey(JsonNode data,JsonNode item) {
      if(data!=null&&data.has("output_index")) return "idx:"+data.path("output_index").asInt();
      String id=firstNonBlank(data==null?"":data.path("item_id").asText(""),item==null?"":item.path("id").asText(""));
      return id.isBlank()?"idx:0":id;
    }

    private ToolAcc responseAcc(JsonNode data) {
      String key=responseKey(data,null);
      ToolAcc acc=responses.get(key);
      if(acc==null) {
        acc=new ToolAcc();
        responses.put(key,acc);
        responseOrder.add(key);
      }
      return acc;
    }

    private void handleOpenAi(JsonNode data) {
      if(data.has("error")) throw streamError(data.path("error"));
      JsonNode usage=data.path("usage");
      if(usage.isObject()) {
        if(usage.has("prompt_tokens")) input=integer(usage.path("prompt_tokens"));
        if(usage.has("completion_tokens")) output=integer(usage.path("completion_tokens"));
      }
      JsonNode choice=data.at("/choices/0");
      String finish=choice.path("finish_reason").asText("");
      if(!finish.isBlank()) noteFinishReason(finish);
      JsonNode delta=choice.path("delta");
      if(!delta.isObject()) return;
      String content=contentText(delta.path("content"));
      if(!content.isEmpty()) emitText(content);
      String reasoning=firstText(delta,"reasoning_content","reasoning");
      if(!reasoning.isEmpty()) emitThinking(reasoning);
      JsonNode calls=delta.path("tool_calls");
      if(calls.isArray()) {
        for(int i=0;i<calls.size();i++) {
          JsonNode call=calls.get(i);
          int index=call.has("index")?call.path("index").asInt(i):i;
          ToolAcc acc=indexedAcc(index);
          String id=call.path("id").asText("");
          if(!id.isBlank()) acc.id=id;
          JsonNode fn=call.path("function");
          String name=fn.path("name").asText("");
          if(!name.isBlank()&&acc.name.isBlank()) acc.name=name;
          String args=fn.path("arguments").asText("");
          if(!args.isEmpty()) acc.args.append(args);
        }
      }
      JsonNode legacy=delta.path("function_call");
      if(legacy.isObject()) {
        ToolAcc acc=indexedAcc(0);
        String name=legacy.path("name").asText("");
        if(!name.isBlank()&&acc.name.isBlank()) acc.name=name;
        String args=legacy.path("arguments").asText("");
        if(!args.isEmpty()) acc.args.append(args);
      }
    }

    private void handleAnthropic(String event,JsonNode data) {
      String type=event!=null&&!event.isBlank()?event:data.path("type").asText("");
      switch(type) {
        case "message_start" -> {
          JsonNode usage=data.at("/message/usage");
          if(usage.has("input_tokens")) input=integer(usage.path("input_tokens"));
          if(usage.has("output_tokens")) output=integer(usage.path("output_tokens"));
        }
        case "content_block_start" -> {
          int index=data.path("index").asInt(indexed.size());
          JsonNode block=data.path("content_block");
          String blockType=block.path("type").asText("");
          if(blockType.equals("text")) emitText(block.path("text").asText(""));
          else if(blockType.equals("thinking")) emitThinking(block.path("thinking").asText(""));
          else if(blockType.equals("tool_use")) {
            ToolAcc acc=indexedAcc(index);
            acc.id=block.path("id").asText("");
            acc.name=block.path("name").asText("");
            JsonNode args=block.path("input");
            if(args.isObject()&&args.size()>0) acc.args.append(args.toString());
          }
        }
        case "content_block_delta" -> {
          int index=data.path("index").asInt(0);
          JsonNode delta=data.path("delta");
          String deltaType=delta.path("type").asText("");
          if(deltaType.equals("text_delta")) emitText(delta.path("text").asText(""));
          else if(deltaType.equals("thinking_delta")) emitThinking(delta.path("thinking").asText(""));
          else if(deltaType.equals("input_json_delta")) indexedAcc(index).args.append(delta.path("partial_json").asText(""));
        }
        case "message_delta" -> {
          String stop=data.at("/delta/stop_reason").asText("");
          if(!stop.isBlank()) noteFinishReason(stop);
          JsonNode usage=data.path("usage");
          if(usage.has("output_tokens")) output=integer(usage.path("output_tokens"));
          if(usage.has("input_tokens")) input=integer(usage.path("input_tokens"));
        }
        case "error" -> throw streamError(data.path("error"));
        default -> {
          if(data.has("error")) throw streamError(data.path("error"));
        }
      }
    }

    private void handleResponses(String event,JsonNode data) {
      String type=event!=null&&!event.isBlank()?event:data.path("type").asText("");
      switch(type) {
        case "response.output_text.delta" -> emitText(data.path("delta").asText(""));
        case "response.reasoning_summary_text.delta","response.reasoning_text.delta","response.reasoning.delta","response.reasoning_summary.delta" ->
            emitThinking(data.path("delta").asText(""));
        case "response.output_item.added","response.output_item.done" -> {
          JsonNode item=data.path("item");
          if(item.path("type").asText("").equals("function_call")) {
            String key=responseKey(data,item);
            ToolAcc acc=responses.get(key);
            if(acc==null) {
              acc=new ToolAcc();
              responses.put(key,acc);
              responseOrder.add(key);
            }
            String id=firstNonBlank(item.path("call_id").asText(""),item.path("id").asText(""));
            if(!id.isBlank()) acc.id=id;
            String name=item.path("name").asText("");
            if(!name.isBlank()) acc.name=name;
            String args=item.path("arguments").asText("");
            if(!args.isBlank()&&(type.endsWith("done")||acc.args.length()==0)) {
              acc.args.setLength(0);
              acc.args.append(args);
            }
          }
        }
        case "response.function_call_arguments.delta" -> responseAcc(data).args.append(data.path("delta").asText(""));
        case "response.function_call_arguments.done" -> {
          ToolAcc acc=responseAcc(data);
          String args=data.path("arguments").asText("");
          if(!args.isBlank()&&acc.args.length()==0) acc.args.append(args);
        }
        case "response.completed","response.incomplete" -> {
          if(type.equals("response.incomplete")) finishReason="length";
          JsonNode response=data.path("response");
          if(response.isObject()) {
            try { completed=parseReply("responses",json,response); } catch(Exception ignored) {}
          }
        }
        case "response.failed","error" -> {
          JsonNode error=data.has("error")?data.path("error"):data.path("response").path("error");
          throw streamError(error);
        }
        default -> {
          if(data.has("error")) throw streamError(data.path("error"));
        }
      }
    }

    private void handleGemini(JsonNode data) {
      if(data.has("error")) throw streamError(data.path("error"));
      JsonNode usage=data.path("usageMetadata");
      if(usage.isObject()) {
        if(usage.has("promptTokenCount")) input=integer(usage.path("promptTokenCount"));
        if(usage.has("candidatesTokenCount")) output=integer(usage.path("candidatesTokenCount"));
      }
      JsonNode parts=data.at("/candidates/0/content/parts");
      String finish=data.at("/candidates/0/finishReason").asText("");
      if(!finish.isBlank()) noteFinishReason(finish);
      if(!parts.isArray()) return;
      for(JsonNode part:parts) {
        if(part.path("thought").asBoolean()) {
          emitThinking(part.path("text").asText(""));
          continue;
        }
        if(part.has("text")) emitText(part.path("text").asText(""));
        JsonNode call=part.path("functionCall");
        if(call.isObject()&&!call.isEmpty())
          geminiCalls.add(new ToolCall(idOr(call.path("id").asText(""),geminiCalls.size()),call.path("name").asText(""),argsObject(json,call.path("args"))));
      }
    }

    @Override public void onEvent(String event,String raw) {
      if(raw==null||raw.isBlank()) return;
      String trimmed=raw.strip();
      if(trimmed.equals("[DONE]")) return;
      JsonNode data;
      try { data=json.readTree(trimmed); }
      catch(Exception e) { throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"服务商流式响应格式不兼容"); }
      if(!data.isObject()) return;
      switch(protocol) {
        case "anthropic" -> handleAnthropic(event,data);
        case "gemini" -> handleGemini(data);
        case "responses" -> handleResponses(event,data);
        default -> handleOpenAi(data);
      }
    }

    TurnReply finish() {
      if(protocol.equals("responses")) {
        if(completed!=null&&(!completed.text().isEmpty()||!completed.toolCalls().isEmpty())) return completed;
        List<ToolCall> calls=new ArrayList<>();
        for(String key:responseOrder) {
          ToolAcc acc=responses.get(key);
          if(acc.name.isBlank()) continue;
          calls.add(new ToolCall(idOr(acc.id,calls.size()),acc.name,parseArgs(json,acc.args.toString())));
        }
        return new TurnReply(text.toString().strip(),List.copyOf(calls),input,output);
      }
      if(protocol.equals("gemini"))
        return new TurnReply(text.toString().strip(),List.copyOf(geminiCalls),input,output);
      List<ToolCall> calls=new ArrayList<>();
      List<Map.Entry<Integer,ToolAcc>> entries=new ArrayList<>(indexed.entrySet());
      entries.sort(Map.Entry.comparingByKey());
      for(Map.Entry<Integer,ToolAcc> entry:entries) {
        ToolAcc acc=entry.getValue();
        if(acc.name.isBlank()) continue;
        calls.add(new ToolCall(idOr(acc.id,calls.size()),acc.name,parseArgs(json,acc.args.toString())));
      }
      return new TurnReply(text.toString().strip(),List.copyOf(calls),input,output);
    }
  }

  TurnReply turnStream(Connection c,TurnRequest req,String session,StreamListener listener) {
    StreamListener safe=new StreamListener() {
      @Override public void thinking(String delta) {
        if(delta!=null&&!delta.isEmpty()) listener.thinking(redact(c,delta));
      }
      @Override public void text(String delta) {
        if(delta!=null&&!delta.isEmpty()) listener.text(redact(c,delta));
      }
    };
    try {
      Request r=agentRequest(c,req,true);
      var builder=HttpRequest.newBuilder(r.url()).timeout(Duration.ofSeconds(300))
          .header("Content-Type","application/json");
      headers(r,c,session).forEach((name,value)->{ if(!name.equalsIgnoreCase("Accept")) builder.header(name,value); });
      builder.header("Accept","text/event-stream").header(r.header(),r.prefix()+c.key());
      if(c.protocol().equals("anthropic"))builder.header("anthropic-version","2023-06-01");
      var response=http.send(builder.POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(r.body()))).build(),
          HttpResponse.BodyHandlers.ofInputStream());
      int code=response.statusCode();
      boolean hasTools=req.tools()!=null&&!req.tools().isEmpty();
      try(InputStream stream=response.body()) {
        if(code<200||code>=300)throw upstreamFailure(c,code,readLimited(stream,65536),hasTools);
        String contentType=response.headers().firstValue("content-type").orElse("");
        if(!contentType.toLowerCase(Locale.ROOT).contains("text/event-stream")) {
          String raw=readLimited(stream,1_048_576);
          TurnReply reply=parseReply(c.protocol(),json,json.readTree(raw));
          if(!reply.text().isEmpty()) safe.text(reply.text());
          if(reply.text().isEmpty()&&reply.toolCalls().isEmpty())
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"模型未返回可用文本或工具调用，请重试或换用支持工具调用的模型");
          return redactReply(c,reply);
        }
        StreamCollector collector=new StreamCollector(c.protocol(),safe);
        readSse(stream,collector);
        TurnReply reply=collector.finish();
        if(reply.text().isEmpty()&&reply.toolCalls().isEmpty())
          throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,collector.emptyStreamMessage());
        String text=reply.text();
        if(collector.truncated()&&!text.isEmpty()) text=text+TRUNCATED_NOTE;
        return redactReply(c,new TurnReply(text,reply.toolCalls(),reply.inputTokens(),reply.outputTokens()));
      }
    }catch(ResponseStatusException e){throw e;}
    catch(InterruptedException e){Thread.currentThread().interrupt();throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"请求已中断");}
    catch(Exception e){throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"连接超时、网络不可达或响应格式不兼容");}
  }

  TurnReply turn(Connection c, TurnRequest req, String session) {
    try {
      Request r=agentRequest(c,req);
      var builder=HttpRequest.newBuilder(r.url()).timeout(Duration.ofSeconds(120))
          .header("Content-Type","application/json").header(r.header(),r.prefix()+c.key());
      headers(r,c,session).forEach(builder::header);
      if(c.protocol().equals("anthropic"))builder.header("anthropic-version","2023-06-01");
      var response=http.send(builder.POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(r.body()))).build(),
          info->new LimitedBodySubscriber(524288));
      int code=response.statusCode();
      boolean hasTools=req.tools()!=null&&!req.tools().isEmpty();
      if(code<200||code>=300)throw upstreamFailure(c,code,new String(response.body(),StandardCharsets.UTF_8),hasTools);
      TurnReply reply=parseReply(c.protocol(),json,json.readTree(response.body()));
      if(reply.text().isEmpty()&&reply.toolCalls().isEmpty())
        throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"模型未返回可用文本或工具调用，请重试或换用支持工具调用的模型");
      return redactReply(c,reply);
    }catch(ResponseStatusException e){throw e;}
    catch(InterruptedException e){Thread.currentThread().interrupt();throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"请求已中断");}
    catch(Exception e){throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,"连接超时、网络不可达或响应格式不兼容");}
  }

  Map<String,Object> turnBody(Connection c, TurnRequest req) {
    int max=req.maxTokens()==null?DEFAULT_MAX_TOKENS:Math.max(64,Math.min(MAX_MAX_TOKENS,req.maxTokens()));
    List<ChatMessage> messages=req.messages()==null?List.of():req.messages();
    List<ToolSpec> tools=req.tools()==null?List.of():req.tools();
    String system=nonNull(req.system());
    String effort=req.thinkingEffort();
    return switch(c.protocol()) {
      case "anthropic" -> anthropicBody(c,system,messages,tools,max,effort);
      case "gemini" -> geminiBody(c,system,messages,tools,max,effort);
      case "responses" -> responsesBody(c,system,messages,tools,max,effort);
      case "openai","api-key" -> chatBody(c,system,messages,tools,max,effort);
      default -> throw new IllegalArgumentException();
    };
  }

  private Map<String,Object> chatBody(Connection c,String system,List<ChatMessage> source,List<ToolSpec> tools,int max,String effort) {
    var messages=new ArrayList<Map<String,Object>>();
    if(!system.isBlank())messages.add(Map.of("role","system","content",system));
    for(var m:source) {
      if(m==null||m.role()==null)continue;
      switch(m.role()) {
        case "user" -> messages.add(Map.of("role","user","content",nonNull(m.content())));
        case "assistant" -> {
          var item=new LinkedHashMap<String,Object>();
          item.put("role","assistant");
          var calls=m.toolCalls()==null?List.<ToolCall>of():m.toolCalls();
          if(calls.isEmpty())item.put("content",nonNull(m.content()));
          else {
            item.put("content",m.content()==null||m.content().isBlank()?null:m.content());
            var out=new ArrayList<Map<String,Object>>();
            for(var call:calls)out.add(Map.of("id",nonNull(call.id()),"type","function",
                "function",Map.of("name",nonNull(call.name()),"arguments",argJson(call.arguments()))));
            item.put("tool_calls",out);
          }
          messages.add(item);
        }
        case "tool" -> {
          var item=new LinkedHashMap<String,Object>();
          item.put("role","tool");
          item.put("tool_call_id",nonNull(m.toolCallId()));
          item.put("content",nonNull(m.content()));
          messages.add(item);
        }
        default -> {}
      }
    }
    var body=new LinkedHashMap<String,Object>();
    body.put("model",c.model());body.put("messages",messages);body.put("stream",false);body.put("max_tokens",max);
    if(effort!=null)body.put("reasoning_effort",effort);
    if(!tools.isEmpty()) {
      var defs=new ArrayList<Map<String,Object>>();
      for(var t:tools) {
        var fn=new LinkedHashMap<String,Object>();
        fn.put("name",nonNull(t.name()));fn.put("description",nonNull(t.description()));
        fn.put("parameters",schema(t));
        defs.add(Map.of("type","function","function",fn));
      }
      body.put("tools",defs);body.put("tool_choice","auto");
    }
    return body;
  }

  private Map<String,Object> responsesBody(Connection c,String system,List<ChatMessage> source,List<ToolSpec> tools,int max,String effort) {
    var input=new ArrayList<Map<String,Object>>();
    for(var m:source) {
      if(m==null||m.role()==null)continue;
      switch(m.role()) {
        case "user" -> input.add(Map.of("role","user","content",nonNull(m.content())));
        case "assistant" -> {
          if(m.content()!=null&&!m.content().isBlank())input.add(Map.of("role","assistant","content",m.content()));
          if(m.toolCalls()!=null)for(var call:m.toolCalls())
            input.add(Map.of("type","function_call","call_id",nonNull(call.id()),"name",nonNull(call.name()),"arguments",argJson(call.arguments())));
        }
        case "tool" -> input.add(Map.of("type","function_call_output","call_id",nonNull(m.toolCallId()),"output",nonNull(m.content())));
        default -> {}
      }
    }
    var body=new LinkedHashMap<String,Object>();
    body.put("model",c.model());body.put("input",input);body.put("max_output_tokens",max);body.put("store",false);
    if(effort!=null)body.put("reasoning",Map.of("effort",effort));
    if(!system.isBlank())body.put("instructions",system);
    if(!tools.isEmpty()) {
      var defs=new ArrayList<Map<String,Object>>();
      for(var t:tools) {
        var d=new LinkedHashMap<String,Object>();
        d.put("type","function");d.put("name",nonNull(t.name()));d.put("description",nonNull(t.description()));d.put("parameters",schema(t));
        defs.add(d);
      }
      body.put("tools",defs);
    }
    return body;
  }

  private Map<String,Object> anthropicBody(Connection c,String system,List<ChatMessage> source,List<ToolSpec> tools,int max,String effort) {
    var messages=new ArrayList<Map<String,Object>>();
    for(var m:source) {
      if(m==null||m.role()==null)continue;
      switch(m.role()) {
        case "user" -> appendAnthropic(messages,"user",List.of(Map.of("type","text","text",nonNull(m.content()))));
        case "assistant" -> {
          var blocks=new ArrayList<Map<String,Object>>();
          if(m.content()!=null&&!m.content().isBlank())blocks.add(Map.of("type","text","text",m.content()));
          if(m.toolCalls()!=null)for(var call:m.toolCalls())
            blocks.add(Map.of("type","tool_use","id",nonNull(call.id()),"name",nonNull(call.name()),"input",call.arguments()==null?Map.of():call.arguments()));
          if(!blocks.isEmpty())appendAnthropic(messages,"assistant",blocks);
        }
        case "tool" -> appendAnthropic(messages,"user",List.of(Map.of("type","tool_result","tool_use_id",nonNull(m.toolCallId()),"content",nonNull(m.content()))));
        default -> {}
      }
    }
    var body=new LinkedHashMap<String,Object>();
    body.put("model",c.model());body.put("max_tokens",max);body.put("messages",messages);
    if(effort!=null)body.put("output_config",Map.of("effort",effort));
    if(!system.isBlank())body.put("system",system);
    if(!tools.isEmpty()) {
      var defs=new ArrayList<Map<String,Object>>();
      for(var t:tools) {
        var d=new LinkedHashMap<String,Object>();
        d.put("name",nonNull(t.name()));d.put("description",nonNull(t.description()));d.put("input_schema",schema(t));
        defs.add(d);
      }
      body.put("tools",defs);
    }
    return body;
  }

  @SuppressWarnings("unchecked")
  private static void appendAnthropic(List<Map<String,Object>> messages,String role,List<Map<String,Object>> blocks) {
    if(!messages.isEmpty()&&role.equals(messages.get(messages.size()-1).get("role"))) {
      var content=(List<Map<String,Object>>)messages.get(messages.size()-1).get("content");
      content.addAll(blocks);
    } else {
      var content=new ArrayList<Map<String,Object>>(blocks);
      var item=new LinkedHashMap<String,Object>();item.put("role",role);item.put("content",content);messages.add(item);
    }
  }

  private Map<String,Object> geminiBody(Connection c,String system,List<ChatMessage> source,List<ToolSpec> tools,int max,String effort) {
    var contents=new ArrayList<Map<String,Object>>();
    for(var m:source) {
      if(m==null||m.role()==null)continue;
      switch(m.role()) {
        case "user" -> appendGemini(contents,"user",List.of(Map.of("text",nonNull(m.content()))));
        case "assistant" -> {
          var parts=new ArrayList<Map<String,Object>>();
          if(m.content()!=null&&!m.content().isBlank())parts.add(Map.of("text",m.content()));
          if(m.toolCalls()!=null)for(var call:m.toolCalls())
            parts.add(Map.of("functionCall",Map.of("name",nonNull(call.name()),"args",call.arguments()==null?Map.of():call.arguments())));
          if(!parts.isEmpty())appendGemini(contents,"model",parts);
        }
        case "tool" -> appendGemini(contents,"user",List.of(Map.of("functionResponse",
            Map.of("name",nonNull(m.name()),"response",Map.of("content",nonNull(m.content()))))));
        default -> {}
      }
    }
    var body=new LinkedHashMap<String,Object>();
    body.put("contents",contents);
    if(!system.isBlank())body.put("systemInstruction",Map.of("parts",List.of(Map.of("text",system))));
    var generation=new LinkedHashMap<String,Object>();
    generation.put("maxOutputTokens",max);
    if(effort!=null) {
      int wanted=switch(effort){case "low"->1024; case "medium"->4096; default->8192;};
      int budget=Math.max(256,Math.min(wanted,Math.max(256,max/2)));
      generation.put("thinkingConfig",Map.of("thinkingBudget",budget));
    }
    body.put("generationConfig",generation);
    if(!tools.isEmpty()) {
      var decls=new ArrayList<Map<String,Object>>();
      for(var t:tools) {
        var d=new LinkedHashMap<String,Object>();
        d.put("name",nonNull(t.name()));d.put("description",nonNull(t.description()));
        Map<String,Object> s=schema(t);
        if(s.get("properties") instanceof Map<?,?> props&&!props.isEmpty())d.put("parameters",s);
        decls.add(d);
      }
      body.put("tools",List.of(Map.of("functionDeclarations",decls)));
    }
    return body;
  }

  @SuppressWarnings("unchecked")
  private static void appendGemini(List<Map<String,Object>> contents,String role,List<Map<String,Object>> parts) {
    if(!contents.isEmpty()&&role.equals(contents.get(contents.size()-1).get("role"))) {
      var existing=(List<Map<String,Object>>)contents.get(contents.size()-1).get("parts");
      existing.addAll(parts);
    } else {
      var list=new ArrayList<Map<String,Object>>(parts);
      var item=new LinkedHashMap<String,Object>();item.put("role",role);item.put("parts",list);contents.add(item);
    }
  }

  static TurnReply parseReply(String protocol,ObjectMapper json,JsonNode data) {
    var text=new StringBuilder();var calls=new ArrayList<ToolCall>();
    Integer input=null,output=null;
    if(protocol.equals("anthropic")) {
      for(var block:data.path("content")) {
        String type=block.path("type").asText("");
        if(type.equals("text"))text.append(block.path("text").asText(""));
        else if(type.equals("tool_use"))calls.add(new ToolCall(idOr(block.path("id").asText(""),calls.size()),
            block.path("name").asText(""),argsObject(json,block.path("input"))));
      }
      input=integer(data.at("/usage/input_tokens"));output=integer(data.at("/usage/output_tokens"));
    } else if(protocol.equals("gemini")) {
      for(var part:data.at("/candidates/0/content/parts")) {
        if(part.path("thought").asBoolean())continue;
        if(part.has("text"))text.append(part.path("text").asText(""));
        var fc=part.path("functionCall");
        if(fc.isObject())calls.add(new ToolCall(idOr(fc.path("id").asText(""),calls.size()),
            fc.path("name").asText(""),argsObject(json,fc.path("args"))));
      }
      input=integer(data.at("/usageMetadata/promptTokenCount"));output=integer(data.at("/usageMetadata/candidatesTokenCount"));
    } else if(protocol.equals("responses")) {
      for(var item:data.path("output")) {
        String type=item.path("type").asText("");
        if(type.equals("message")) {
          for(var content:item.path("content"))if(content.path("type").asText("").equals("output_text"))text.append(content.path("text").asText(""));
        } else if(type.equals("function_call")) {
          calls.add(new ToolCall(idOr(firstNonBlank(item.path("call_id").asText(""),item.path("id").asText("")),calls.size()),
              item.path("name").asText(""),parseArgs(json,item.path("arguments").asText(""))));
        }
      }
      input=integer(data.at("/usage/input_tokens"));output=integer(data.at("/usage/output_tokens"));
    } else {
      var message=data.at("/choices/0/message");
      text.append(contentText(message.path("content")));
      for(var tc:message.path("tool_calls")) {
        calls.add(new ToolCall(idOr(tc.path("id").asText(""),calls.size()),tc.at("/function/name").asText(""),
            parseArgs(json,tc.at("/function/arguments").asText(""))));
      }
      input=integer(data.at("/usage/prompt_tokens"));output=integer(data.at("/usage/completion_tokens"));
    }
    return new TurnReply(text.toString().strip(),List.copyOf(calls),input,output);
  }

  private static String contentText(JsonNode node) {
    if(node==null||node.isMissingNode()||node.isNull())return "";
    if(node.isTextual())return node.asText("");
    if(node.isArray()) {
      var text=new StringBuilder();
      for(var part:node)text.append(part.path("text").asText(""));
      return text.toString();
    }
    return node.asText("");
  }

  private static Map<String,Object> parseArgs(ObjectMapper json,String raw) {
    if(raw==null||raw.isBlank())return Map.of();
    try {
      JsonNode node=json.readTree(raw);
      if(node.isObject())return json.convertValue(node,new TypeReference<LinkedHashMap<String,Object>>(){});
    }catch(Exception ignored){}
    return Map.of();
  }

  private static Map<String,Object> argsObject(ObjectMapper json,JsonNode node) {
    if(node==null||node.isMissingNode()||node.isNull())return Map.of();
    if(node.isTextual())return parseArgs(json,node.asText(""));
    if(node.isObject())return json.convertValue(node,new TypeReference<LinkedHashMap<String,Object>>(){});
    return Map.of();
  }

  private Map<String,Object> schema(ToolSpec t) {
    return t.inputSchema()==null?Map.of("type","object","properties",Map.of()):t.inputSchema();
  }

  private String argJson(Map<String,Object> args) {
    if(args==null||args.isEmpty())return "{}";
    try{return json.writeValueAsString(args);}catch(Exception e){return "{}";}
  }

  private static String idOr(String raw,int index){return raw==null||raw.isBlank()?"call_"+index:raw;}
  private static String firstNonBlank(String a,String b){return a!=null&&!a.isBlank()?a:b;}
  private static String nonNull(String value){return value==null?"":value;}
  private static Integer integer(JsonNode node){return node!=null&&node.isNumber()?node.asInt():null;}
}
