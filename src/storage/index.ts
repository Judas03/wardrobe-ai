import type { CreateWardrobeRepository } from '../domain/index.js';
import { createWardrobeRepositoryWithHooks } from './repository.js';

export const createWardrobeRepository: CreateWardrobeRepository = options =>
  createWardrobeRepositoryWithHooks(options);
