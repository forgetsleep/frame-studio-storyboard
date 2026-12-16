package com.videoworkflow.dto;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import com.videoworkflow.serialization.StrictMetricDeserializer;
import java.math.BigDecimal;

public record RetrospectiveInput(
    String publicationId,
    String observedAt,
    String basis,
    String periodStart,
    String source,
    String sourceNote,
    String conclusion,
    String wins,
    String problems,
    String nextAction,
    String correctionNote,
    @JsonDeserialize(using = StrictMetricDeserializer.class) BigDecimal views,
    @JsonDeserialize(using = StrictMetricDeserializer.class) BigDecimal likes,
    @JsonDeserialize(using = StrictMetricDeserializer.class) BigDecimal comments,
    @JsonDeserialize(using = StrictMetricDeserializer.class) BigDecimal favorites,
    @JsonDeserialize(using = StrictMetricDeserializer.class) BigDecimal shares,
    @JsonDeserialize(using = StrictMetricDeserializer.class) BigDecimal followers
) {
}
