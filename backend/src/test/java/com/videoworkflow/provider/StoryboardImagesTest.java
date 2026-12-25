package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.*;
import com.sun.net.httpserver.HttpServer;
import java.net.*;
import java.util.List;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static com.videoworkflow.provider.StoryboardImages.*;
import static org.junit.jupiter.api.Assertions.*;

class StoryboardImagesTest {
  private static final String PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2jv8AAAAASUVORK5CYII=";
  private final ObjectMapper json = new ObjectMapper();

  @Test void localTransport() throws Exception {
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
    var received = new AtomicReference<JsonNode>();
    var header = new AtomicReference<String>();
    var count = new AtomicInteger();
    var status = new AtomicInteger(200);
    server.createContext("/render", exchange -> {
      count.incrementAndGet();
      received.set(json.readTree(exchange.getRequestBody()));
      header.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
      var data = json.createObjectNode();
      var parts = data.putArray("candidates").addObject().putObject("content").putArray("parts");
      parts.addObject().put("text","not the image");
      parts.addObject().putObject("inlineData").put("mimeType","image/png").put("data",PNG.split(",")[1]);
      byte[] body = json.writeValueAsBytes(data);
      exchange.sendResponseHeaders(status.get(),body.length);
      exchange.getResponseBody().write(body);
      exchange.close();
    });
    server.createContext("/model", exchange -> {
      byte[] data=json.writeValueAsBytes(java.util.Map.of("name","models/"+MODEL));
      exchange.sendResponseHeaders(200,data.length);
      exchange.getResponseBody().write(data);
      exchange.close();
    });
    server.start();
    try {
      var endpoint = URI.create("http://127.0.0.1:"+server.getAddress().getPort()+"/render");
      var probe=new StoryboardImages(json,endpoint.resolve("/model"),()->"");
      probe.checkModel("test.key-with-dot_123456789");
      assertThrows(ResponseStatusException.class,()->probe.checkModel("test.key-with-dot_123456789\nHeader"));
      var client = new StoryboardImages(json,endpoint,()->"test-only");
      var payload = new Payload("晨光","1920:1080",1,List.of(PNG),null,null,null);
      var input = new Input(MODEL,payload,true);
      assertThrows(ResponseStatusException.class,()->client.render(new Input(MODEL,payload,false),false));
      assertThrows(ResponseStatusException.class,()->client.render(new Input("unknown",payload,true),false));
      assertThrows(ResponseStatusException.class,()->client.render(input,true));
      assertEquals(0,count.get());
      assertEquals(PNG,client.render(input,false));
      assertEquals("test-only",header.get());
      assertEquals("16:9",received.get().at("/generationConfig/imageConfig/aspectRatio").asText());
      assertEquals("image/png",received.get().at("/contents/0/parts/0/inlineData/mimeType").asText());
      assertFalse(received.get().toString().contains("test-only"));
      var edit = new Payload("人物","9:16",1,List.of(PNG),PNG,"修改背景",null);
      assertEquals(PNG,client.render(new Input(MODEL,edit,true),true));
      assertEquals(3,received.get().at("/contents/0/parts").size());
      status.set(429);
      var error = assertThrows(ResponseStatusException.class,()->client.render(input,false));
      assertEquals(429,error.getStatusCode().value());
      assertEquals(3,count.get());
    } finally {
      server.stop(0);
    }
  }
}
