package com.videoworkflow;
import com.videoworkflow.enums.*;
import com.videoworkflow.repository.PublicationRepository;
import com.videoworkflow.entity.Publication;
import com.videoworkflow.repository.AccountRepository;
import com.videoworkflow.entity.Account;
import com.videoworkflow.repository.RetrospectiveRepository;
import com.videoworkflow.repository.MemberRepository;
import com.videoworkflow.repository.ProjectRepository;
import com.videoworkflow.repository.TopicRepository;
import com.videoworkflow.entity.ProjectMember;
import com.videoworkflow.entity.Project;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import java.time.LocalDateTime;
@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:retrotest;DB_CLOSE_DELAY=-1","spring.jpa.hibernate.ddl-auto=create-drop"})
@AutoConfigureMockMvc
class RetrospectiveIntegrationTest {
 @Autowired MockMvc mvc; @Autowired ObjectMapper json; @Autowired AccountRepository accounts;
 @Autowired ProjectRepository projects; @Autowired PublicationRepository publications; @Autowired MemberRepository members;
 @Autowired TopicRepository topics; @Autowired RetrospectiveRepository records;
 String path; Project project; Publication publication;
 @BeforeEach void setup(){
  for(String name:new String[]{"author","member","outsider"})if(accounts.findByUsername(name).isEmpty()){var a=new Account();a.username=name;a.displayName=name;a.passwordHash="unused";a.role=Role.MEMBER;accounts.saveAndFlush(a);}
  project=new Project();project.title="示例";project.topicId=java.util.UUID.randomUUID().toString();project.owner="author";project.ownerId=accounts.findByUsername("author").get().id;project.platform="其他";project.example=true;projects.saveAndFlush(project);
  var m=new ProjectMember();m.projectId=project.id;m.userId=accounts.findByUsername("member").get().id;members.saveAndFlush(m);
  publication=new Publication();publication.projectId=project.id;publication.versionId="fixture";publication.platform="其他";publication.status="PUBLISHED";publication.plannedAt=LocalDateTime.of(2026,1,1,0,0);publication.publishedAt=publication.plannedAt;publications.saveAndFlush(publication);
  path="/api/projects/"+project.id+"/retrospectives";
 }
 ObjectNode data(){var n=json.createObjectNode();n.put("publicationId",publication.id);n.put("observedAt","2026-02-01T12:00");n.put("basis","CUMULATIVE");n.put("source","SIMULATED");n.put("conclusion","模拟结论");n.put("nextAction","下一条测试");n.putNull("views");n.put("likes",0);return n;}
 JsonNode create(ObjectNode n)throws Exception{return json.readTree(mvc.perform(post(path).with(user("author")).with(csrf()).contentType("application/json").content(n.toString())).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());}
 @Test void originalAuthorCannotEditAfterDowngrade() throws Exception {
  var response=mvc.perform(post(path).with(user("member")).with(csrf()).contentType("application/json").content(data().toString())).andExpect(status().isOk()).andReturn();
  String id=json.readTree(response.getResponse().getContentAsString()).get("id").asText();
  var m=members.findByProjectId(project.id).get(0);m.projectRole=ProjectRole.VIEWER;members.saveAndFlush(m);
  mvc.perform(put(path+"/"+id).with(user("member")).with(csrf()).contentType("application/json").content(data().toString())).andExpect(status().isForbidden());
  mvc.perform(delete(path+"/"+id).with(user("member")).with(csrf())).andExpect(status().isForbidden());
  mvc.perform(get(path).with(user("member"))).andExpect(status().isOk());
  assertNull(records.findById(id).orElseThrow().deletedAt);
 }
 @Test void crudPermissionsArchiveAndSource()throws Exception{
  var r=create(data());String id=r.get("id").asText();assertTrue(r.get("views").isNull());assertEquals(0,r.get("likes").asInt());
  mvc.perform(get(path).with(user("outsider"))).andExpect(status().isNotFound());
  mvc.perform(put(path+"/"+id).with(user("member")).with(csrf()).contentType("application/json").content(data().toString())).andExpect(status().isForbidden());
  var n=data();n.put("views",25);mvc.perform(put(path+"/"+id).with(user("author")).with(csrf()).contentType("application/json").content(n.toString())).andExpect(status().isOk()).andExpect(jsonPath("$.views").value(25));
  String draft="{\"title\":\"衍生选题\",\"description\":\"模拟\",\"audience\":\"新人\",\"platform\":\"其他\",\"example\":false}";
  var result=mvc.perform(post(path+"/"+id+"/topic").with(user("author")).with(csrf()).contentType("application/json").content(draft)).andExpect(status().isOk()).andExpect(jsonPath("$.example").value(true)).andExpect(jsonPath("$.sourcePublicationId").value(publication.id)).andReturn();
  String topic=json.readTree(result.getResponse().getContentAsString()).get("id").asText();
  mvc.perform(post(path+"/"+id+"/topic").with(user("author")).with(csrf()).contentType("application/json").content(draft)).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(topic));
  project.archivedAt=LocalDateTime.now();projects.saveAndFlush(project);
  mvc.perform(delete(path+"/"+id).with(user("author")).with(csrf())).andExpect(status().isConflict());
  mvc.perform(post(path).with(user("author")).with(csrf()).contentType("application/json").content(data().toString())).andExpect(status().isConflict());
  mvc.perform(get(path).with(user("member"))).andExpect(status().isOk());
  project.archivedAt=null;projects.saveAndFlush(project);
  mvc.perform(delete(path+"/"+id).with(user("author")).with(csrf())).andExpect(status().isOk());
  assertNotNull(records.findById(id).get().deletedAt);assertEquals(id,topics.findById(topic).get().sourceRetrospectiveId);
 }
 @Test void simultaneousTopicRequestsCreateOnlyOneTopic()throws Exception{
  String id=create(data()).get("id").asText();
  var executor=java.util.concurrent.Executors.newFixedThreadPool(2);
  var start=new java.util.concurrent.CountDownLatch(1);
  java.util.concurrent.Callable<String> task=()->{
    start.await();
    var result=mvc.perform(post(path+"/"+id+"/topic").with(user("author")).with(csrf()).contentType("application/json").content("{\"title\":\"并发选题\",\"description\":\"模拟\",\"audience\":\"新人\",\"platform\":\"其他\"}")).andExpect(status().isOk()).andReturn();
    return json.readTree(result.getResponse().getContentAsString()).get("id").asText();
  };
  try{
    var a=executor.submit(task);var b=executor.submit(task);start.countDown();
    assertEquals(a.get(10,java.util.concurrent.TimeUnit.SECONDS),b.get(10,java.util.concurrent.TimeUnit.SECONDS));
    assertEquals(1,topics.findAll().stream().filter(t->id.equals(t.sourceRetrospectiveId)).count());
  }finally{executor.shutdownNow();}
 }
 @Test void rejectsBadMetricsAndWrongPublication()throws Exception{
  for(String value:new String[]{"-1","1.2","\"NaN\"","1000000000001","9223372036854775808","\"123\""}){var n=data();n.set("views",json.readTree(value));mvc.perform(post(path).with(user("author")).with(csrf()).contentType("application/json").content(n.toString())).andExpect(status().isBadRequest());}
  var n=data();n.put("publicationId","unknown");mvc.perform(post(path).with(user("author")).with(csrf()).contentType("application/json").content(n.toString())).andExpect(status().isNotFound());
  n=data();n.put("basis","PERIOD");n.put("periodStart","2027-01-01T00:00");mvc.perform(post(path).with(user("author")).with(csrf()).contentType("application/json").content(n.toString())).andExpect(status().isBadRequest());
 }
 @Test void cumulativeCorrectionOrderingAndSourceIsolation()throws Exception{
  var first=data();first.put("views",100);create(first);
  var next=data();next.put("observedAt","2026-02-02T12:00");next.put("views",50);
  mvc.perform(post(path).with(user("author")).with(csrf()).contentType("application/json").content(next.toString())).andExpect(status().isBadRequest());
  next.put("correctionNote","后台去重修正");var newer=create(next);
  mvc.perform(get(path).with(user("author"))).andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(newer.get("id").asText()));
  next.put("source","MANUAL");next.remove("correctionNote");create(next);
 }
}
