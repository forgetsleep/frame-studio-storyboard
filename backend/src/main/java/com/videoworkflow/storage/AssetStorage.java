package com.videoworkflow.storage;

import java.io.*;
import org.springframework.core.io.Resource;

public interface AssetStorage {
  void store(String id, InputStream input) throws IOException;
  void delete(String id) throws IOException;
  Resource resource(String id) throws IOException;
  long size(String id) throws IOException;
}
