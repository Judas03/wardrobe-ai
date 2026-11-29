import 'fake-indexeddb/auto';
import { defineRepositoryContractTests } from '../contracts/repository-suite.js';
import { createWardrobeRepository } from '../../src/storage/index.js';

defineRepositoryContractTests(createWardrobeRepository);
