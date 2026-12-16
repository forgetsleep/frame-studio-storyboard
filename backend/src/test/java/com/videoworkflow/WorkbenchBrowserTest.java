package com.videoworkflow;
import com.videoworkflow.enums.*;



import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;

/** Opt-in, bounded real-browser acceptance test. Never opens the user's database. */
@EnabledIfSystemProperty(named = "workflow.browser", matches = "true")
class WorkbenchBrowserTest {
  @Test
  @Timeout(240)
  void completeWorkflowSurvivesServerRestart() throws Exception {
    Path temp = Files.createTempDirectory("frame-acceptance-");
    for (String phase : new String[] {"create", "verify"}) {
      try (var context = new SpringApplicationBuilder(WorkflowApplication.class).run(
          "--server.port=0",
          "--server.address=127.0.0.1",
          "--spring.datasource.url=jdbc:h2:file:" + temp.resolve("acceptance") + ";MODE=MySQL;DB_CLOSE_ON_EXIT=FALSE",
          "--spring.jpa.hibernate.ddl-auto=update",
          "--app.upload-dir=" + temp.resolve("uploads"),
          "--spring.main.banner-mode=off",
          "--logging.level.root=WARN")) {
        int port = ((ServletWebServerApplicationContext) context).getWebServer().getPort();
        ProcessBuilder runner = new ProcessBuilder("node", "tests/workbench-browser.mjs", phase);
        runner.directory(Path.of("../frontend").toFile());
        runner.environment().put("WORKFLOW_TEST_URL", "http://127.0.0.1:" + port);
        runner.environment().put("WORKFLOW_TEST_OUTPUT", temp.toString());
        runner.environment().put("PLAYWRIGHT_MODULE", System.getProperty("workflow.playwright", "playwright"));
        runner.redirectErrorStream(true);
        runner.redirectOutput(temp.resolve("browser-" + phase + ".log").toFile());
        System.out.println("Browser evidence: " + temp);
        Process browser = runner.start();
        try {
          assertTrue(browser.waitFor(100, TimeUnit.SECONDS), "Browser acceptance timed out");
          System.out.println(Files.readString(temp.resolve("browser-" + phase + ".log")));
          assertEquals(0, browser.exitValue(), "Browser acceptance failed during " + phase);
        } finally { if (browser.isAlive()) browser.destroyForcibly(); }
      }
    }
    System.out.println("Acceptance artifacts (isolated test data): " + temp);
  }
}
