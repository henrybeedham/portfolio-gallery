/**
 * Splits a JPEG into its metadata (the APPn and COM segments: EXIF, XMP, IPTC, the ICC profile)
 * and its image (everything else). Lightroom renders the same image data again when only a
 * photo's keywords or caption change, so a republish can send just the metadata and keep the file
 * already here (`updateEmbeddedMetadata` in photos.ts). The Lightroom plugin does the same split
 * in Lua (`JpegParts` in GalleryAPI.lua); change both together.
 */
import crypto from 'node:crypto';

const SOI = 0xd8;
const SOS = 0xda;

function isMetadata(marker: number) {
	return (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
}

interface Segment {
	marker: number;
	start: number;
	end: number;
}

/**
 * The segments before the image data, and where that data starts, or null if this isn't a JPEG
 * laid out the plain way (no padding or stray markers before the scan).
 */
function segments(buf: Buffer): { list: Segment[]; scan: number } | null {
	if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== SOI) return null;
	const list: Segment[] = [];
	let at = 2;
	while (at + 4 <= buf.length) {
		if (buf[at] !== 0xff) return null;
		const marker = buf[at + 1];
		if (marker === SOS) return { list, scan: at };
		// Markers without a length (fill bytes, restarts, another SOI or an EOI) don't belong here.
		if (marker === 0xff || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) return null;
		const end = at + 2 + buf.readUInt16BE(at + 2);
		if (end > buf.length || end < at + 4) return null;
		list.push({ marker, start: at, end });
		at = end;
	}
	return null;
}

export interface JpegParts {
	/** The metadata segments, back to back. */
	metadata: Buffer;
	/** MD5 (hex) of the other segments and the image data: the same for the same pixels. */
	imageHash: string;
}

export function splitJpeg(buf: Buffer): JpegParts | null {
	const parsed = segments(buf);
	if (!parsed) return null;
	const hash = crypto.createHash('md5');
	const metadata: Buffer[] = [];
	for (const segment of parsed.list) {
		const bytes = buf.subarray(segment.start, segment.end);
		if (isMetadata(segment.marker)) metadata.push(bytes);
		else hash.update(bytes);
	}
	hash.update(buf.subarray(parsed.scan));
	return { metadata: Buffer.concat(metadata), imageHash: hash.digest('hex') };
}

/** True if `buf` is nothing but complete metadata segments. */
export function isMetadataSegments(buf: Buffer) {
	let at = 0;
	while (at < buf.length) {
		if (at + 4 > buf.length || buf[at] !== 0xff || !isMetadata(buf[at + 1])) return false;
		const end = at + 2 + buf.readUInt16BE(at + 2);
		if (end > buf.length || end < at + 4) return false;
		at = end;
	}
	return true;
}

/** `original` with its metadata segments swapped for `metadata`; the image data is untouched. */
export function withMetadata(original: Buffer, metadata: Buffer): Buffer | null {
	const parsed = segments(original);
	if (!parsed) return null;
	const rest = parsed.list
		.filter((segment) => !isMetadata(segment.marker))
		.map((segment) => original.subarray(segment.start, segment.end));
	return Buffer.concat([
		original.subarray(0, 2),
		metadata,
		...rest,
		original.subarray(parsed.scan)
	]);
}
