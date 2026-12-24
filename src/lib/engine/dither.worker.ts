import { ditherRGBA } from './ditherCore';

interface DitherRequest {
  id: number;
  buffer: ArrayBuffer;
  width: number;
  height: number;
  levels: number;
  strength: number;
}

interface DitherResponse {
  id: number;
  buffer: ArrayBuffer;
}

// Typed by hand instead of pulling in the "webworker" lib, which clashes with
// the DOM lib the rest of the project is type-checked against.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<DitherRequest>) => void) | null;
  postMessage: (message: DitherResponse, transfer: Transferable[]) => void;
};

scope.onmessage = (e) => {
  const { id, buffer, width, height, levels, strength } = e.data;
  const data = new Uint8ClampedArray(buffer);
  ditherRGBA(data, width, height, levels, strength);
  scope.postMessage({ id, buffer: data.buffer as ArrayBuffer }, [data.buffer as ArrayBuffer]);
};
