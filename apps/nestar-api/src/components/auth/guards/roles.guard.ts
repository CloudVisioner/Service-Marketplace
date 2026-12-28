/** Guard: the logged-in user must have one of the roles named with @Roles (buyer, provider, admin). */
import { BadRequestException, CanActivate, ExecutionContext, Injectable, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from '../auth.service';
import { Message } from '../../../libs/enums/common.enum';

@Injectable()
export class RolesGuard implements CanActivate {
	constructor(
		private reflector: Reflector,
		private authService: AuthService,
	) {}

	async canActivate(context: ExecutionContext | any): Promise<boolean> {
		const roles = this.reflector.get<string[]>('roles', context.getHandler());
		if (!roles) return true;


		if (context.contextType === 'graphql') {
			const request = context.getArgByIndex(2).req;
			const bearerToken = request.headers.authorization;
			if (!bearerToken) throw new BadRequestException(Message.TOKEN_NOT_EXIST);

			const token = bearerToken.split(' ')[1];

			try {
				const authUser = await this.authService.verifyUserToken(token);

				const roleStrings = roles.map(role => String(role));
				const userRoleString = String(authUser.userRole);
				const hasRole = roleStrings.includes(userRoleString);

				if (!authUser || !hasRole) {
					throw new ForbiddenException(Message.ONLY_SPECIFIC_ROLES_ALLOWED);
				}

				request.body.authUser = authUser;
				return true;
			} catch (err) {
				throw new UnauthorizedException(err.message || Message.NOT_AUTHENTICATED);
			}
		}

		// http, rpc, gprs and etc are ignored
	}
}
