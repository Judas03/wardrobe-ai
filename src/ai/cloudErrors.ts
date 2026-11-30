// Only application-authored messages cross this boundary. SDK errors can contain
// request text, response bodies, app identifiers or tokens; never forward them.
export const cloudErrorMessages = {
  CLOUD_NOT_CONFIGURED: 'Cloud help is not configured in this build. Check the deployed Firebase settings and rebuild the app.',
  CLOUD_OFFLINE: 'Cloud help needs an internet connection. No outfit request was sent.',
  CLOUD_NOT_APPROVED: 'Cloud help was declined or its approval expired. No outfit request was sent. Try again to review a new request.',
  CLOUD_PAYLOAD_REJECTED: 'The app stopped the cloud request because it was not text-only. No outfit request was sent.',
  CLOUD_ATTESTATION_FAILED: 'Cloud help stopped at Firebase App Check before outfit generation. Check the web app’s reCAPTCHA Enterprise registration and allowed website domain. For localhost debug mode, register the browser’s debug token privately in Firebase Console.',
  CLOUD_QUOTA_EXCEEDED: 'The cloud model quota or rate limit was reached. Check Firebase AI Logic quota and try later.',
  CLOUD_ACCESS_DENIED: 'Firebase denied cloud generation. Check App Check, API key restrictions and Firebase AI Logic permissions.',
  CLOUD_MODEL_UNAVAILABLE: 'The configured cloud model is unavailable to this Firebase project. Check its model name and availability.',
  CLOUD_REQUEST_REJECTED: 'Firebase rejected the cloud request format or response schema. The app’s cloud request needs correcting.',
  CLOUD_NETWORK_FAILED: 'The browser could not reach cloud generation. Check the connection and whether a browser extension or network filter blocked the request.',
  CLOUD_GENERATION_FAILED: 'Cloud generation failed after approval. No outfit answer was accepted. Please try again later.',
} as const;
export type CloudErrorCode = keyof typeof cloudErrorMessages;
export class CloudFallbackError extends Error {
  constructor(readonly code: CloudErrorCode) { super(cloudErrorMessages[code]); }
}

export function safeCloudGenerationError(error: unknown): CloudFallbackError {
  const value = error as { code?: unknown; message?: unknown; status?: unknown } | null;
  const detail = `${value?.code ?? ''} ${value?.message ?? ''} ${value?.status ?? ''}`;
  const code: CloudErrorCode = /app.?check|attestation|recaptcha/i.test(detail) ? 'CLOUD_ATTESTATION_FAILED'
    : /429|quota|resource.exhausted|too.many.requests/i.test(detail) ? 'CLOUD_QUOTA_EXCEEDED'
    : /404|model.*not.found|unsupported.*model/i.test(detail) ? 'CLOUD_MODEL_UNAVAILABLE'
    : /401|403|permission.denied|forbidden|unauthorized/i.test(detail) ? 'CLOUD_ACCESS_DENIED'
    : /400|invalid.argument|schema|unsupported/i.test(detail) ? 'CLOUD_REQUEST_REJECTED'
    : /fetch|network|connection|offline/i.test(detail) ? 'CLOUD_NETWORK_FAILED'
    : 'CLOUD_GENERATION_FAILED';
  return new CloudFallbackError(code);
}

export function cloudFailureMessage(error: { code: string; message: string }): string {
  if (Object.hasOwn(cloudErrorMessages, error.code)) return cloudErrorMessages[error.code as CloudErrorCode];
  if (error.code === 'INVALID_RESPONSE') return 'Cloud returned an answer that did not pass the app’s outfit or action checks. No suggestion was accepted. Try again or clarify the request.';
  if (error.code === 'UNVERIFIED_SOURCE') return 'The app could not verify that this answer came from the cloud model. No suggestion was accepted.';
  if (error.code === 'TIMEOUT') return 'Cloud help took too long. Its answer will be ignored. Try again to review a new request.';
  if (['DEVICE_UNAVAILABLE', 'NOT_READY', 'INFERENCE_FAILED'].includes(error.code)) return 'Cloud help couldn’t complete this request. Please try again later. No suggestion was accepted.';
  return error.message;
}
