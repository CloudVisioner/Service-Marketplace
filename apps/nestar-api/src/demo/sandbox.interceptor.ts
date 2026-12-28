import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { AuthService } from '../components/auth/auth.service';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { MSG_DEMO_ENDED, extendSandbox } from './sandbox';
import { sandboxStore } from './sandbox-context';

/** A token left over from a demo must not limit a login or sign-up to that sandbox. */
const ALWAYS_PUBLIC = new Set(['login', 'signup', 'adminLogin', 'adminSignup', 'demoLogin', 'demoLoginAvailable']);

/** Mutations the page sends by itself (or to leave): they do not keep a sandbox alive. */
const NOT_AN_ACTION = new Set(['markChatRead', 'endDemoSandbox']);

@Injectable()
export class SandboxInterceptor implements NestInterceptor {
	constructor(
		private readonly authService: AuthService,
		@InjectConnection() private readonly connection: Connection,
	) {}

	async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
		if (context.getType<string>() !== 'graphql') return next.handle();
		const info = context.getArgByIndex(3) as any;
		const field = info?.fieldName;
		const sandboxId = ALWAYS_PUBLIC.has(field) ? null : await this.sandboxOf((context.getArgByIndex(2) as any)?.req);
		if (sandboxId) (context.getArgByIndex(2) as any).req.demoSandboxId = sandboxId; // for demo-suffix.ts
		// Only changes count, not page loads and background refreshes: an open tab must not keep itself alive.
		if (sandboxId && info?.operation?.operation === 'mutation' && !NOT_AN_ACTION.has(field)) await extendSandbox(this.connection, sandboxId);
		return new Observable((subscriber) => sandboxStore.run({ sandboxId }, () => next.handle().subscribe(subscriber)));
	}

	/** From the logged-in user: set by the guard, or read from the token on pages that need no login. */
	private async sandboxOf(req: any): Promise<string | null> {
		let user: any = req?.body?.authUser;
		if (!user) {
			const token = req?.headers?.authorization?.split(' ')[1];
			// An ended demo is told so on every page. Any other bad token just means "not logged in" here.
			if (token) {
				user = await this.authService.verifyUserToken(token).catch((err) => {
					if (err?.message === MSG_DEMO_ENDED) throw err;
					return null;
				});
			}
		}
		return user?.demoSandboxId || null;
	}
}
