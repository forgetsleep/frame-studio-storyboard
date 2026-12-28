package com.videoworkflow.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 全局调度开关（2026-12-28 后台分批任务移植）：@EnableScheduling 只挂配置类，
 * 不挂 Controller（合作者原稿挂在 TableTaskController 上，移植时移出）。
 * 当前唯一调度任务是 TableTaskController 的单机分批派发（800ms 轮询）。
 */
@Configuration
@EnableScheduling
public class SchedulingConfig {
}
