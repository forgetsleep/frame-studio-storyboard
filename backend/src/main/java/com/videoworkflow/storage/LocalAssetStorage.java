package com.videoworkflow.storage;

import java.io.*;
import java.nio.file.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.*;
import org.springframework.stereotype.Component;
import com.videoworkflow.service.WorkflowService;

@Component
public class LocalAssetStorage implements AssetStorage {
  private final Path root;
  public LocalAssetStorage(@Value("${app.upload-dir:./uploads}") String root){this.root = Path.of(root).toAbsolutePath().normalize();}
  private Path path(String id){
    if (!id.matches("[a-zA-Z0-9-]{1,36}"))
    throw WorkflowService.missing();
    Path path = root.resolve(id).normalize();if (!path.startsWith(root))
    throw WorkflowService.missing();return path;
  }
  public void store(String id, InputStream input)throws IOException{Files.createDirectories(root);Files.copy(input, path(id));}
  public void delete(String id)throws IOException{Files.deleteIfExists(path(id));}
  public Resource resource(String id)throws IOException{var path = path(id);if (!Files.isRegularFile(path))
    throw WorkflowService.missing();return new FileSystemResource(path);}
  public long size(String id)throws IOException{return Files.size(path(id));}
}
