import { useEffect, useState } from "react";
import type { VendorDetail } from "../api/vendorApi";
import { vendorBoothPrice } from "../utils/vendorPricing";
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
export function useVendorPayment(
  vendor: VendorDetail,
  requestedSpace: string | null,
  staff: Record<string, unknown>,
  legacy: Record<string, unknown>,
) {
  const [pricingTime, setPricingTime] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setPricingTime(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const [paymentEdit, setPaymentEdit] = useState<"details" | "partial" | null>(
    null,
  );
  const [paymentDiscount, setPaymentDiscount] = useState("");
  const [paymentPaid, setPaymentPaid] = useState("");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(pricingTime));
  const boothPrice = vendorBoothPrice(
    vendor.category,
    requestedSpace,
    vendor.event_year === 9999 && vendor.responses.test_fixture === true
      ? 2027
      : vendor.event_year,
    today,
  );
  const subtotal =
    typeof staff.payment_subtotal_cents === "number"
      ? staff.payment_subtotal_cents
      : legacy.amount_paid != null && !("payment_paid_cents" in staff)
        ? null
        : boothPrice;
  const discount =
    typeof staff.payment_discount_cents === "number"
      ? staff.payment_discount_cents
      : null;
  const total =
    subtotal === null ? null : Math.max(0, subtotal - (discount ?? 0));
  const legacyPaid =
    legacy.amount_paid == null || legacy.amount_paid === ""
      ? null
      : Number(legacy.amount_paid);
  const paidCents =
    typeof staff.payment_paid_cents === "number"
      ? staff.payment_paid_cents
      : legacyPaid !== null && Number.isFinite(legacyPaid)
        ? Math.round(legacyPaid * 100)
        : null;
  const displayCents = (value: number | null) =>
    value === null ? "-" : money.format(value / 100);
  function openPayment(mode: "details" | "partial") {
    setPaymentDiscount(discount === null ? "" : (discount / 100).toFixed(2));
    setPaymentPaid(paidCents === null ? "" : (paidCents / 100).toFixed(2));
    setPaymentEdit(mode);
  }
  return {
    paymentEdit,
    setPaymentEdit,
    paymentDiscount,
    setPaymentDiscount,
    paymentPaid,
    setPaymentPaid,
    subtotal,
    discount,
    total,
    paidCents,
    displayCents,
    openPayment,
  };
}
