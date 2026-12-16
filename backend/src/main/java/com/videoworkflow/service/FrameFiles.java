package com.videoworkflow.service;


import com.videoworkflow.entity.FrameAsset;
import com.videoworkflow.storage.AssetStorage;
import java.io.*;
import java.util.*;
import java.security.*;
import java.awt.image.BufferedImage;
import javax.imageio.ImageIO;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Component
public class FrameFiles {
  final AssetStorage disk;


  public FrameFiles(AssetStorage disk) {
    this.disk = disk;

  }

  private boolean valid(String type, byte[] header) {
    String s = new String(header, java.nio.charset.StandardCharsets.ISO_8859_1);
    return switch (type) {
      case "image/png" -> s.startsWith("\211PNG\r\n\032\n");
      case "image/jpeg" -> s.startsWith("\377\330\377");
      case "image/gif" -> s.startsWith("GIF8");
      case "image/webp" -> s.startsWith("RIFF") && s.startsWith("WEBP",8);
      case "audio/wav", "audio/x-wav" -> s.startsWith("RIFF") && s.startsWith("WAVE",8);
      case "audio/mpeg", "audio/aac" -> s.startsWith("ID3") ||
          header.length > 1 && header[0] == -1 && (header[1] & 224) == 224;
      case "audio/ogg", "video/ogg" -> s.startsWith("OggS");
      case "audio/flac" -> s.startsWith("fLaC");
      case "audio/mp4", "audio/x-m4a", "video/mp4", "video/quicktime" -> s.startsWith("ftyp",4);
      case "video/webm", "audio/webm" -> s.startsWith("\032\105\337\243");
      case "application/pdf" -> s.startsWith("%PDF-");
      case "application/zip", "application/x-zip-compressed" -> s.startsWith("PK\003\004");
      case "text/plain" -> !s.contains("\0");
      case "application/json" -> s.stripLeading().startsWith("{");
      default -> false;
    };
  }

  public void store(FrameAsset a, MultipartFile file) {
    try (var stream = new BufferedInputStream(file.getInputStream())) {
      stream.mark(32);
      if (file.isEmpty() || !valid(a.mime, stream.readNBytes(32)))
        throw new ResponseStatusException(BAD_REQUEST,"文件内容与格式不符或不支持");
      stream.reset();
      var digest = MessageDigest.getInstance("SHA-256");
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        public void afterCompletion(int status) {
          if (status == STATUS_ROLLED_BACK) {
            cleanup(a.id);
            if (a.thumbnail != null) cleanup(a.thumbnail);
          }
        }
      });
      disk.store(a.id, new DigestInputStream(stream,digest));
      a.checksum = HexFormat.of().formatHex(digest.digest());
      if (a.mime.startsWith("image/") && !a.mime.equals("image/webp")) thumbnail(a);
    } catch (IOException | GeneralSecurityException e) {
      throw new ResponseStatusException(BAD_REQUEST,"无法写入文件或图片损坏",e);
    }
  }

  private void cleanup(String key) {
    try { disk.delete(key); }
    catch (IOException e) { org.slf4j.LoggerFactory.getLogger(getClass()).warn("清理失败 {}",key,e); }
  }

  private void thumbnail(FrameAsset asset) throws IOException {
    try (var source = disk.resource(asset.id).getInputStream();
         var input = ImageIO.createImageInputStream(source)) {
      var readers = ImageIO.getImageReaders(input);
      if (!readers.hasNext()) throw new IOException();
      var reader = readers.next();
      try {
        reader.setInput(input);
        int w = reader.getWidth(0), h = reader.getHeight(0);
        if ((long) w*h > 64000000) throw new IOException();
        var options = reader.getDefaultReadParam();
        int scale = Math.max(1,(Math.max(w,h)+383)/384);
        options.setSourceSubsampling(scale,scale,0,0);
        BufferedImage thumb = reader.read(0,options);
        var buffer = new ByteArrayOutputStream();
        ImageIO.write(thumb,"png",buffer);
        asset.thumbnail = UUID.randomUUID().toString();
        disk.store(asset.thumbnail,new ByteArrayInputStream(buffer.toByteArray()));
      } finally { reader.dispose(); }
    }
  }
}
