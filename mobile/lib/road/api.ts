// Typed wrappers for the `road` edge function (docs/PRD_zoe_road.md section 9).
// Built on the shared apiFetch, which already adds auth + X-Local-Date and unwraps `{ data }`.

import { apiFetch } from '../api';
import type {
  AnswersRequest,
  EventRequest,
  FinishSetupRequest,
  MeetInput,
  MutationResponse,
  ReflectionInput,
  RoadResponse,
  SetupRequest,
} from './types';

/** The app has no shared error class (apiFetch returns `{ error }`), so road calls throw this one. */
export class RoadApiError extends Error {
  readonly code: string | null;

  constructor(message: string, code: string | null) {
    super(message);
    this.name = 'RoadApiError';
    this.code = code;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function roadCall<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const res = await apiFetch<T>(`/road${path}`, { method, body });
  if (res.error || res.data == null) {
    throw new RoadApiError(res.error ?? 'Something went wrong. Please try again.', res.errorCode ?? null);
  }
  return res.data;
}

/** GET /road */
export function getRoad(): Promise<RoadResponse> {
  return roadCall<RoadResponse>('GET', '');
}

/** POST /road/setup */
export function setupRoad(request: SetupRequest): Promise<MutationResponse> {
  return roadCall<MutationResponse>('POST', '/setup', request);
}

/** POST /road/event (Track & Field-only answer) */
export function answerRoadEvent(request: EventRequest): Promise<MutationResponse> {
  return roadCall<MutationResponse>('POST', '/event', request);
}

/** POST /road/finish-setup */
export function finishRoadSetup(request: FinishSetupRequest): Promise<MutationResponse> {
  return roadCall<MutationResponse>('POST', '/finish-setup', request);
}

/** POST /road/meets */
export function createRoadMeet(meet: MeetInput): Promise<MutationResponse> {
  return roadCall<MutationResponse>('POST', '/meets', meet);
}

/** PATCH /road/meets/:id */
export function updateRoadMeet(id: string, changes: Partial<MeetInput>): Promise<MutationResponse> {
  return roadCall<MutationResponse>('PATCH', `/meets/${encodeURIComponent(id)}`, changes);
}

/** DELETE /road/meets/:id */
export function deleteRoadMeet(id: string): Promise<MutationResponse> {
  return roadCall<MutationResponse>('DELETE', `/meets/${encodeURIComponent(id)}`);
}

/** POST /road/meets/:id/reflection */
export function saveRoadReflection(id: string, reflection: ReflectionInput): Promise<MutationResponse> {
  return roadCall<MutationResponse>('POST', `/meets/${encodeURIComponent(id)}/reflection`, reflection);
}

/** POST /road/answers */
export function saveRoadAnswers(request: AnswersRequest): Promise<{ ok: true }> {
  return roadCall<{ ok: true }>('POST', '/answers', request);
}

/** POST /road/dev-reset (tester only) */
export function devResetRoad(): Promise<{ ok: true }> {
  return roadCall<{ ok: true }>('POST', '/dev-reset');
}
