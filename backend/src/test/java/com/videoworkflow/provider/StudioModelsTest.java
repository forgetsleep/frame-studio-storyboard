package com.videoworkflow.provider;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.http.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatchers;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class StudioModelsTest {
    @TempDir Path dir;
    private final StudioModels models = new StudioModels(new ObjectMapper(),true);
    private final HttpClient client = mock(HttpClient.class);
    private Path key;

    @BeforeEach void setup() {
        key = dir.resolve("gemini.key");
        ReflectionTestUtils.setField(models,"keyPath",key);
        ReflectionTestUtils.setField(models,"client",client);
    }

    @Test void cloudRequiresKeyAndManager() throws Exception {
        assertEquals("ollama",models.select(null,true).id());
        assertThrows(ResponseStatusException.class,()->models.select("gemini",true));
        Files.writeString(key,"test-only");
        assertThrows(ResponseStatusException.class,()->models.select("gemini",false));
        assertTrue(models.select("gemini",true).available());
        assertTrue(new StudioModels(new ObjectMapper(),false).choices(true).isEmpty());
        verifyNoInteractions(client);
    }

    @SuppressWarnings("unchecked")
    private HttpRequest invoke(String provider,int status,String result) throws Exception {
        Files.writeString(key,"test-only");
        HttpResponse<byte[]> reply = mock(HttpResponse.class);
        when(reply.statusCode()).thenReturn(status);
        when(reply.body()).thenReturn(result.getBytes(StandardCharsets.UTF_8));
        var request = ArgumentCaptor.forClass(HttpRequest.class);
        when(client.send(request.capture(),ArgumentMatchers.<HttpResponse.BodyHandler<byte[]>>any())).thenReturn(reply);
        var selected = models.select(provider,true);
        if(status==200) assertEquals("{}",models.generate(selected,"test","{}"));
        else assertThrows(ProviderFailure.class,()->models.generate(selected,"test","{}"));
        assertEquals(1,request.getAllValues().size());
        return request.getValue();
    }

    @Test void googleProtocol() throws Exception {
        var request=invoke("gemini",200,"""
          {"candidates":[{"content":{"parts":[{"text":"{}"}]}}]}
          """);
        assertEquals("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent",request.uri().toString());
        assertEquals("test-only",request.headers().firstValue("x-goog-api-key").orElseThrow());
    }

    @Test void localNeverGetsCloudToken() throws Exception {
        var request=invoke("ollama",200,"""
          {"message":{"content":"{}"}}
          """);
        assertEquals("http://127.0.0.1:11434/api/chat",request.uri().toString());
        assertTrue(request.headers().firstValue("x-goog-api-key").isEmpty());
    }

    @Test void noFallbackOnRateLimit() throws Exception {
        invoke("gemini",429,"{}");
    }
}
