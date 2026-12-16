/**
 * Lets pdf.js read a saved library file (an IndexedDB Blob) a slice at a time.
 *
 * Handing pdf.js the whole file as bytes copied a 275 MB document into memory
 * two or three times before page 1 could draw. A Blob is disk-backed, so
 * slicing it costs only the bytes pdf.js actually asks for.
 */
export interface RangeTransportLike {
  requestDataRange: (begin: number, end: number) => void;
  onDataRange: (begin: number, chunk: Uint8Array) => void;
  abort: () => void;
}

export interface RangeTransportCtor<T extends RangeTransportLike> {
  new (length: number, initialData: Uint8Array | null): T;
}

/** Files below this open faster as plain bytes. */
export const RANGE_BLOB_MIN_BYTES = 8 * 1024 * 1024;

/** `Blob.arrayBuffer` where it exists, FileReader on older WebViews. */
function readSlice(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsArrayBuffer(blob);
  });
}

export function createBlobRangeTransport<T extends RangeTransportLike>(Transport: RangeTransportCtor<T>, blob: Blob): T {
  const transport = new Transport(blob.size, null);
  let aborted = false;
  const read = (begin: number, end: number, attempt: number) => {
    readSlice(blob.slice(begin, end)).then(
      (buffer) => { if (!aborted) transport.onDataRange(begin, new Uint8Array(buffer)); },
      () => { if (!aborted && attempt < 2) setTimeout(() => read(begin, end, attempt + 1), 150 * (attempt + 1)); },
    );
  };
  transport.requestDataRange = (begin, end) => read(begin, end, 0);
  const abort = transport.abort.bind(transport);
  transport.abort = () => { aborted = true; abort(); };
  return transport;
}

/** True when the Blob starts with `%PDF-`. */
export async function blobLooksLikePdf(blob: Blob): Promise<boolean> {
  if (blob.size < 5) return false;
  const head = new Uint8Array(await readSlice(blob.slice(0, 5)));
  return head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 && head[4] === 0x2d;
}
