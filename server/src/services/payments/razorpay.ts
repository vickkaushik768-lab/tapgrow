import { notConfigured } from '../../lib/errors';
import type { PaymentIntent, PaymentProvider } from './provider';

/**
 * NOT IMPLEMENTED. The owner asked for UPI into his Google Pay account instead of Razorpay.
 * This adapter exists so a gateway can be dropped in later without touching subscription,
 * invoice or notification code. It throws rather than pretending to work.
 */
export const razorpayProvider: PaymentProvider = {
  name: 'razorpay',
  implemented: false,
  async createIntent(): Promise<PaymentIntent> {
    throw notConfigured(
      'Razorpay is not implemented in this build. TapGrow collects payment by UPI (see UPI_VPA); a gateway adapter is a documented stub.',
      { provider: 'razorpay', implemented: false },
    );
  },
};
