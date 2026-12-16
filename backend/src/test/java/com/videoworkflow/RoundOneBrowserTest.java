package com.videoworkflow;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
@EnabledIfSystemProperty(named="workflow.browser",matches="true")
class RoundOneBrowserTest {
 @Test @Timeout(240) void realEntryDesktopMobileAndRestart()throws Exception{
  Path temp=Files.createTempDirectory("round1-browser-");
  for(String phase:new String[]{"create","verify"}){
   try(var context=new SpringApplicationBuilder(WorkflowApplication.class).run(
    "--server.port=0","--server.address=127.0.0.1","--app.ai.provider=disabled",
    "--spring.datasource.url=jdbc:h2:file:"+temp.resolve("database")+";MODE=MySQL;DB_CLOSE_ON_EXIT=FALSE",
    "--spring.jpa.hibernate.ddl-auto=update","--app.upload-dir="+temp.resolve("uploads"),
    "--spring.main.banner-mode=off","--logging.level.root=WARN")){
    int port=((ServletWebServerApplicationContext)context).getWebServer().getPort();
    var runner=new ProcessBuilder("node","tests/round1-browser.mjs",phase);
    runner.directory(Path.of("../frontend").toFile());runner.environment().put("WORKFLOW_TEST_URL","http://127.0.0.1:"+port);
    runner.environment().put("WORKFLOW_TEST_OUTPUT",temp.toString());runner.environment().put("PLAYWRIGHT_MODULE",System.getProperty("workflow.playwright","playwright"));
    runner.redirectErrorStream(true);runner.redirectOutput(temp.resolve("browser-"+phase+".log").toFile());
    var process=runner.start();try{assertTrue(process.waitFor(100,TimeUnit.SECONDS));assertEquals(0,process.exitValue(),Files.readString(temp.resolve("browser-"+phase+".log")));}finally{if(process.isAlive())process.destroyForcibly();}
   }
  }
 }
}
