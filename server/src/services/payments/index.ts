import { upiProvider } from './upi';
import { razorpayProvider } from './razorpay';
import type { PaymentProvider } from './provider';

const providers: Record<string, PaymentProvider> = { upi: upiProvider, razorpay: razorpayProvider };

export function getPaymentProvider(name = 'upi'): PaymentProvider {
  const provider = providers[name];
  if (!provider) throw new Error(`Unknown payment provider: ${name}`);
  return provider;
}

export type { PaymentIntent, PaymentProvider } from './provider';
export { buildUpiUri, periodNote } from './upi';
