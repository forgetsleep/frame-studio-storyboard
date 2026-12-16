package com.videoworkflow;

import jakarta.persistence.Entity;
import java.nio.file.*;
import java.util.*;
import org.hibernate.boot.MetadataSources;
import org.hibernate.boot.registry.StandardServiceRegistryBuilder;
import org.hibernate.tool.schema.spi.SchemaManagementToolCoordinator;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;

class SchemaExportTest {
  @Test
  void generateBaseline() throws Exception {
    var scan = new ClassPathScanningCandidateComponentProvider(false);
    scan.addIncludeFilter(new AnnotationTypeFilter(Entity.class));
    for (String dialect : List.of("H2","MySQL")) {
      Path target = Path.of("target", "V1__"+dialect+".sql");
      Files.deleteIfExists(target);
      Map<String,Object> cfg = new HashMap<>();
      cfg.put("hibernate.dialect","org.hibernate.dialect."+dialect+"Dialect");
      cfg.put("hibernate.boot.allow_jdbc_metadata_access",false);
      cfg.put("hibernate.physical_naming_strategy","org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy");
      cfg.put("jakarta.persistence.schema-generation.scripts.action","create");
      cfg.put("jakarta.persistence.schema-generation.scripts.create-target",target.toString());
      cfg.put("hibernate.hbm2ddl.delimiter",";");
      try (var registry = new StandardServiceRegistryBuilder().applySettings(cfg).build()) {
        var sources = new MetadataSources(registry);
        for (var entity : scan.findCandidateComponents("com.videoworkflow.entity"))
          sources.addAnnotatedClass(Class.forName(entity.getBeanClassName()));
        SchemaManagementToolCoordinator.process(sources.buildMetadata(),registry,cfg,null);
      }
    }
  }
}
