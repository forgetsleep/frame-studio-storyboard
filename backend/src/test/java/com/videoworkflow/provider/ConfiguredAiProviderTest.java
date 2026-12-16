package com.videoworkflow.provider;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import java.io.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
class ConfiguredAiProviderTest {
 @SuppressWarnings("unchecked") HttpClient client(int status,String body)throws Exception{
 var client=mock(HttpClient.class);HttpResponse<byte[]> response=mock(HttpResponse.class);
 when(response.statusCode()).thenReturn(status);when(response.body()).thenReturn(body.getBytes(StandardCharsets.UTF_8));
 when(client.sendAsync(any(HttpRequest.class),any(HttpResponse.BodyHandler.class))).thenReturn(java.util.concurrent.CompletableFuture.completedFuture(response));return client;
 }
 ConfiguredAiProvider provider(HttpClient client,String name,String external,String local){return new ConfiguredAiProvider(new ObjectMapper(),name,"fixture-model","test-secret",external,local,1,client);}
 @Test void ollamaProtocolAndServerConfiguredLoopbackOnly()throws Exception{
 var client=client(200,"{\"message\":{\"content\":\"structured draft\"}}");
 var p=provider(client,"ollama","","http://127.0.0.1:11434/api/chat");assertEquals("structured draft",p.generate("system","input"));
 var request=ArgumentCaptor.forClass(HttpRequest.class);verify(client).sendAsync(request.capture(),any());
 assertEquals("127.0.0.1",request.getValue().uri().getHost());assertTrue(request.getValue().headers().firstValue("Authorization").isEmpty());
 var forbidden=provider(mock(HttpClient.class),"ollama","","http://external.example/chat");assertThrows(ProviderFailure.class,()->forbidden.generate("s","i"));
 }
 @Test void compatibleHttpsAndFailuresAreSanitized()throws Exception{
 var client=client(200,"{\"choices\":[{\"message\":{\"content\":\"draft\"}}]}");
 var p=provider(client,"openai-compatible","https://configured.example/v1/chat/completions","");assertEquals("draft",p.generate("s","i"));
 var request=ArgumentCaptor.forClass(HttpRequest.class);verify(client).sendAsync(request.capture(),any());assertEquals("Bearer test-secret",request.getValue().headers().firstValue("Authorization").orElseThrow());
 assertThrows(ProviderFailure.class,()->provider(mock(HttpClient.class),"openai-compatible","http://external.example/chat","").generate("s","i"));
 var rate=assertThrows(ProviderFailure.class,()->provider(client(429,"secret provider body"),"ollama","","http://localhost:11434/api/chat").generate("s","i"));assertTrue(rate.retryable());assertFalse(rate.getMessage().contains("secret"));
 var timeout=mock(HttpClient.class);when(timeout.sendAsync(any(HttpRequest.class),any(HttpResponse.BodyHandler.class))).thenReturn(java.util.concurrent.CompletableFuture.failedFuture(new HttpTimeoutException("private URL")));
 assertTrue(assertThrows(ProviderFailure.class,()->provider(timeout,"ollama","","http://localhost:11434/api/chat").generate("s","i")).getMessage().contains("超时"));
 assertThrows(ProviderFailure.class,()->provider(mock(HttpClient.class),"disabled","","").generate("s","i"));
 }
 @Test void aStalledWholeResponseTimesOutAndCancelsNetworkWork()throws Exception{
 var client=mock(HttpClient.class);var pending=new java.util.concurrent.CompletableFuture<HttpResponse<byte[]>>();
 when(client.sendAsync(any(HttpRequest.class),any(HttpResponse.BodyHandler.class))).thenReturn(pending);
 var result=assertThrows(ProviderFailure.class,()->provider(client,"ollama","","http://localhost:11434/api/chat").generate("s","i"));
 assertTrue(result.getMessage().contains("超时"));assertTrue(pending.isCancelled());
 }
 @Test void oversizedBodiesCancelBeforeTheyAreBuffered()throws Exception{
 var subscriber=new LimitedBodySubscriber();var subscription=mock(java.util.concurrent.Flow.Subscription.class);subscriber.onSubscribe(subscription);
 subscriber.onNext(java.util.List.of(java.nio.ByteBuffer.allocate(262145)));
 verify(subscription).cancel();assertThrows(java.util.concurrent.ExecutionException.class,()->subscriber.getBody().toCompletableFuture().get());
 }
}
