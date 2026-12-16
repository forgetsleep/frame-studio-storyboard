package com.videoworkflow.exception;

import java.util.Map;
import org.springframework.http.*;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice
public class ApiErrors {
  @ExceptionHandler(org.springframework.web.multipart.MaxUploadSizeExceededException.class)
  public ResponseEntity<Map<String, String>> tooLarge() {
    return ResponseEntity.status(413).body(Map.of("message", "文件或请求超过大小限制，单文件最多50MB"));
  }
  @ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
  public ResponseEntity<Map<String, String>> integrity() {
    return ResponseEntity.status(409).body(Map.of("message", "数据发生冲突，请刷新后重试"));
  }
  @ExceptionHandler(java.io.IOException.class)
  public ResponseEntity<Map<String, String>> storage() {
    return ResponseEntity.status(500).body(Map.of("message", "文件读写失败，请检查存储目录"));
  }
  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<Map<String, String>> validation(MethodArgumentNotValidException error) {
    var field = error.getBindingResult().getFieldErrors().get(0);
    return ResponseEntity.badRequest()
      .body(Map.of("message", field.getField() + ": " + field.getDefaultMessage()));
  }
  @ExceptionHandler( {
        org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class, org.springframework.web.bind.MissingServletRequestParameterException.class
      }
  )
  public ResponseEntity<Map<String, String>> query() {
    return ResponseEntity.badRequest().body(Map.of("message", "请提供有效的查询参数，日期格式为YYYY-MM-DD"));
  }
  @ExceptionHandler(HttpMessageNotReadableException.class)
  public ResponseEntity<Map<String, String>> unreadable() {
    return ResponseEntity.badRequest().body(Map.of("message", "请求格式、日期或状态值不正确"));
  }
  @ExceptionHandler(ResponseStatusException.class)
  public ResponseEntity<Map<String, String>> business(ResponseStatusException error) {
    return ResponseEntity.status(error.getStatusCode())
      .body(Map.of("message", error.getReason() == null ? "请求失败" : error.getReason()));
  }
}
