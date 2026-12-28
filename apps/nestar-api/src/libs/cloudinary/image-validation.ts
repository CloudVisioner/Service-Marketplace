/** Upload checks: size limit and real file content (jpg, png or webp), not just the file name. */
import { BadRequestException } from '@nestjs/common';
import { Readable } from 'stream';
import { Message } from '../enums/common.enum';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

/** Looks at the first bytes of the file (not the name or the browser's mime type). */
export function detectImageType(buf: Buffer): ImageMime | null {
	if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
	if (
		buf.length >= 8 &&
		buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
	) {
		return 'image/png';
	}
	if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
		return 'image/webp';
	}
	return null;
}

/** Reads an upload stream into memory, stopping as soon as it is bigger than the limit. */
export async function readLimited(stream: Readable, maxBytes = MAX_IMAGE_BYTES): Promise<Buffer> {
	const chunks: Buffer[] = [];
	let size = 0;
	try {
		for await (const chunk of stream) {
			const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			size += buf.length;
			if (size > maxBytes) {
				stream.destroy();
				throw new BadRequestException(Message.IMAGE_TOO_LARGE);
			}
			chunks.push(buf);
		}
	} catch (err: any) {
		if (err instanceof BadRequestException) throw err;
		// graphql-upload stops the stream with an error when the file is over its own size limit
		if (/exceeds|size limit|truncated/i.test(err?.message || '')) {
			throw new BadRequestException(Message.IMAGE_TOO_LARGE);
		}
		throw new BadRequestException(Message.UPLOAD_FAILED);
	}
	return Buffer.concat(chunks);
}

/** Reads, size-checks and content-checks one uploaded file. Returns the bytes if it is a real jpg/png/webp. */
export async function readValidImage(stream: Readable): Promise<Buffer> {
	const buffer = await readLimited(stream);
	if (buffer.length === 0) throw new BadRequestException(Message.UPLOAD_FAILED);
	if (!detectImageType(buffer)) throw new BadRequestException(Message.PROVIDE_ALLOWED_FORMAT);
	return buffer;
}
