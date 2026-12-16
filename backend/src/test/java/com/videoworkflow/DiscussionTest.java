package com.videoworkflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class DiscussionTest {
  final PersistenceIntegrationTest app=new PersistenceIntegrationTest();
  static final String tree="/api/frame/workspace", versions="/api/frame/documents/film/versions";
  String url;
  Map<String,String> account(String id){
    return Map.of("username",id,"displayName",id,"password","test-only-4cr");
  }
  JsonNode send(Object cmd,int code)throws Exception{return app.call(post(url),cmd,code);}
  JsonNode feed()throws Exception{return app.call(get(url),null,200);}
  ObjectNode state()throws Exception{return (ObjectNode)app.call(get(tree),null,200);}
  @Test void isolatedReview(@TempDir Path root)throws Exception {
    try(var context=app.open(root)){
      app.call(post("/api/auth/register"),account("client"),201);
      var client=app.session;
      app.session=null;
      app.call(post("/api/auth/register"),account("editor"),201);
      var editor=app.session;
      app.session=null;
      app.call(post("/api/auth/register"),account("owner"),201);
      var owner=app.session;
      var state=state();
      String space=state.get("workspaceId").asText();
      url="/api/frame/reviews/"+space+"/film";
      state.putArray("projects").addObject().put("id","p").put("name","海岸线");
      var shots=state.putArray("docs").addObject().put("name","夏天").put("type","分镜")
          .put("id","film").put("version",1).put("parent","p").putArray("shots");
      for(int i=1;i<=8;i++)shots.addObject().put("id","s"+i).put("title","镜头"+i).put("sec",3);
      ((ObjectNode)shots.get(2)).putArray("comments").add("历史秘密");
      app.call(put(tree),state,200);
      state=state();
      app.session=client;
      app.call(get(url),null,403);
      app.session=owner;
      for(String id:List.of("client","editor"))
        send(Map.of("action","grant","username",id,"job",id.equals("client")?"客户":"剪辑师"),200);
      for(String target:List.of("","s1","s5","s8"))
        send(Map.of("action","post","shotId",target,"text","公开"+target,"team",false),200);
      String internal=send(Map.of("action","post","shotId","s5","text","团队秘密","offset",1.2),200).get("id").asText();
      app.session=editor;
      send(Map.of("action","post","shotId","s5","text","回复秘密","parent",internal,"team",false),200);
      send(Map.of("action","resolve","id",internal),200);
      assertEquals(7,feed().get("comments").size());
      app.session=client;
      send(Map.of("action","post","shotId","s1","text","客户意见","team",false),200);
      send(Map.of("action","post","shotId","s5","text","越权","parent",internal),404);
      send(Map.of("action","post","text","冒充","authorId","owner"),403);
      send(Map.of("action","post","text","越权","team",true),403);
      send(Map.of("action","open","id",internal),404);
      assertEquals(5,feed().get("comments").size());
      var publicId=feed().at("/comments/0/id").asText();
      send(Map.of("action","edit","id",publicId,"text","他人评论"),403);
      send(Map.of("action","delete","id",publicId),403);
      send(Map.of("action","grant","username","client","job","导演"),403);
      var own=send(Map.of("action","post","shotId","s8","text","修订意见","team",false),200).get("id").asText();
      send(Map.of("action","edit","id",own,"text","更新意见"),200);
      assertTrue(feed().toString().contains("更新意见"));
      send(Map.of("action","resolve","id",own),200);
      send(Map.of("action","open","id",own),200);
      send(Map.of("action","delete","id",own),200);
      assertEquals(5,feed().get("comments").size());
      assertFalse(feed().toString().contains(internal));
      assertFalse(feed().toString().contains("秘密"));
      assertFalse(app.call(get(url+"/board"),null,200).toString().contains("秘密"));
      assertFalse(state().toString().contains("秘密"));
      assertTrue(app.call(get(versions),null,200).isEmpty());
      app.session=owner;
      var list=((ObjectNode)state.at("/docs/0")).withArray("shots");
      list.insert(0,list.remove(4));
      app.call(put(tree),state,200);
      var reordered=state();
      assertEquals(3,reordered.at("/docs/0/shots/0/comments").size());
      assertEquals("s5",reordered.at("/docs/0/shots/0/id").asText());
      assertEquals(1.2,reordered.at("/docs/0/shots/0/comments/1/offset").asDouble());
      assertTrue(reordered.at("/docs/0/shots/0/comments/1/done").asBoolean());
      assertTrue(reordered.at("/docs/0/shots/0/comments/2/team").asBoolean());
      assertEquals("剪辑师",reordered.at("/docs/0/shots/0/comments/2/job").asText());
      assertEquals(8,feed().get("comments").size());
      app.call(post(versions),Map.of("workspaceId",space,"revision",2,"note","验收"),200);
      app.call(post(versions),Map.of("workspaceId",space,"revision",3,"restore",1),200);
      assertFalse(app.call(get(versions),null,200).toString().contains("秘密"));
      assertEquals(8,feed().get("comments").size());
    }
    try(var context=app.open(root,"validate")){
      app.call(post("/api/auth/login"),account("client"),200);
      assertEquals(5,feed().get("comments").size());
      assertFalse(feed().toString().contains("秘密"));
      var client=app.session;
      app.session=null;
      app.call(post("/api/auth/login"),account("owner"),200);
      assertEquals(8,feed().get("comments").size());
      send(Map.of("action","grant","username","client","job","撤销"),200);
      app.session=client;
      app.call(get(url),null,403);
    }
  }
}
