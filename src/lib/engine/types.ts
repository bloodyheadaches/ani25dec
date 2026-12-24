export type MediaType = 'photo' | 'video';

export interface PhotoRecord {
  id: string;
  filename: string;
  type: MediaType;
  original: string;
  thumb: string;
  width: number;
  height: number;
  aspect: number;
  avgColor: string;
  durationSeconds: number;
  originalBytes: number;
  /** Small, silent, low-bitrate looping clip used for the tree thumbnail. Only set for videos. */
  previewVideo?: string;
}

export interface PhotoManifest {
  generatedAt: string;
  count: number;
  photos: PhotoRecord[];
}

export interface TreeEngineEvents {
  onSelect: (photo: PhotoRecord) => void;
  onHover: (photo: PhotoRecord | null) => void;
  onProgress: (loaded: number, total: number) => void;
  onReady: () => void;
}
