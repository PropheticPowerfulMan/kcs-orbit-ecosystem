import { describe, expect, it } from "vitest";
import { confirmedPaymentId } from "./paymentConfirmation";

describe("official receipt prerequisites", () => {
  const payment = {id:"id-42", transactionNumber:"KCS-42", amount:"40.20"};
  it("requires the confirmation from the same operation", () => {
    expect(confirmedPaymentId(payment, "KCS-42", 40.2)).toBe("id-42");
  });
  it.each([null, {}, {...payment,id:""}, {...payment,amount:41}, {...payment,transactionNumber:"other"}])(
    "does not issue a receipt for an incomplete or mismatched result", value => {
      expect(confirmedPaymentId(value, "KCS-42", 40.2)).toBeNull();
    });
});
