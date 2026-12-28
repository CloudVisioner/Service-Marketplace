import { BadRequestException, ValidationPipe } from '@nestjs/common';

/**
 * The global input check. Used by main.ts AND by the e2e tests, so tests see the same rules as the real server.
 * Input classes need class-validator decorators on every field, or this pipe rejects the field.
 */
export function createValidationPipe(): ValidationPipe {
	return new ValidationPipe({
		whitelist: true,
		forbidNonWhitelisted: true,
		transform: true,
		transformOptions: {
			enableImplicitConversion: true,
		},
		exceptionFactory: (errors) => {
			const messages = errors.map((error) => {
				// A bad name gets the name message alone, so the website can translate it.
				return error.constraints?.realName ?? Object.values(error.constraints || {}).join(', ');
			});
			return new BadRequestException(messages.join('; ') || 'Validation failed');
		},
	});
}
