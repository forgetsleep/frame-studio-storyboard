package com.videoworkflow;
import static org.junit.jupiter.api.Assertions.*;
import java.nio.file.*;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.*;
import com.videoworkflow.provider.AiProvider;
@EnabledIfSystemProperty(named="workflow.browser",matches="true")
class CreationBrowserTest {
 @TestConfiguration(proxyBeanMethods=false) static class Fixture {
  @Bean @Primary AiProvider isolatedProvider(){return new AiProvider(){
   public String name(){return "browser-fixture-not-real";}
   public String model(){return "isolated";}
   public String generate(String system,String input)throws Exception{return new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(new CreationIntegrationTest().plan());}
  };}
 }
 @Test @Timeout(240) void creationOnDesktopMobileAndRestart()throws Exception{
  Path temp=Files.createTempDirectory("creation-browser-");
  for(String phase:new String[]{"create","verify"}){
   try(var context=new SpringApplicationBuilder(WorkflowApplication.class,Fixture.class).run(
    "--server.port=0","--server.address=127.0.0.1",
    "--spring.datasource.url=jdbc:h2:file:"+temp.resolve("database")+";MODE=MySQL;DB_CLOSE_ON_EXIT=FALSE",
    "--spring.jpa.hibernate.ddl-auto=update","--app.upload-dir="+temp.resolve("uploads"),
    "--spring.main.banner-mode=off","--logging.level.root=WARN")){
    int port=((ServletWebServerApplicationContext)context).getWebServer().getPort();
    var runner=new ProcessBuilder("node","tests/creation-browser.mjs",phase);
    runner.directory(Path.of("../frontend").toFile());runner.environment().put("WORKFLOW_TEST_URL","http://127.0.0.1:"+port);
    runner.environment().put("WORKFLOW_TEST_OUTPUT",temp.toString());runner.environment().put("PLAYWRIGHT_MODULE",System.getProperty("workflow.playwright","playwright"));
    runner.redirectErrorStream(true);runner.redirectOutput(temp.resolve("browser-"+phase+".log").toFile());
    var process=runner.start();try{assertTrue(process.waitFor(90,TimeUnit.SECONDS));assertEquals(0,process.exitValue(),Files.readString(temp.resolve("browser-"+phase+".log")));}finally{if(process.isAlive())process.destroyForcibly();}
   }
  }
 }
}
