/** Guard for public pages: reads the user if a token is sent, never refuses the request. */
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AuthService } from '../auth.service';

@Injectable()
export class WithoutGuard implements CanActivate {
	constructor(private authService: AuthService) {}

	async canActivate(context: ExecutionContext | any): Promise<boolean> {

		if (context.contextType === 'graphql') {
			const request = context.getArgByIndex(2).req,
				bearerToken = request.headers.authorization;

			if (bearerToken) {
				try {
					const token = bearerToken.split(' ')[1],
						authUser = await this.authService.verifyUserToken(token);
					request.body.authUser = authUser;
				} catch (err) {
					request.body.authUser = null;
				}
			} else request.body.authUser = null;

			return true;
		}
	

		// description => http, rpc, gprs and etc are ignored
	}
}
