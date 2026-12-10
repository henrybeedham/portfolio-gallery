/**
 * Test photos made on the fly with sharp, so no binary fixtures live in the repo. A photo can carry
 * a caption, keywords, a capture date and an EXIF orientation, which is what the metadata code
 * reads on upload.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

export interface PhotoOptions {
	width?: number;
	height?: number;
	/** Fill colour, e.g. '#3366cc'. */
	color?: string;
	/** Written as EXIF ImageDescription (Lightroom's Caption). */
	caption?: string;
	/** Written as XMP dc:subject. */
	keywords?: string[];
	/** EXIF DateTimeOriginal, 'YYYY:MM:DD HH:MM:SS'. */
	takenAt?: string;
	/** EXIF orientation (1–8); 6 means the camera was turned 90° clockwise. */
	orientation?: number;
	format?: 'jpeg' | 'png' | 'webp';
}

function xmp(keywords: string[]) {
	const items = keywords.map((word) => `<rdf:li>${word}</rdf:li>`).join('');
	return (
		'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
		'<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
		`<dc:subject><rdf:Bag>${items}</rdf:Bag></dc:subject>` +
		'</rdf:Description></rdf:RDF></x:xmpmeta>'
	);
}

export async function makePhoto(options: PhotoOptions = {}): Promise<Buffer> {
	const { width = 640, height = 427, color = '#3366cc', format = 'jpeg' } = options;
	let image = sharp({ create: { width, height, channels: 3, background: color } });
	const ifd0: Record<string, string> = {};
	if (options.caption) ifd0.ImageDescription = options.caption;
	const exif: Record<string, Record<string, string>> = {};
	if (Object.keys(ifd0).length) exif.IFD0 = ifd0;
	if (options.takenAt) exif.IFD2 = { DateTimeOriginal: options.takenAt };
	if (Object.keys(exif).length) image = image.withExif(exif);
	if (options.keywords?.length) image = image.withXmp(xmp(options.keywords));
	if (options.orientation) image = image.withMetadata({ orientation: options.orientation });
	if (format === 'png') return image.png().toBuffer();
	if (format === 'webp') return image.webp().toBuffer();
	return image.jpeg({ quality: 80 }).toBuffer();
}

/** Writes a photo to `dir` and returns its path. */
export async function writePhoto(
	dir: string,
	name: string,
	options: PhotoOptions = {}
): Promise<string> {
	fs.mkdirSync(dir, { recursive: true });
	const file = path.join(dir, name);
	fs.writeFileSync(file, await makePhoto(options));
	return file;
}
