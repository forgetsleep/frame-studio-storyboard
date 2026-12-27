package com.videoworkflow.provider;

/** Provider protocol is isolated from project and plan version rules. */
public interface AiProvider {
  default boolean configured() { return false; }
  String name();
  String model();
  default String structured(String system, String input, Object schema) throws Exception {
    return generate(system, input);
  }
  String generate(String system, String input) throws Exception;
}
