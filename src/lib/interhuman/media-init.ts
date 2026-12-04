/**
 * Find the initialization segment at the start of a recording's first
 * MediaRecorder chunk: the WebM header (everything before the first Cluster),
 * or the fragmented-MP4 `ftyp`/`moov` boxes (everything before the first
 * `moof`).
 *
 * A stream session must receive the init segment before any media that
 * depends on it (ih6010). The first session gets it naturally in chunk 0; a
 * session opened after a reconnect does not, so the live client prepends it
 * to the first chunk it sends there.
 *
 * No runtime imports, so this runs under `node --test`.
 */

const WEBM_EBML_MAGIC = [0x1a, 0x45, 0xdf, 0xa3];
const WEBM_CLUSTER_ID = [0x1f, 0x43, 0xb6, 0x75];

function startsWith(bytes: Uint8Array, magic: number[], at = 0): boolean {
  if (bytes.length < at + magic.length) return false;
  return magic.every((b, i) => bytes[at + i] === b);
}

function fourcc(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
}

/**
 * Length in bytes of the init segment at the start of `bytes`, or -1 when it
 * isn't a WebM or fragmented-MP4 start, or the first media unit isn't in it.
 */
export function initSegmentLength(bytes: Uint8Array): number {
  if (startsWith(bytes, WEBM_EBML_MAGIC)) {
    for (let i = 4; i + 3 < bytes.length; i++) {
      if (startsWith(bytes, WEBM_CLUSTER_ID, i)) return i;
    }
    return -1;
  }

  // Fragmented MP4: walk the top-level boxes until the first movie fragment.
  let offset = 0;
  let sawMoov = false;
  while (offset + 8 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    let size = view.getUint32(0);
    const type = fourcc(bytes, offset + 4);
    if (offset === 0 && type !== "ftyp") return -1;
    if (type === "moof") return sawMoov ? offset : -1;
    if (type === "moov") sawMoov = true;
    if (size === 1) {
      if (offset + 16 > bytes.length) return -1;
      const big = new DataView(bytes.buffer, bytes.byteOffset + offset + 8, 8).getBigUint64(0);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) return -1;
      size = Number(big);
    }
    if (size < 8) return -1;
    offset += size;
  }
  return -1;
}

/**
 * Offset of the first media unit that starts inside `bytes` — a WebM Cluster
 * or a fragmented-MP4 `moof` box — or -1 if none does. A session opened after
 * a reconnect starts from there (after the init segment), so it never
 * receives the tail of a unit whose start went to the dropped session.
 */
export function firstMediaUnitOffset(bytes: Uint8Array, kind: "webm" | "mp4"): number {
  if (kind === "webm") {
    for (let i = 0; i + 3 < bytes.length; i++) {
      if (startsWith(bytes, WEBM_CLUSTER_ID, i)) return i;
    }
    return -1;
  }
  for (let i = 0; i + 7 < bytes.length; i++) {
    if (bytes[i + 4] === 0x6d && fourcc(bytes, i + 4) === "moof") {
      const size = new DataView(bytes.buffer, bytes.byteOffset + i, 4).getUint32(0);
      if (size >= 8) return i;
    }
  }
  return -1;
}

/** Which container an init segment belongs to. */
export function containerOf(init: Uint8Array): "webm" | "mp4" {
  return startsWith(init, WEBM_EBML_MAGIC) ? "webm" : "mp4";
}
