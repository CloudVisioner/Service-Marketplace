/** GraphQL entry points for accounts and image uploads. Sign-up and login are rate limited here. */
import { ADMIN_ROLES } from '../../libs/account-status';
import { Mutation, Resolver, Query, Args, Context } from '@nestjs/graphql';
import { clientIp, limitedLogin, limitedSignup } from '../../libs/security';
import { UserService } from './user.service';
import { BadRequestException, InternalServerErrorException, UseGuards } from '@nestjs/common';
import { LoginInput, SignupInput, ChangePasswordInput, UpdateProviderProfileInput } from '../../libs/dto/user/user.input';
import { User, SignupResponse } from '../../libs/dto/user/user';
import { AuthGuard } from '../auth/guards/auth.guard';
import { AuthUser } from '../auth/decorators/authUser.decorator';
import type { ObjectId } from 'mongoose';
import { UserRole } from '../../libs/enums/user.enum';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserUpdate } from '../../libs/dto/user/user.update';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { CloudinaryService } from '../../libs/cloudinary/cloudinary.service';
import { readValidImage } from '../../libs/cloudinary/image-validation';
import { WithoutGuard } from '../auth/guards/without.guard';
import { GraphQLUpload, FileUpload } from 'graphql-upload';
import { Message } from '../../libs/enums/common.enum';

const UPLOAD_TARGETS = ['user', 'organization', 'articles'];

@Resolver()
export class UserResolver {
	constructor(
		private readonly userService: UserService,
		private readonly cloudinaryService: CloudinaryService,
	) {}

	@Mutation(() => SignupResponse)
	public async signup(@Args('input') input: SignupInput, @Context() ctx: any): Promise<SignupResponse> {
		return await limitedSignup(ctx, () => this.userService.signup(input));
	}

	@Mutation(() => User)
	public async login(@Args('input') input: LoginInput, @Context() ctx: any): Promise<User> {
		return await limitedLogin('user', input.userNick, ctx, () => this.userService.login(input));
	}

	@Query(() => Boolean)
	public async demoLoginAvailable(): Promise<boolean> {
		return await this.userService.demoLoginAvailable();
	}

	@Mutation(() => User)
	public async demoLogin(@Args('role') role: string, @Context() ctx: any): Promise<User> {
		return await this.userService.demoLogin(role, clientIp(ctx));
	}

	@UseGuards(AuthGuard)
	@Mutation(() => User)
	public async demoSwitchRole(@AuthUser() user: any): Promise<User> {
		return await this.userService.demoSwitchRole(user?.demoSandboxId, user?.userRole);
	}

	@UseGuards(AuthGuard)
	@Mutation(() => Boolean)
	public async endDemoSandbox(@AuthUser() user: any): Promise<boolean> {
		return await this.userService.endDemo(user?.demoSandboxId);
	}

	@UseGuards(AuthGuard)
	@Query(() => String)
	public async checkAuth(@AuthUser('userNick') userNick: string): Promise<string> {
		return await `Hi ${userNick}`;
	}

	@Roles(UserRole.BUYER, UserRole.PROVIDER)
	@UseGuards(RolesGuard)
	@Query(() => String)
	public async checkAuthRoles(@AuthUser() authUser: User): Promise<string> {
		return await `Hi ${authUser.userNick}, you are ${authUser.userRole} (userId: ${authUser._id}) `;
	}

	@UseGuards(AuthGuard)
	@Mutation(() => User)
	public async updateUser(
		@Args('input') input: UserUpdate,
		@AuthUser('_id') userId: ObjectId,
	): Promise<User> {
		delete input._id;
		return await this.userService.updateUser(userId, input);
	}

