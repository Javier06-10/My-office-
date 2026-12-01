import { describe, expect, it } from "vitest";
import { detailText, REASONING_DETAIL } from "./details";

describe("detalles del estado de un agente", () => {
  it("traduce 'reasoning' y deja el resto tal cual", () => {
    expect(detailText(REASONING_DETAIL, { reasoning: "razonando" })).toBe("razonando");
    expect(detailText("bash", { reasoning: "razonando" })).toBe("bash");
    expect(detailText(undefined, { reasoning: "razonando" })).toBeUndefined();
  });
});
