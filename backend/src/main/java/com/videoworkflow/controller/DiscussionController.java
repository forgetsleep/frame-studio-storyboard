package com.videoworkflow.controller;

import com.videoworkflow.service.DiscussionService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/frame/reviews/{space}/{doc}")
public class DiscussionController {
  private final DiscussionService service;
  DiscussionController(DiscussionService service){this.service=service;}

  @GetMapping public Object feed(@PathVariable String space,@PathVariable String doc){
    return service.feed(space,doc);
  }
  @GetMapping("/board") public Object board(@PathVariable String space,@PathVariable String doc){
    return service.board(space,doc);
  }
  @GetMapping("/image/{shot}") public org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> image(
      @PathVariable String space,@PathVariable String doc,@PathVariable String shot){
    return service.image(space,doc,shot);
  }
  @PostMapping public Object change(@PathVariable String space,@PathVariable String doc,
      @RequestBody DiscussionService.Command input){
    return service.change(space,doc,input);
  }
}
