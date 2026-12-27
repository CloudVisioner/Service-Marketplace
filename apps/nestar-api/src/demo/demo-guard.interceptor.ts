import { CallHandler, ExecutionContext, ForbiddenException, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';

/**
 * A demo visitor can do what a normal user does inside their own sandbox. Blocked: changing the login itself
 * (the account is temporary) and uploading files (anyone could put files on our server without signing up).
 */
export const BLOCKED_FOR_DEMO = new Set(['changeMyPassword', 'updateUser', 'imageUploader', 'imagesUploader']);

export const DEMO_BLOCKED_MESSAGE = 'This is a demo account: login details cannot be changed and files cannot be uploaded.';

@Injectable()
export class DemoGuardInterceptor implements NestInterceptor {
	intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
		if (context.getType<string>() === 'graphql') {
			// Interceptors run after the guards, which put the user (read from the database) on the request.
			const field = (context.getArgByIndex(3) as any)?.fieldName;
			const user = (context.getArgByIndex(2) as any)?.req?.body?.authUser;
			if (user?.isDemo && BLOCKED_FOR_DEMO.has(field)) throw new ForbiddenException(DEMO_BLOCKED_MESSAGE);
		}
		return next.handle();
	}
}
