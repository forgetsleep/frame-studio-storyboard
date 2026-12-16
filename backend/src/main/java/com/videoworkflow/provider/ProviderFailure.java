package com.videoworkflow.provider;

public class ProviderFailure extends Exception {
  private final boolean retryable;
  public ProviderFailure(String message, boolean retryable) {
    super(message);
    this.retryable = retryable;
  }
  public boolean retryable() {
    return retryable;
  }
}
