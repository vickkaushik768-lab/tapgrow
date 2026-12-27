# UPI payments

## How a month gets paid

1. The business opens **Subscription → Create UPI payment**.
2. The server reads the receiving UPI ID per request: `platform_settings.upi_vpa` (editable in Admin → Settings) then `UPI_VPA`. If neither is set it returns **503 `not_configured`** and the UI says so. It never prints a QR that goes nowhere.
3. The server builds an NPCI deep link:
   `upi://pay?pa=vicky876@fam&pn=TapGrow&am=999.00&cu=INR&tn=TAPGROW%20royal-cafe%20Jan-2027&tr=TGXXXXXXXX`
   and stores the intent in `payment_intents` with the VPA, amount, period, note and transaction reference.
4. The page shows the amount, the VPA, a QR of that link, and an "Open in UPI app" button.
5. After paying, the business submits the UPI reference (UTR). The payment is stored as `submitted`, copying the intent's VPA and period. A reference can be used once per business (unique index).
6. An administrator checks the money in the bank app and clicks **Verify** (or **Reject** with a reason). Verification opens the paid period, issues an invoice number, and writes an audit entry.
7. The receipt PDF states the amount, the period, the reference and **the UPI ID the money was paid to**.

## Rules the code enforces

- A business can never set its own payment to verified: there is no endpoint for it, and the admin routes require the admin role.
- The amount is always the plan amount from the database (₹999 = 99900 paise). A payment row whose amount differs is refused at verification.
- `payments.upi_vpa` is written once, from the intent or from the admin's entry. Changing the receiving ID later never rewrites history.
- TapGrow records payments. It never moves money, never holds a balance, and never charges automatically.

## Before you take real money

- [ ] Confirm `vicky876@fam` is the account that should receive payments, and that it is a Google Pay account in the business's name.
- [ ] Make one ₹1 payment to it from a phone, scan the generated QR, and check the amount and note appear correctly in the payer app.
- [ ] Verify that payment in the admin panel and confirm the receipt shows the right UPI ID.
- [ ] Decide how long you will take to verify a submitted reference, and say it on the pricing page.
