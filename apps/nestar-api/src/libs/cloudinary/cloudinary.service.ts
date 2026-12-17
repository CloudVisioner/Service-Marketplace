import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { Message } from '../enums/common.enum';

export interface UploadedImage {
	url: string;
	publicId: string;
}

/** The only place that talks to Cloudinary. The API secret never leaves the backend. */
@Injectable()
export class CloudinaryService {
	private readonly logger = new Logger(CloudinaryService.name);
	private configured = false;

	private ensureConfigured() {
		if (this.configured) return;
		const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
		const api_key = process.env.CLOUDINARY_API_KEY;
		const api_secret = process.env.CLOUDINARY_API_SECRET;
		if (!cloud_name || !api_key || !api_secret) {
			this.logger.error('Cloudinary environment variables are not set');
			throw new InternalServerErrorException(Message.UPLOAD_FAILED);
		}
		cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
		this.configured = true;
	}

	async uploadImage(buffer: Buffer, folder: string): Promise<UploadedImage> {
		this.ensureConfigured();
		return new Promise<UploadedImage>((resolve, reject) => {
			const stream = cloudinary.uploader.upload_stream(
				{ folder, resource_type: 'image', allowed_formats: ['jpg', 'png', 'webp'] },
				(error, result) => {
					if (error || !result) {
						this.logger.error(`Cloudinary upload failed: ${error?.message}`);
						// Wrong cloud name or keys: say so clearly, without leaking details to the user.
						const badCredentials =
							error?.http_code === 401 || error?.http_code === 403 || /cloud_name|api_key|signature/i.test(error?.message || '');
						return reject(
							new InternalServerErrorException(
								badCredentials ? Message.IMAGE_SERVICE_NOT_CONFIGURED : Message.UPLOAD_FAILED,
							),
						);
					}
					resolve({ url: result.secure_url, publicId: result.public_id });
				},
			);
			stream.end(buffer);
		});
	}

	/** Best effort: used to clean up when one image of a batch fails. Never throws. */
	async deleteImages(publicIds: string[]): Promise<void> {
		if (!publicIds.length) return;
		try {
			this.ensureConfigured();
			await cloudinary.api.delete_resources(publicIds);
		} catch (err: any) {
			this.logger.error(`Could not delete uploaded images ${publicIds.join(', ')}: ${err?.message}`);
		}
	}
}
