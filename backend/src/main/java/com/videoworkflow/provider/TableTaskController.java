package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.videoworkflow.entity.*;
import com.videoworkflow.repository.*;
import com.videoworkflow.service.*;
import jakarta.annotation.PreDestroy;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.scheduling.annotation.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@EnableScheduling
@RequestMapping("/api/me/agent-chats/tasks")
public class TableTaskController {
  private final TableTasks tasks;
  private final AgentChatRepository chats;
  private final AuthService auth;
  private final SpaceAccess access;
  private final FrameWorkspaceRepository spaces;
  private final WorkspaceMembers members;
  private final FrameItemRepository items;
  private final TransactionTemplate tx;
  private final TableBatches batches;
  private final ObjectMapper json;
  private final ExecutorService pool=Executors.newFixedThreadPool(2);
  private final Map<String,FutureTask<Void>> active=new ConcurrentHashMap<>();

  TableTaskController(TableTasks tasks, AgentChatRepository chats, AuthService auth, SpaceAccess access,
      FrameWorkspaceRepository spaces,WorkspaceMembers members,FrameItemRepository items,
      TransactionTemplate tx,TableBatches batches,ObjectMapper json){
    this.tasks=tasks;this.chats=chats;this.auth=auth;this.access=access;this.spaces=spaces;
    this.members=members;this.items=items;this.tx=tx;this.batches=batches;this.json=json;
  }

  private String space(){return tx.execute(s->access.current().id);}
  private TableTask mine(String id){
    String user=auth.current().id, workspace=space();
    return tasks.findById(id).filter(t->user.equals(t.accountId)&&workspace.equals(t.workspaceId))
        .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"任务不存在"));
  }
  private void authorize(TableTask t){
    tx.executeWithoutResult(s->{
      var space=spaces.findById(t.workspaceId).orElseThrow();
      var chat=chats.findById(t.chatId).orElseThrow(()->new ResponseStatusException(NOT_FOUND,"请先保存对话"));
      boolean allowed=t.accountId.equals(chat.accountId)&&t.workspaceId.equals(chat.workspaceId);
      try {
        var saved=json.readTree(chat.content);
        allowed &= "write".equals(saved.path("scope").path("grants").path(t.projectId).asText());
      } catch(Exception e){allowed=false;}
      var project=items.load(FrameProject.class,space).get(t.projectId);
      if(project==null||project.archivedAt!=null)allowed=false;
      if(allowed&&!space.proprietor().id.equals(t.accountId)){
        var member=members.findByWorkspaceAndAccountId(space,t.accountId);
        allowed=space.team()&&member!=null&&("ADMIN".equals(member.permission)||
            t.accountId.equals(project.leaderId)||project.participants.contains(t.accountId));
      }
      if(!allowed)throw new ResponseStatusException(FORBIDDEN,"请检查项目权限和对话工作范围");
    });
  }
  @GetMapping
  List<TableTasks.Summary> list(){
    return tasks.findByAccountIdAndWorkspaceIdOrderByCreatedAtDesc(auth.current().id,space());
  }

  @GetMapping("/{id}")
  ObjectNode detail(@PathVariable String id)throws Exception{
    var t=mine(id);
    authorize(t);
    return (ObjectNode)json.readTree(t.payload).get("job");
  }

  @PostMapping
  synchronized Map<String,String> start(@RequestBody ObjectNode input){
    var t=new TableTask();
    t.accountId=auth.current().id;
    t.workspaceId=space();
    t.chatId=input.path("chatId").asText();
    t.projectId=input.path("projectId").asText();
    t.title=input.path("title").asText("分镜表");
    if(t.title.length()>240)t.title=t.title.substring(0,240);
    authorize(t);
    try{ t.total=batches.validate(input); }
    catch(IllegalArgumentException e){throw new ResponseStatusException(BAD_REQUEST,e.getMessage());}
    t.completed=input.path("job").path("completed").asInt();
    t.payload=input.toString();
    if(t.payload.length()>5000000)throw new ResponseStatusException(PAYLOAD_TOO_LARGE,"任务过大，请缩小范围");
    t.status=t.completed==t.total?"ready":"running";
    if(list().stream().anyMatch(x->x.getChatId().equals(t.chatId)))
      throw new ResponseStatusException(CONFLICT,"此对话已有待处理任务");
    tasks.saveAndFlush(t);
    return Map.of("id",t.id);
  }

  @PostMapping("/{id}/{action}")
  synchronized Map<String,String> control(@PathVariable String id,@PathVariable String action){
    var t=mine(id);
    if("cancel".equals(action)||("collect".equals(action)&&"ready".equals(t.status))){
      tasks.delete(t);
    }else if("pause".equals(action)&&"running".equals(t.status)){
      t.status="paused";
      tasks.saveAndFlush(t);
    }else if("resume".equals(action)&&Set.of("failed","paused").contains(t.status)){
      authorize(t);
      t.status="running"; t.failure=null;
      tasks.saveAndFlush(t);
    }else throw new ResponseStatusException(CONFLICT,"任务状态已变化，请刷新");
    var worker=active.remove(id);
    if(worker!=null)worker.cancel(true);
    return Map.of("id",id);
  }

  // Single-server dispatcher. Never hold a transaction during an upstream request.
  @Scheduled(fixedDelay=800)
  synchronized void dispatch(){
    if(active.size()>=2)return;
    for(var id:tasks.running()){
      if(active.size()>=2)break;
      var worker=new FutureTask<Void>(()->{process(id);return null;}){
        @Override protected void done(){active.remove(id,this);}
      };
      if(active.putIfAbsent(id,worker)==null)pool.execute(worker);
    }
  }

  private void process(String id){
    var t=tasks.findById(id).orElse(null);
    if(t==null||!"running".equals(t.status))return;
    try{
      authorize(t);
      var data=(ObjectNode)json.readTree(t.payload);
      for(int attempt=0;;attempt++){
        if(Thread.currentThread().isInterrupted())return;
        try{batches.next(t.accountId,data,attempt>0);break;}
        catch(IllegalArgumentException|com.fasterxml.jackson.core.JsonProcessingException bad){
          if(attempt!=0)throw bad;
          data=(ObjectNode)json.readTree(t.payload);
        }
      }
      if(Thread.currentThread().isInterrupted())return;
      String payload=data.toString();
      if(payload.length()>5000000)throw new IllegalArgumentException("任务超过保存容量，请缩小范围");
      t.payload=payload;
      if(++t.completed==t.total)t.status="ready";
    }catch(Exception e){
      t.status="failed";
      t.failure=e instanceof ResponseStatusException r && r.getReason()!=null && r.getStatusCode().value()==403
          ?"工作范围或项目权限已变化":e instanceof IllegalArgumentException && e.getMessage()!=null&&e.getMessage().length()<70
          ?e.getMessage():"本批生成失败，请检查模型连接并继续";
    }
    synchronized(this){
      // Ignore responses from before a pause, cancellation or subsequent resume.
      var current=tasks.findById(id).orElse(null);
      if(!Thread.currentThread().isInterrupted()&&current!=null&&Objects.equals(current.revision,t.revision))
        tasks.saveAndFlush(t);
    }
  }
  @PreDestroy void shutdown(){pool.shutdownNow();}
}