	@UseGuards(WithoutGuard)
	@Query(() => User)
	public async getUser(
		@Args('userId', { nullable: true }) input: string | null,
		@AuthUser('_id') userId: ObjectId | null,
	): Promise<User> {
		
		// If input is empty/null, use authenticated user's ID as fallback
		let targetId: ObjectId;
		if (input && input.trim() !== '') {
			targetId = shapeIntoMongoObjectId(input, 'userId');
		} else if (userId) {
			// Fallback to authenticated user's ID from JWT token
			targetId = userId;
		} else {
			throw new BadRequestException('User ID is required. Please provide a valid userId or ensure you are authenticated.');
		}
		
		// Use authenticated user's ID for authorization check, or targetId if not authenticated
		const authUserId = userId || targetId;
		return await this.userService.getUser(authUserId, targetId);
	}

	/** Uploads one picture. The file is checked for size and real image type before it leaves the server. */
	@UseGuards(AuthGuard)
	@Mutation((returns) => String)
	public async imageUploader(
		@Args({ name: 'file', type: () => GraphQLUpload })
		file: FileUpload | Promise<FileUpload>, // union type on purpose: a plain `Promise` type makes the ValidationPipe break
		@Args('target') target: string,
		@AuthUser() authUser: User,
	): Promise<string> {
		this.assertUploadAllowed(target, authUser);

		const { createReadStream } = await file;
		const buffer = await readValidImage(createReadStream());
		const uploaded = await this.cloudinaryService.uploadImage(buffer, `sme/${target}`);
		return uploaded.url;
	}

	/** Uploads several pictures. If one fails, the ones already uploaded in this request are removed. */
	@UseGuards(AuthGuard)
	@Mutation((returns) => [String])
	public async imagesUploader(
		@Args('files', { type: () => [GraphQLUpload] })
		files: Promise<FileUpload>[],
		@Args('target') target: string,
		@AuthUser() authUser: User,
	): Promise<string[]> {
		this.assertUploadAllowed(target, authUser);

		const results = await Promise.allSettled(
			files.map(async (file) => {
				const { createReadStream } = await file;
				const buffer = await readValidImage(createReadStream());
				return await this.cloudinaryService.uploadImage(buffer, `sme/${target}`);
			}),
		);

		const uploaded = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
		const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
		if (failed) {
			// One image failed: remove the ones that were already uploaded in this request.
			await this.cloudinaryService.deleteImages(uploaded.map((u) => u.publicId));
			throw failed.reason instanceof BadRequestException || failed.reason instanceof InternalServerErrorException
				? failed.reason
				: new BadRequestException(Message.UPLOAD_FAILED);
		}
		return uploaded.map((u) => u.url);
	}

	/** Only known targets are allowed, and only admins may upload to "articles". */
	private assertUploadAllowed(target: string, authUser: User): void {
		if (!UPLOAD_TARGETS.includes(target)) throw new BadRequestException(Message.INVALID_UPLOAD_TARGET);
		if (target === 'articles' && !ADMIN_ROLES.includes(authUser?.userRole)) {
			throw new BadRequestException(Message.ONLY_SPECIFIC_ROLES_ALLOWED);
		}
	}

	@UseGuards(AuthGuard)
	@Mutation(() => Boolean)
	public async changeMyPassword(
		@Args('input') input: ChangePasswordInput,
		@AuthUser('_id') userId: ObjectId,
	): Promise<boolean> {
		await this.userService.changeMyPassword(userId, input);
		return true;
	}

	/**
	 * Get current user's profile (for providers).
	 * Returns the authenticated user's profile data.
	 */
	@Roles(UserRole.PROVIDER)
	@UseGuards(AuthGuard, RolesGuard)
	@Query(() => User)
	public async getMyProfile(
		@AuthUser('_id') userId: ObjectId,
	): Promise<User> {
		return await this.userService.getMyProfile(userId);
	}

	/**
	 * Update provider user profile.
	 * Only allows updating provider-specific user fields.
	 */
	@Roles(UserRole.PROVIDER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => User)
	public async updateProviderProfile(
		@Args('input') input: UpdateProviderProfileInput,
		@AuthUser('_id') userId: ObjectId,
	): Promise<User> {
		return await this.userService.updateProviderProfile(userId, input);
	}
}
