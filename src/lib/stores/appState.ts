import { writable } from 'svelte/store';
import type { PhotoRecord } from '../engine/types';

export const selectedPhoto = writable<PhotoRecord | null>(null);
export const hoveredPhoto = writable<PhotoRecord | null>(null);
export const loadProgress = writable({ loaded: 0, total: 0, ready: false });
export const bootComplete = writable(false);
export const photoCount = writable(0);
