package com.videoworkflow.provider;

/** Provider protocol is isolated from project and plan version rules. */
public interface AiProvider {
  default boolean configured() { return false; }
  String name();
  String model();
  String generate(String system, String input) throws Exception;
}
