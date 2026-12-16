package com.videoworkflow.service;

import com.videoworkflow.dto.WorkspaceDtos.Ticket;
import org.springframework.stereotype.Service;

public interface InvitationDeliveryService {
  Ticket deliver(Ticket issued);
}

@Service
class CopyLinkDelivery implements InvitationDeliveryService {
  public Ticket deliver(Ticket issued) {
    return issued;
  }
}
