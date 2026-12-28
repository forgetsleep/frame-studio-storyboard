package com.videoworkflow.provider;

import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.Flow;

/** Bound the response before buffering it; a model service must not exhaust the application heap. */
final class LimitedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {
  private final HttpResponse.BodySubscriber<byte[]> delegate = HttpResponse.BodySubscribers.ofByteArray();
  private final int limit;
  private Flow.Subscription subscription;
  LimitedBodySubscriber() { this(262144); }
  LimitedBodySubscriber(int limit) { this.limit = limit; }
  private long received;
  public CompletionStage<byte[]> getBody(){return delegate.getBody();}
  public void onSubscribe(Flow.Subscription subscription){this.subscription = subscription;delegate.onSubscribe(subscription);}
  public void onNext(List<ByteBuffer> buffers){
    for (var buffer:buffers){received+=buffer.remaining();if (received>limit){subscription.cancel();delegate.onError(new IllegalStateException("response too large"));return;}}
    delegate.onNext(buffers);
  }
  public void onError(Throwable error){delegate.onError(error);}
  public void onComplete(){delegate.onComplete();}
}
