// Client for the third-party "delivery" API that quotes the account handover fee.
// Failures here are upstream problems, not bugs in the shop, and Nightwatch triage
// relies on them surfacing from this file.

export interface ShippingQuote {
  fee: number;
  etaMinutes: number;
  service: string;
}

export interface QuoteRequest {
  itemCount: number;
  subtotal: number;
}

export interface ShippingClient {
  quote(request: QuoteRequest): Promise<ShippingQuote>;
}

export class ShippingError extends Error {
  readonly upstreamStatus: number | undefined;

  constructor(message: string, upstreamStatus?: number, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ShippingError';
    this.upstreamStatus = upstreamStatus;
  }
}

export interface ShippingClientOptions {
  baseUrl: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

function isQuote(value: unknown): value is ShippingQuote {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    Number.isSafeInteger(v.fee) &&
    (v.fee as number) >= 0 &&
    typeof v.etaMinutes === 'number' &&
    typeof v.service === 'string'
  );
}

export function createShippingClient(options: ShippingClientOptions): ShippingClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `${options.baseUrl.replace(/\/$/, '')}/quote`;

  return {
    async quote(request) {
      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(options.timeoutMs),
        });
      } catch (err) {
        const reason =
          err instanceof Error && err.name === 'TimeoutError'
            ? `timed out after ${options.timeoutMs}ms`
            : err instanceof Error
              ? err.message
              : String(err);
        throw new ShippingError(`Shipping API request failed: ${reason}`, undefined, {
          cause: err,
        });
      }

      if (!response.ok) {
        throw new ShippingError(`Shipping API responded ${response.status}`, response.status);
      }

      const body: unknown = await response.json();
      if (!isQuote(body)) throw new ShippingError('Shipping API returned a malformed quote');
      return body;
    },
  };
}
