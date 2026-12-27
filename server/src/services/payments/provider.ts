export interface PaymentIntent {
  provider: 'upi' | 'razorpay';
  reference: string;
  amountPaise: number;
  note: string;
  payload: Record<string, unknown>;
  qrDataUrl?: string;
}

export interface PaymentProvider {
  readonly name: 'upi' | 'razorpay';
  readonly implemented: boolean;
  createIntent(input: {
    amountPaise: number;
    businessName: string;
    businessCode: string;
    periodStart: string;
    periodEnd: string;
    payeeVpa: string;
    payeeName: string;
  }): Promise<PaymentIntent>;
}
