package com.videoworkflow.serialization;

import com.fasterxml.jackson.core.*;
import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.math.BigDecimal;

public class StrictMetricDeserializer extends JsonDeserializer<BigDecimal> {
  @Override public BigDecimal deserialize(JsonParser parser, DeserializationContext context) throws IOException {
    if (parser.currentToken() != JsonToken.VALUE_NUMBER_INT) {
      throw context.weirdStringException(parser.getText(), BigDecimal.class, "指标必须为整数，未知请留空");
    }
    return parser.getDecimalValue();
  }
}
