import { InferenceSource, type GenerateContentRequest, type SingleRequestOptions } from 'firebase/ai';
import { photoInputSchema, readInferenceSource, type PhotoTaggingService } from '../domain/index.js';
import { PhotoAIError, safePhotoError, type PhotoAnalysisOutcome } from './errors.js';
import { photoModelOutputSchema, photoRequest } from './photoProtocol.js';

export interface PhotoAIClient {
  verifyAppCheck(): Promise<void>;
  generate(request: GenerateContentRequest, options: SingleRequestOptions): Promise<{
    response: { inferenceSource?: unknown; text(): string };
  }>;
}

// Extended safe messages preserve the v1 error codes and service signature.
export interface FirebasePhotoTaggingService extends PhotoTaggingService {
  analyzePhoto(input: Parameters<PhotoTaggingService['analyzePhoto']>[0]): Promise<PhotoAnalysisOutcome>;
}

export function createPhotoTaggingService(
  getClient: () => PhotoAIClient | Promise<PhotoAIClient>,
  timeoutMs = 60_000,
): FirebasePhotoTaggingService {
  return { async analyzePhoto(input) {
    if (input.signal?.aborted) return { ok: false, error: { code: 'CANCELLED', message: 'Analysis cancelled.' } };
    if (input.consent?.kind !== 'SEND_THIS_PHOTO' || input.consent.granted !== true) {
      return { ok: false, error: { code: 'INFERENCE_FAILED', message: 'Explicit consent to send this exact photo is required.' } };
    }
    const parsed = photoInputSchema.safeParse(input.photo);
    if (!parsed.success) return { ok: false, error: { code: 'INFERENCE_FAILED',
      message: 'Use a prepared JPEG or PNG no larger than 2 MiB and 1600 pixels per edge.' } };
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rejectStop: (error: unknown) => void = () => {};
    const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
    const cancel = () => {
      controller.abort();
      rejectStop(new PhotoAIError('CANCELLED', 'Analysis cancelled. A request already sent may still finish in the cloud.'));
    };
    input.signal?.addEventListener('abort', cancel, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      rejectStop(new PhotoAIError('TIMEOUT', 'Analysis timed out. A request already sent may still finish in the cloud. Check your connection and explicitly try again.'));
    }, timeoutMs);
    const checkActive = () => { if (controller.signal.aborted) throw new PhotoAIError('CANCELLED', 'Analysis cancelled.'); };
    try {
      // The deadline includes App Check and byte encoding, not just model fetch.
      return await Promise.race([stopped, (async (): Promise<PhotoAnalysisOutcome> => {
        const client = await getClient();
        checkActive();
        await client.verifyAppCheck();
        checkActive();
        const bytes = new Uint8Array(await parsed.data.blob.arrayBuffer());
        checkActive();
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 8192) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        }
        const request = photoRequest(btoa(binary), parsed.data.mimeType);
        binary = '';
        const { response } = await client.generate(request, { signal: controller.signal, timeout: timeoutMs });
        checkActive();
        const source = readInferenceSource(response.inferenceSource);
        if (!source.ok || source.value !== InferenceSource.IN_CLOUD) {
          throw new PhotoAIError('UNVERIFIED_SOURCE', 'The SDK did not report the expected IN_CLOUD inference source. No tag hints have been accepted.');
        }
        let json: unknown;
        try {
          const text = response.text();
          if (text.length > 16_384) throw new Error();
          json = JSON.parse(text);
        } catch { throw new PhotoAIError('INVALID_RESPONSE', 'The model returned an empty, blocked or malformed response. Try a clearer single-garment photo.'); }
        const output = photoModelOutputSchema.safeParse(json);
        if (!output.success) throw new PhotoAIError('INVALID_RESPONSE', 'The model response did not match the allowed tag schema. No hints have been accepted.');
        return { ok: true, value: output.data.kind === 'REVIEW'
          ? { kind: 'REVIEW', hints: output.data.hints,
            ...(output.data.label ? { suggestedLabel: output.data.label } : {}), inferenceSource: source.value }
          : { kind: 'CLEARER_PHOTO', message: output.data.message, inferenceSource: source.value } };
      })()]);
    } catch (error) {
      return { ok: false, error: safePhotoError(error) };
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', cancel);
    }
  } };
}
