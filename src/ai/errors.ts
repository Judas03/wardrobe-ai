import type { PhotoTaggingService } from '../domain/index.js';
import { RequestLimitError } from '../security/requestLimits.js';

type Outcome = Awaited<ReturnType<PhotoTaggingService['analyzePhoto']>>;
type ContractError = Extract<Outcome, { ok: false }>['error'];
export interface PhotoAnalysisError extends ContractError { message: string }
export type PhotoAnalysisOutcome = Exclude<Outcome, { ok: false }> | { ok: false; error: PhotoAnalysisError };

export class PhotoAIError extends Error {
  constructor(readonly code: ContractError['code'], message: string) { super(message); }
}

export function safePhotoError(error: unknown): PhotoAnalysisError {
  if (error instanceof RequestLimitError) return { code: 'INFERENCE_FAILED', message: error.message };
  if (error instanceof PhotoAIError) return { code: error.code, message: error.message };
  // Inspect locally for classification; never return, log or retain raw SDK errors.
  const value = error as { code?: unknown; message?: unknown; status?: unknown } | null;
  const detail = `${value?.code ?? ''} ${value?.message ?? ''} ${value?.status ?? ''}`;
  if (/app.?check|attestation|recaptcha/i.test(detail)) return { code: 'INFERENCE_FAILED',
    message: 'App Check verification failed. Check this app’s provider registration. For local debug mode, register the browser’s token privately in Firebase Console; keep enforcement enabled.' };
  if (/429|quota|resource.exhausted|too.many.requests/i.test(detail)) return { code: 'INFERENCE_FAILED',
    message: 'The model quota or rate limit was reached. Check the project’s AI Logic quota and try later. No automatic retry was sent.' };
  if (/no-api-key|no-app-id|no-model|no-project-id|api.not.enabled|api.key.not.valid|api.key.invalid/i.test(detail)) return { code: 'NOT_CONFIGURED',
    message: 'Firebase AI configuration was rejected. Check this project’s web configuration and AI Logic setup privately.' };
  if (/401|403|permission|forbidden|unauthorized/i.test(detail)) return { code: 'INFERENCE_FAILED',
    message: 'Firebase denied the request. Check App Check registration, API key restrictions and AI Logic permissions. Keep App Check enforcement enabled.' };
  if (/404|model.*not.found|unsupported.*model/i.test(detail)) return { code: 'NOT_CONFIGURED',
    message: 'The configured cloud model is unavailable. Check the model name and availability in this Firebase project.' };
  if (/parse.failed|invalid.content|response.error/i.test(detail)) return { code: 'INVALID_RESPONSE',
    message: 'The model did not return usable structured tags. Try a clearer single-garment photo.' };
  return { code: 'INFERENCE_FAILED', message: 'Photo analysis failed. Check your connection and this project’s Firebase AI Logic setup, then explicitly try again.' };
}
