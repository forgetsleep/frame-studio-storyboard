package com.videoworkflow.service;

import com.videoworkflow.entity.AiJob;
import com.videoworkflow.repository.AiJobRepository;
import com.videoworkflow.provider.*;
import com.videoworkflow.dto.CreationDtos.*;
import com.videoworkflow.repository.ProjectRepository;
import jakarta.annotation.PreDestroy;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.*;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.security.core.context.*;
import org.springframework.context.event.EventListener;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AiJobService {
  @jakarta.persistence.PersistenceContext private jakarta.persistence.EntityManager em;
  private final AiJobRepository jobs;
  private final CreationService creation;
  private final AccessService access;
  private final ProjectRepository projects;
  private final AiProvider provider;
  private final StudioModels studio;
  private final TransactionTemplate tx;
  private final ThreadPoolExecutor executor = new ThreadPoolExecutor(2,
      2,
      30,
      TimeUnit.SECONDS,
      new ArrayBlockingQueue<>(8),
      r-> {
        var t = new Thread(r,"creation-ai");t.setDaemon(true);return t;
      }
      , new ThreadPoolExecutor.AbortPolicy());
  private final Map<String, FutureTask<Void>> active = new ConcurrentHashMap<>();
  private static final List<String> RUNNING = List.of("QUEUED","RUNNING");
  public static final String SYSTEM = "你是短视频创作助手。只返回符合以下结构的JSON对象，不要Markdown，不要额外字段。"+
  "{titles:[标题候选],positioning:内容定位,hook:开场钩子,advice:创作建议,script:完整脚本,"+
  "shots:[{id:稳定英文数字标识,order:从1连续递增,visual:画面,framing:景别,spoken:口播,subtitle:字幕,durationSeconds:整数秒}],"+
  "assetNeeds:[{description:素材需求,status:TO_SHOOT或TO_SOURCE}],productionAdvice:制作建议}。"+
  "所有文本用字符串。titles 1-5条，shots和assetNeeds各1-40条，分镜总时长不超过1800秒。"+
  "修订保留未改变镜头的id。不要虚构素材ID、制作任务或工具执行结果。输出仅为待人工确认草稿。平台建议不是官方规则。";
  public AiJobService(AiJobRepository jobs,
      CreationService creation,
      AccessService access,
      ProjectRepository projects,
      AiProvider provider, StudioModels studio,
      PlatformTransactionManager manager) {
    this.jobs = jobs;
    this.creation = creation;
    this.access = access;
    this.projects = projects;
    this.provider = provider;
    this.studio = studio;
    this.tx = new TransactionTemplate(manager);
  }
  public record Configuration(boolean configured, String provider, List<StudioModels.Choice> choices) {}

  public Configuration configuration() {
    if (studio.enabled()) return new Configuration(true, "ollama", studio.choices(access.manager()));
    return new Configuration(provider.configured(), provider.name(), List.of());
  }

  public record JobView(
      String id,
      String status,
      String resultPlanId,
      String message,
      String provider,
      String model
  ) {
  }
  private JobView view(AiJob j) {
    return new JobView(j.id, j.status, j.resultPlanId, j.message, j.provider, j.model);
  }
  @Transactional public JobView submit(String id, Generation input) {
    var project = access.lock(id);
    access.requireEdit(project);
    String actor = access.auth.current().id;
    var duplicate = jobs.findByProjectIdAndActorIdAndRequestKey(id, actor, input.requestKey());
    if (duplicate.isPresent())
      return view(duplicate.get());
    var snapshot = creation.snapshot(id, input);
    if (jobs.existsByProjectIdAndStatusIn(id, RUNNING))
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"本项目已有AI任务，请等待或取消后重试");
    var j = new AiJob();
    j.projectId = id;
    j.actorId = actor;
    j.requestKey = input.requestKey();
    j.status = "QUEUED";
    var choice = studio.enabled() ? studio.select(input.provider(), access.manager()) : null;
    if (choice == null && input.provider() != null && !input.provider().equals(provider.name()))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"模型配置已变化，请刷新");
    j.provider = choice == null ? provider.name() : choice.id();
    j.model = choice == null ? provider.model() : choice.model();
    j.inputSnapshot = creation.encode(snapshot);
    jobs.saveAndFlush(j);
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(SecurityContextHolder.getContext().getAuthentication());
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
          @Override public void afterCommit() {
            enqueue(j.id, context, choice);
          }
        }
    );
    return view(j);
  }
  private void enqueue(String jobId, SecurityContext context, StudioModels.Choice choice) {
    var future = new FutureTask<Void>(()-> {
          SecurityContextHolder.setContext(context);try {
            execute(jobId, choice);
          }
          finally {
            SecurityContextHolder.clearContext();active.remove(jobId);
          }
          return null;
        }
    );
    active.put(jobId, future);
    try {
      executor.execute(future);
    }
    catch (RejectedExecutionException e) {
      active.remove(jobId);
      fail(jobId,"AI队列已满，请稍后重试");
    }
  }
  private void execute(String jobId, StudioModels.Choice choice) {
    Snapshot snapshot = tx.execute(status-> {
          var j = jobs.findById(jobId).orElseThrow();projects.lockById(j.projectId).orElseThrow();em.refresh(j);
          if (!j.status.equals("QUEUED"))
            return null;j.status = "RUNNING";jobs.save(j);return creation.decode(j.inputSnapshot, Snapshot.class);
        }
    );
    if (snapshot == null)
      return;
    try {
      String raw = null;
      for (int attempt = 0;attempt<2;attempt++) {
        try {
          String payload = creation.encode(new ProviderInput(snapshot.brief(), snapshot.basePlan(), snapshot.feedback()));
          raw = choice == null ? provider.generate(SYSTEM, payload) : studio.generate(choice, SYSTEM, payload);
          break;
        }
        catch (ProviderFailure e) {
          if (!e.retryable() || attempt == 1)
            throw e;
        }
      }
      Plan plan = creation.decode(raw, Plan.class);
      creation.validate(plan);
      tx.executeWithoutResult(status-> {
            var j = jobs.findById(jobId).orElseThrow();projects.lockById(j.projectId).orElseThrow();em.refresh(j);
            if (!j.status.equals("RUNNING"))
              return;
            j.resultPlanId = creation.acceptAi(j.projectId, snapshot, plan);j.status = "SUCCEEDED";j.message = "已保存独立草稿，请负责人审阅确认";jobs.save(j);
          }
      );
    }
    catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      fail(jobId,"任务已中断；可重新生成或手动继续");
    }
    catch (ProviderFailure e) {
      fail(jobId, e.getMessage());
    }
    catch (Exception e) {
      fail(jobId,"AI结构校验失败，或项目状态/权限已变化；原方案保留，请检查后重试");
    }
  }
  private void fail(String id, String message) {
    tx.executeWithoutResult(status-> {
          var j = jobs.findById(id).orElseThrow();projects.lockById(j.projectId).orElseThrow();em.refresh(j);
          if (RUNNING.contains(j.status)) {
            j.status = "FAILED";j.message = message;jobs.save(j);
          }
        }
    );
  }
  public JobView get(String id) {
    var j = jobs.findById(id).orElseThrow(WorkflowService::missing);
    access.read(j.projectId);
    return view(j);
  }
  @Transactional public JobView cancel(String id) {
    var j = jobs.findById(id).orElseThrow(WorkflowService::missing);
    var p = access.lock(j.projectId);
    em.refresh(j);
    access.requireEdit(p);
    if (!access.manages(p) && !j.actorId.equals(access.auth.current().id))
      throw new ResponseStatusException(HttpStatus.FORBIDDEN,"仅发起人或负责人可取消");
    if (RUNNING.contains(j.status)) {
      j.status = "CANCELLED";
      j.message = "用户已取消，原方案不变";
      jobs.save(j);
      var f = active.remove(id);
      if (f != null)f.cancel(true);
    }
    return view(j);
  }
  @EventListener(ApplicationReadyEvent.class) @Transactional public void recover() {
    for (var j:jobs.findByStatusIn(RUNNING)) {
      j.status = "FAILED";
      j.message = "服务重启中断了任务；未自动重试或扣费，请手动重新提交";
      jobs.save(j);
    }
  }
  @PreDestroy public void close() {
    executor.shutdownNow();
  }
}
