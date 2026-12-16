package com.videoworkflow.service;

import static com.videoworkflow.service.WorkflowService.conflict;

import com.videoworkflow.enums.ReviewStatus;
import com.videoworkflow.dto.NoteInput;
import com.videoworkflow.entity.ReviewNote;
import com.videoworkflow.repository.ReviewNoteRepository;
import com.videoworkflow.repository.VideoRepository;
import java.util.List;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReviewNoteService {
  private final AccessService access;
  private final ReviewNoteRepository notes;
  private final PipelineService pipeline;
  private final VideoRepository videos;

  public ReviewNoteService(AccessService access, ReviewNoteRepository notes, PipelineService pipeline, VideoRepository videos) {
    this.videos = videos;
    this.access = access;
    this.notes = notes;
    this.pipeline = pipeline;
  }

  public List<ReviewNote> list(String id) {
    access.read(id);
    return notes.findByProjectIdOrderByCreatedAtAsc(id);
  }

  @Transactional
  public ReviewNote append(String id, NoteInput input) {
    var project = access.lock(id);
    access.requireFeedback(project);
    pipeline.requireProductionOpen(project);
    var actor = access.auth.current();
    var previous = notes.findByProjectIdAndAuthorIdAndRequestId(id, actor.id, input.requestId().toString());
    if (previous.isPresent()) {
      var saved = previous.get();
      if (!saved.versionId.equals(input.versionId()) || !saved.eventType.equals(input.action().name())
          || !Objects.equals(saved.parentId, input.parentId()) || !saved.content.equals(input.content().strip())
          || !Objects.equals(saved.timecodeSeconds, input.timecodeSeconds())) throw conflict("请求编号已使用");
      return saved;
    }
    var versions = videos.findByProjectIdOrderByVersionNumberDesc(id);
    if (versions.isEmpty() || !versions.get(0).id.equals(input.versionId()))
      throw conflict("版本已更新，请在最新版本处理意见");
    var current = versions.get(0);
    if (current.status == ReviewStatus.APPROVED) throw conflict("已通过版本不可追加批注");
    var note = new ReviewNote();
    note.author = actor.displayName;
    note.authorId = actor.id;
    note.projectId = id;
    note.versionId = current.id;
    note.eventType = input.action().name();
    note.requestId = input.requestId().toString();
    note.parentId = input.parentId();
    note.content = input.content().strip();
    note.timecodeSeconds = input.timecodeSeconds();
    if (input.action() == NoteInput.Action.COMMENT) {
      if (note.parentId != null || note.content.isBlank()) throw conflict("请填写批注内容");
      note.noteStatus = "OPEN";
    } else {
      if (note.parentId == null || note.timecodeSeconds != null) throw conflict("请指定原始批注");
      var root = notes.findById(note.parentId)
          .filter(n -> id.equals(n.projectId) && n.parentId == null)
          .orElseThrow(WorkflowService::missing);
      if ("RESOLVED".equals(root.noteStatus)) throw conflict("批注已解决");
      switch (input.action()) {
        case MODIFIED -> {
          access.requireEdit(project);
          if (current.status == ReviewStatus.CHANGES_REQUESTED) throw conflict("退回后请先建立修订版");
          if ("MODIFIED".equals(root.noteStatus) && notes.findByProjectIdOrderByCreatedAtAsc(id).stream()
              .anyMatch(n -> root.id.equals(n.parentId) && current.id.equals(n.versionId)
                  && "MODIFIED".equals(n.eventType))) throw conflict("本版已标记修改");
          root.noteStatus = "MODIFIED";
        }
        case RESOLVED -> {
          access.requireReview(project);
          root.noteStatus = "RESOLVED";
        }
        case REPLY -> {
          if (note.content.isBlank()) throw conflict("请填写回复");
        }
        default -> throw conflict("未知操作");
      }
    }
    return notes.save(note);
  }
}
