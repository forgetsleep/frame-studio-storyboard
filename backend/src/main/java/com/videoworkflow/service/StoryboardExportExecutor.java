package com.videoworkflow.service;

import com.videoworkflow.dto.CreationDtos.Plan;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;

@Component
public class StoryboardExportExecutor implements ToolExecutor {
  public String id() {
    return "storyboard-csv";
  }
  public String filename() {
    return "storyboard.csv";
  }
  private String cell(String value) {
    // Spreadsheets must not treat AI or user text as a formula when the CSV is opened.
    if (!value.stripLeading().isEmpty() && "=+-@".indexOf(value.stripLeading().charAt(0)) >= 0) {
      value = "'" + value;
    }
    return "\""+value.replace("\"","\"\"")+"\"";
  }
  public byte[] execute(Plan plan) {
    var out = new StringBuilder("\uFEFF镜头ID,顺序,画面,景别,口播,字幕,秒数\r\n");
    for (var s:plan.shots())out.append(List.of(s.id(), String.valueOf(s.order()), s.visual(), s.framing(), s.spoken(), s.subtitle(), String.valueOf(s.durationSeconds())).stream().map(this::cell).collect(Collectors.joining(","))).append("\r\n");
    return out.toString().getBytes(StandardCharsets.UTF_8);
  }
}
