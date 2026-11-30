import type { ChatAction, ChatAgent, ChatContext, ChatTurn } from '../../ai/chatAgent.js';
import type { OutfitRecommendations, OutfitService } from '../../ai/outfitRecommendations.js';
import type { Garment, OutfitRequest, OutfitWeatherContext, PhotoInput, PhotoTaggingService, ReviewedTags, WardrobeRepositoryV1 } from '../../domain/index.js';
import type { Town, WeatherDay, WeatherService } from '../../weather/weather.js';
import type { StylingService } from '../../ai/stylingGuide.js';
import type { TryOnService } from '../../ai/tryOn.js';

export interface StylistServices { cloudFallback?: import('../../ai/cloudFallback.js').CloudFallbackFactory; agent: ChatAgent; outfits: OutfitService; photos: PhotoTaggingService; weather: WeatherService; styling?: StylingService; tryOn?: TryOnService }
export interface StylistProps extends StylistServices { repository: WardrobeRepositoryV1 }
export type ClothingStatus = 'AVAILABLE' | 'LAUNDRY' | 'UNAVAILABLE';
export const statusLabels = { AVAILABLE: 'Ready to wear', LAUNDRY: 'In the laundry', UNAVAILABLE: 'Not available', WEARING: 'Wearing' } as const;
export interface Message extends ChatTurn {
  id: string;
  outfits?: OutfitRecommendations;
  weather?: OutfitWeatherContext;
  garmentId?: string;
  outfitFollowup?: OutfitRequest;
}
export interface PhotoDraft {
  photo: PhotoInput; url: string; stage: 'consent' | 'review';
  label: string; tags: ReviewedTags; origin: 'MANUAL' | 'AI_ASSISTED_REVIEW'; status: ClothingStatus;
}
export type Confirmation = { kind: 'AVAILABILITY'; garment: Garment; status: ClothingStatus }
  | { kind: 'RENAME'; garment: Garment; label: string }
  | { kind: 'DELETE'; garment: Garment };
export interface PendingLocation {
  kind: 'OUTFIT' | 'WEATHER'; occasion?: string; preferences?: string; day: WeatherDay; time?: string;
  requiredGarmentIds?: OutfitRequest['requiredGarmentIds'];
}
export type LocationAction = Extract<ChatAction, { action: 'OUTFIT' | 'WEATHER' }> & { requiredGarmentIds?: OutfitRequest['requiredGarmentIds'] };
export interface StylistState {
  context: ChatContext; town: Town | null;
}
