/**
 * Superwall records Ask to Buy as a failed transaction whose message is exactly
 * this string. Cancel and payment errors use other messages and must not match.
 */
export const ASK_TO_BUY_MESSAGE = 'Needs parental approval';

type AskToBuyEvent = {
  event?: unknown;
  message?: unknown;
  error?: unknown;
};

export function isAskToBuyFailure(event: AskToBuyEvent): boolean {
  if (event.event !== 'transactionFail') return false;
  return event.message === ASK_TO_BUY_MESSAGE || event.error === ASK_TO_BUY_MESSAGE;
}

/** `pending`: waiting on the parent. `approved`: Apple reports the subscription active. */
export type AskToBuyState = 'pending' | 'approved';

type Listener = (state: AskToBuyState) => void;
const listeners = new Set<Listener>();

export function subscribeAskToBuy(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyAskToBuy(state: AskToBuyState = 'pending'): void {
  for (const listener of listeners) listener(state);
}
