type PaymentConfirmation = { id?: unknown; transactionNumber?: unknown; amount?: unknown };

// The register owns both IDs. A timeout or an empty success body is ambiguous.
export function confirmedPaymentId(payment: PaymentConfirmation | null | undefined, reference: string, amount: number) {
  const id = payment?.id;
  if (typeof id !== "string" || !id.trim() || !reference.trim() || payment?.transactionNumber !== reference ||
      !(amount > 0) || !Number.isFinite(amount) || Number(payment.amount) !== amount) return null;
  return id;
}
