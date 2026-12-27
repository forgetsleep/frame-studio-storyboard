package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;

import com.videoworkflow.dto.FrameState;
import com.videoworkflow.service.DiscussionService;
import com.videoworkflow.service.FrameService;
import com.videoworkflow.service.FrameVersionService;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import jakarta.validation.Validation;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;

class ArchitectureTest {
  @Test
  void writeServicesHaveTransactionalDefaults() {
    var attributes = new AnnotationTransactionAttributeSource();
    for (var type : List.of(FrameService.class, FrameVersionService.class, DiscussionService.class)) {
      assertTrue(attributes.isCandidateClass(type));
      var methods = java.util.Arrays.stream(type.getDeclaredMethods())
          .filter(m -> java.lang.reflect.Modifier.isPublic(m.getModifiers()))
          .filter(m -> !java.lang.reflect.Modifier.isStatic(m.getModifiers()))
          .toList();
      assertFalse(methods.isEmpty());
      for (var method : methods)
        assertNotNull(attributes.getTransactionAttribute(method, type), method::toString);
    }
  }

  @Test
  void fullWorkspaceRequiresAllFieldsAndNonnegativeRevision() {
    try (var factory = Validation.buildDefaultValidatorFactory()) {
      var check = factory.getValidator();
      var empty = JsonNodeFactory.instance.objectNode();
      assertTrue(check.validate(new FrameState("w", 0L, List.of(), List.of(), empty)).isEmpty());
      for (Long revision : new Long[]{-1L, null}) {
        var errors = check.validate(new FrameState(" ", revision, null, null, null));
        assertEquals(java.util.Set.of("workspaceId", "revision", "projects", "docs", "preferences"),
            errors.stream().map(v -> v.getPropertyPath().toString()).collect(java.util.stream.Collectors.toSet()));
      }
    }
  }
}
