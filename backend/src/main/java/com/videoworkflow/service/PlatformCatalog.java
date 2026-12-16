package com.videoworkflow.service;

import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
public class PlatformCatalog {
  private final List<String> platforms;
  public PlatformCatalog(@Value("${app.creation.platforms:抖音,小红书,视频号,B站,其他}") List<String> platforms) {
    this.platforms = List.copyOf(platforms);
  }
  public List<String> list() {
    return platforms;
  }
  public void require(String platform) {
    if (!platforms.contains(platform))
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"请选择当前配置的目标平台；这不表示已发布");
  }
}
