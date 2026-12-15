/** Schluessel-Konventionen im Blob-Speicher. */
export const blobKey = {
  gpx: (tourId: string) => `tours/${tourId}/track.gpx.gz`,
  photo: (tourId: string, photoId: string) => `tours/${tourId}/photos/${photoId}`,
};
