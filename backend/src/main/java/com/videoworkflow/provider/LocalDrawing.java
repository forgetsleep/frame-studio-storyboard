package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.concurrent.*;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Component
public class LocalDrawing {
  public static final String NAME = "本机 SDXL";
  private final ObjectMapper json;
  private final Semaphore slot = new Semaphore(1);
  private final Path python = Path.of(System.getProperty("user.home"),"FrameStudioAI/venv/bin/python");
  private final Path worker = Path.of("../scripts/sdxl/render.py").toAbsolutePath().normalize();
  private final HttpClient http = HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
      .connectTimeout(Duration.ofSeconds(1)).build();

  private final boolean enabled;

  public LocalDrawing(ObjectMapper json,
      @org.springframework.beans.factory.annotation.Value("${app.ai.local-drawing:false}") boolean enabled) {
    this.json = json;
    this.enabled = enabled;
  }

  public boolean ready() {
    if (!enabled || !Files.isExecutable(python) || !Files.isRegularFile(worker)) return false;
    try {
      var uri = URI.create("http://127.0.0.1:8188/api/object_info/CheckpointLoaderSimple");
      var response = http.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(2)).build(),
          info -> new LimitedBodySubscriber(500000));
      var names = json.readTree(response.body()).at("/CheckpointLoaderSimple/input/required/ckpt_name/0");
      for (var name : names) if ("sd_xl_base_1.0.safetensors".equals(name.asText())) return true;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    } catch (IOException ignored) {}
    return false;
  }

  public String render(StoryboardImages.Input input, boolean edit) {
    var p = input.payload();
    if (!input.confirmed() || p == null || p.count()!=1 || p.prompt()==null ||
        p.prompt().length()>5000 || (p.edit()!=null && p.edit().length()>3000) ||
        (p.negative()!=null && p.negative().length()>2000) ||
        (p.prompt().isBlank() && (p.edit()==null || p.edit().isBlank())) ||
        (p.ratio()!=null && !p.ratio().matches("[1-9][0-9]{0,4}:[1-9][0-9]{0,4}")) ||
        edit!=(p.image()!=null) || (edit && (p.image().length()>12000000 || !p.image().startsWith("data:image/"))))
      throw new ResponseStatusException(BAD_REQUEST,"请检查镜头描述、底图及画幅");
    if (p.strength()!=null && (!Double.isFinite(p.strength()) || p.strength()<0.2 || p.strength()>1.0))
      throw new ResponseStatusException(BAD_REQUEST,"重绘强度需要在 20% 到 100% 之间");
    if ((p.framing()!=null && p.framing().length()>64) || (p.angle()!=null && p.angle().length()>64))
      throw new ResponseStatusException(BAD_REQUEST,"请检查景别和机位");
    var a=p.area();
    if (a!=null && !a.isEmpty() && (!edit || a.size()!=4 ||
        a.stream().anyMatch(x->x==null || !Double.isFinite(x) || x<0 || x>=100) ||
        a.get(0)+a.get(2)>99 || a.get(1)+a.get(3)>99))
      throw new ResponseStatusException(BAD_REQUEST,"请重新框选重绘范围");
    var outline = p.outline();
    if (outline != null && !outline.isEmpty() && (a == null || a.isEmpty() ||
        outline.size() < 6 || outline.size() > 4096 || outline.size()%2 != 0 ||
        outline.stream().anyMatch(v -> v == null || !Double.isFinite(v) || v < 0 || v > 100)))
      throw new ResponseStatusException(BAD_REQUEST,"请重新圈选物体");
    if ((p.continuity()!=null && p.continuity().length()>1500) ||
        (p.references()!=null && (p.references().size()>1 ||
         p.references().stream().anyMatch(r -> r==null || r.length()>12000000 || !r.startsWith("data:image/")))))
      throw new ResponseStatusException(BAD_REQUEST,"请检查首镜图片和人物描述");
    if (!slot.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS,"本机正在绘图，请稍后再试");
    try {
      if (!ready()) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"请先启动本机 ComfyUI 并加载 SDXL");
      var process = new ProcessBuilder(python.toString(),"-I",worker.toString())
          .redirectError(ProcessBuilder.Redirect.DISCARD).start();
      try {
        var output = CompletableFuture.supplyAsync(() -> {
          try { return process.getInputStream().readNBytes(20000000); }
          catch (IOException ex) { throw new UncheckedIOException(ex); }
        });
        try (var stdin=process.getOutputStream()) { json.writeValue(stdin,p); }
        if (!process.waitFor(285,TimeUnit.SECONDS)) throw new IOException();
        if (process.exitValue()==12)
          throw new ResponseStatusException(SERVICE_UNAVAILABLE,"本机参考图模型未就绪，请检查 ComfyUI 扩展与权重");
        if (process.exitValue()==13)
          throw new ResponseStatusException(SERVICE_UNAVAILABLE,"当前构图控制模型不可用，请关闭保留构图后重试");
        if (process.exitValue()!=0) throw new IOException();
        byte[] bytes=output.join();
        String image=new String(bytes,java.nio.charset.StandardCharsets.US_ASCII).strip();
        if (bytes.length>=20000000 || !image.startsWith("data:image/png;base64,")) throw new IOException();
        return image;
      } finally { if (process.isAlive()) process.destroyForcibly(); }
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ResponseStatusException(SERVICE_UNAVAILABLE,"绘图中断");
    } catch (IOException | CompletionException e) {
      throw new ResponseStatusException(BAD_GATEWAY,"本地绘图失败，请检查 Qwen3 4B、ComfyUI 和底图尺寸");
    } finally { slot.release(); }
  }
}
