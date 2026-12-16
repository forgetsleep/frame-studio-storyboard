package com.videoworkflow.service;

import org.springframework.stereotype.Service;
import com.videoworkflow.repository.AssetRepository;
import com.videoworkflow.entity.Asset;
import com.videoworkflow.repository.VideoRepository;
import com.videoworkflow.entity.Project;
import com.videoworkflow.enums.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.springframework.core.io.*;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
public class AssetService {
  public final AssetRepository assets;
  public final PipelineService pipeline;
  public final VideoRepository videos;
  private final com.videoworkflow.storage.AssetStorage storage;
  private final AssetAccessService assetAccess;
  AssetService(
      AssetRepository assets, AssetAccessService assetAccess, PipelineService pipeline, VideoRepository videos, com.videoworkflow.storage.AssetStorage storage) {
    this.assets = assets;
    this.assetAccess = assetAccess;
    this.pipeline = pipeline;
    this.videos = videos;
    this.storage = storage;
  }
  public List<Asset> list(String id) {
    pipeline.access().read(id);
    return assets.findByProjectIdOrderByCreatedAtDesc(id);
  }
  @Transactional
  public Asset upload(String id, MultipartFile file)
  throws IOException {
    Project p = pipeline.access().lock(id);
    pipeline.requireMutable(p);
    if (file.isEmpty() || file.getSize() > 50L * 1024 * 1024)
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "文件应在1字节至50MB之间");
    String name = Optional.ofNullable(file.getOriginalFilename()).orElse("file").replace('\\', '/');
    name = name.substring(name.lastIndexOf('/') + 1);
    if (name.length() > 200 || name.isBlank() || name.chars().anyMatch(c -> c < 32))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "文件名称不合法或过长");
    byte[] head;
    try (InputStream in = file.getInputStream()) {
      head = in.readNBytes(16);
    }
    String type = type(head, name);
    Asset asset = new Asset();
    asset.projectId = id;
    asset.originalName = name;
    asset.mediaType = type;
    asset.byteSize = file.getSize();
    asset.uploaderId = pipeline.access().auth.current().id;
    asset.uploader = pipeline.access().auth.current().displayName;
    try (InputStream in = file.getInputStream()) {
      storage.store(asset.id, in);
    }
    catch (IOException ex) {
      storage.delete(asset.id);
      throw ex;
    }
    try {
      assets.saveAndFlush(asset);
      pipeline.event(id, "上传素材", name);
    }
    catch (RuntimeException ex) {
      storage.delete(asset.id);
      throw ex;
    }
    // Clean up an uploaded file if the enclosing transaction fails at commit.
    org.springframework.transaction.support.TransactionSynchronizationManager
      .registerSynchronization(
        new org.springframework.transaction.support.TransactionSynchronization() {
          @Override
          public void afterCompletion(int status) {
            if (status != STATUS_COMMITTED)
              try {
              storage.delete(asset.id);
            }
            catch (IOException ignored) {
            }
          }
        }
    );
    return asset;
  }
  private String type(byte[] b, String name) {
    String n = name.toLowerCase(Locale.ROOT);
    String ascii = new String(b, StandardCharsets.ISO_8859_1);
    if (n.endsWith(".mp4") && b.length >= 12 && ascii.substring(4, 8).equals("ftyp"))
      return "video/mp4";
    if (n.endsWith(".webm") && b.length >= 4 && (b[0] & 255) == 0x1a && (b[1] & 255) == 0x45 && (b[2] & 255) == 0xdf && (b[3] & 255) == 0xa3) return "video/webm";
    if (n.endsWith(".png") && b.length >= 8 && Arrays.equals(Arrays.copyOf(b, 8), new byte[] {
          (byte) 137, 80, 78, 71, 13, 10, 26, 10
        }
    ))
    return "image/png";
    if ((n.endsWith(".jpg") || n.endsWith(".jpeg")) && b.length >= 3 && (b[0] & 255) == 255 && (b[1] & 255) == 216 && (b[2] & 255) == 255) return "image/jpeg";
    if (n.endsWith(".webp") && ascii.startsWith("RIFF") && ascii.length() >= 12 && ascii.substring(8, 12).equals("WEBP")) return "image/webp";
    if (n.endsWith(".pdf") && ascii.startsWith("%PDF-")) return "application/pdf";
    if (n.endsWith(".txt")) return "text/plain";
    throw new ResponseStatusException(
        HttpStatus.BAD_REQUEST, "支持MP4、WebM、PNG、JPG、WebP、PDF和TXT，请检查文件类型");
  }
  public ResponseEntity<Resource> file(String id) throws IOException {
    Asset a = assetAccess.read(id);
    var resource = storage.resource(a.id);
    boolean inline = a.mediaType.startsWith("image/") || a.mediaType.startsWith("video/");
    return ResponseEntity.ok()
      .contentType(MediaType.parseMediaType(a.mediaType))
      .contentLength(storage.size(a.id))
      .header("X-Content-Type-Options", "nosniff")
      .header("Cache-Control", "private, no-store")
      .header(
        HttpHeaders.CONTENT_DISPOSITION, (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
          .filename(a.originalName, StandardCharsets.UTF_8)
          .build()
          .toString())
      .body(resource);
  }
}
