import { MSG_SUSPENDED, isAccountSuspended } from '../../libs/account-status';
import { BadRequestException, Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { User, SignupResponse } from '../../libs/dto/user/user';
import { LoginInput, UserInput, SignupInput, ChangePasswordInput, UpdateProviderProfileInput } from '../../libs/dto/user/user.input';
import { UserStatus, UserRole, UserAuthType } from '../../libs/enums/user.enum';
import { Message } from '../../libs/enums/common.enum';
import { AuthService } from '../auth/auth.service';
import { UserUpdate } from '../../libs/dto/user/user.update';
import { T } from '../../libs/types/common';
import { LikeService } from '../like/like.service';
import { isDemoMode, isReservedNick } from '../../demo/demo-accounts';
import { createSandbox, endSandbox } from '../../demo/sandbox';
import { runAsSystem } from '../../demo/sandbox-context';
import { siteUrl } from '../../demo/demo-data';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { currentSandbox } from '../../demo/sandbox-context';
import { hideDemoSuffix } from '../../demo/demo-suffix';

@Injectable()
export class UserService {
	constructor(
		@InjectModel('User') private readonly userModel: Model<User>,
		@InjectModel('Follow') private readonly followModel: Model<any>,
		@InjectModel('ServiceRequest') private readonly serviceRequestModel: Model<any>,
		@InjectModel('Quote') private readonly quoteModel: Model<any>,
		@InjectModel('Organization') private readonly organizationModel: Model<any>,
		private authService: AuthService,
		private likeService: LikeService,
	) {}

	public async signup(input: SignupInput): Promise<SignupResponse> {
		// Map SignupInput to UserInput format
		// Default role to BUYER if not provided
		const userInput: UserInput = {
			userEmail: input.userEmail,
			userNick: input.userNick,
			userPassword: input.userPassword,
			// A visitor can only become a buyer or a provider, never an admin.
			userRole: input.userRole === UserRole.PROVIDER ? UserRole.PROVIDER : UserRole.BUYER,
			userAuthType: UserAuthType.EMAIL,
		};

		// Check for duplicate email
		const existingEmail = await this.userModel.findOne({ userEmail: userInput.userEmail }).exec();
		if (existingEmail) {
			throw new BadRequestException('Email already registered. Please use a different email or login.');
		}

		if (isReservedNick(userInput.userNick)) throw new BadRequestException('This user nick is reserved. Please use a different one.');

		// Check for duplicate user nick
		const existingNick = await this.userModel.findOne({ userNick: userInput.userNick }).exec();
		if (existingNick) {
			throw new BadRequestException('User nick already exists. Please use a different user nick.');
		}

		// Convert to signup data
		const signupData: any = { ...userInput };
		signupData.userPassword = await this.authService.hashPassword(userInput.userPassword);
		
		try {
			console.log('Creating user with data:', { userEmail: signupData.userEmail, userNick: signupData.userNick, userRole: signupData.userRole });
			const createdUser = await this.userModel.create(signupData);
			console.log('User created successfully:', createdUser._id);
			
			// Fetch full user data with organization populated - using lean() to get plain object
			const fullUser = await this.userModel
				.aggregate([
					{ $match: { _id: createdUser._id } },
					{
						$lookup: {
							from: 'organizations',
							localField: 'userOrganizationId',
							foreignField: '_id',
							as: 'userOrganization',
						},
					},
					{
						$unwind: { path: '$userOrganization', preserveNullAndEmptyArrays: true },
					},
				])
				.exec();

			// If aggregation fails, fetch user directly as fallback
			let user;
			if (!fullUser.length) {
				console.warn('Aggregation returned empty, fetching user directly');
				const directUser = await this.userModel.findById(createdUser._id).exec();
				if (!directUser) {
				throw new InternalServerErrorException(Message.CREATE_FAILED);
			}
				user = directUser.toObject();
				user.userOrganization = null;
			} else {
				user = fullUser[0];
			}

			const accessToken = await this.authService.createUserToken(user);
			
			return {
				accessToken,
				user,
			};
		} catch (err) {
			console.log('Error, Service.model:', err.message);
			// If it's a validation error we already handled, re-throw it
			if (err instanceof BadRequestException) {
				throw err;
			}
			// Check for MongoDB duplicate key error
			if (err.code === 11000 || err.message?.includes('duplicate key')) {
				const field = err.keyPattern ? Object.keys(err.keyPattern)[0] : 'field';
				throw new BadRequestException(`${field} already exists. Please use a different value.`);
			}
			// Otherwise it might be a validation error from MongoDB schema
			if (err.message) {
				throw new BadRequestException(err.message);
			}
			// Fallback to generic error
			throw new BadRequestException(Message.USED_USER_NICK_OR_EMAIL);
		}
	}

	public async login(input: LoginInput): Promise<User> {
		const { userNick, userPassword } = input;
		
		// First find user with password to verify
		const userWithPassword = await this.userModel
			.findOne({ userNick: userNick })
			.select('+userPassword')
			.exec();

		if (!userWithPassword || userWithPassword.userStatus === UserStatus.DELETE) {
			throw new InternalServerErrorException(Message.NO_USER_NICK);
		}

		const isMatch = await this.authService.comparePassword(userPassword, userWithPassword.userPassword);
		if (!isMatch) throw new InternalServerErrorException(Message.WRONG_PASSWORD);
		// Said only after the right password, so it tells a stranger nothing.
		if (await isAccountSuspended(this.userModel.db, userWithPassword)) throw new UnauthorizedException(MSG_SUSPENDED);

		// Fetch full user data with organization populated
		const fullUser = await this.userModel
			.aggregate([
				{ $match: { _id: userWithPassword._id } },
				{
					$lookup: {
						from: 'organizations',
						localField: 'userOrganizationId',
						foreignField: '_id',
						as: 'userOrganization',
					},
				},
				{
					$unwind: { path: '$userOrganization', preserveNullAndEmptyArrays: true },
				},
			])
			.exec();

		if (!fullUser.length) {
			throw new InternalServerErrorException(Message.NO_USER_NICK);
		}

		const result = fullUser[0];
		result.accessToken = await this.authService.createUserToken(result);
		return result;
	}

	public async demoLoginAvailable(): Promise<boolean> {
		if (!isDemoMode()) return false;
		return !!(await this.userModel.exists({ isDemo: true, demoSandboxId: null, userNick: /^showcase-/ }));
	}

	/** A new temporary account in its own sandbox, without a password. */
	public async demoLogin(role: string, ip: string): Promise<User> {
		if ((role !== 'BUYER' && role !== 'PROVIDER') || !(await this.demoLoginAvailable())) {
			throw new BadRequestException('The demo is not available right now.');
		}
		const { userId } = await createSandbox(this.userModel.db, role, ip, siteUrl());
		// This request is public, so the new sandbox account is only visible to system code.
		const user: any = await runAsSystem(async () => await this.userModel.findById(userId).lean().exec());
		user.accessToken = await this.authService.createUserToken(user);
		return user;
	}

	/**
	 * The other account of the SAME sandbox. Both ids come from the logged-in user, so a real account
	 * (no sandbox) or another visitor's sandbox can never be reached.
	 */
	public async demoSwitchRole(sandboxId: string | undefined, role: string | undefined): Promise<User> {
		const other = role === 'BUYER' ? 'PROVIDER' : role === 'PROVIDER' ? 'BUYER' : null;
		const user: any = sandboxId && other ? await this.userModel.findOne({ demoSandboxId: sandboxId, userRole: other as UserRole }).lean().exec() : null;
		if (!user) throw new BadRequestException('The demo is not available right now.');
		user.accessToken = await this.authService.createUserToken(user);
		return user;
	}

	/** Logout of a demo visitor: the sandbox id comes from the logged-in user, never from the request. */
	public async endDemo(sandboxId: string | undefined): Promise<boolean> {
		if (!sandboxId) return false;
		await endSandbox(this.userModel.db, sandboxId);
		return true;
	}

	/** Only profile fields. Role, status, organization and password can never be changed through this. */
	public async updateUser(userId: ObjectId, input: UserUpdate): Promise<User> {
		const allowed = ['userEmail', 'userPhone', 'userNick', 'userImage', 'userDescription', 'userLanguages'] as const;
		const updateData: any = {};
		for (const key of allowed) if (input[key] !== undefined) updateData[key] = input[key];
		if (updateData.userNick && isReservedNick(updateData.userNick)) throw new BadRequestException('This user nick is reserved.');

		// Update the user
		await this.userModel
			.findOneAndUpdate(
				{
					_id: userId,
					userStatus: UserStatus.ACTIVE,
				},
				updateData,
				{ new: true },
			)
			.exec();
		
		// Fetch full user data with organization populated
		const fullUser = await this.userModel
			.aggregate([
				{ $match: { _id: userId, userStatus: UserStatus.ACTIVE } },
				{
					$lookup: {
						from: 'organizations',
						localField: 'userOrganizationId',
						foreignField: '_id',
						as: 'userOrganization',
					},
				},
				{
					$unwind: { path: '$userOrganization', preserveNullAndEmptyArrays: true },
				},
			])
			.exec();

		if (!fullUser.length) throw new InternalServerErrorException(Message.UPDATE_FAILED);

		const result = fullUser[0];
		result.accessToken = await this.authService.createUserToken(result);
		return result;
	}

	public async getUser(userId: ObjectId, targetId: ObjectId): Promise<User> {
		const search: T = {
			_id: targetId,
			userStatus: {
				$in: [UserStatus.ACTIVE, UserStatus.BLOCK],
			},
		};

		// Get actual counts from database
		const serviceRequestCount = await this.serviceRequestModel.countDocuments({
			reqCreatedByUserId: targetId,
		}).exec();

		const quoteCount = await this.quoteModel.countDocuments({
			quoteCreatedByUserId: targetId,
		}).exec();

		const orgCount = await this.organizationModel.countDocuments({
			orgOwnerUserId: targetId,
		}).exec();

		const targetUser = await this.userModel
			.aggregate([
				{ $match: search },
				{
					$lookup: {
						from: 'organizations',
						let: { userId: '$_id' },
						pipeline: [
							{
								$match: {
									$expr: {
										$eq: ['$orgOwnerUserId', '$$userId'],
									},
								},
							},
							{ $limit: 1 }, // Get first organization owned by user
						],
						as: 'userOrganization',
					},
				},
				{
					$unwind: { path: '$userOrganization', preserveNullAndEmptyArrays: true },
				},
				{
					$addFields: {
						userTotalServiceRequests: serviceRequestCount || 0,
						userTotalQuotes: quoteCount || 0,
						userOrgCount: orgCount || 0,
					},
				},
			])
			.exec();

		if (!targetUser.length) throw new InternalServerErrorException(Message.NO_DATA_FOUND);

		const result = targetUser[0];

		// Users cannot be viewed, liked, or followed - removed
		return result;
	}

	/**
	 * Changes user password after verifying current password.
	 * Security: Verifies current password before allowing change.
	 */
	public async changeMyPassword(userId: ObjectId, input: ChangePasswordInput): Promise<void> {
		const { currentPassword, newPassword } = input;

		// Get user with password field
		const userWithPassword = await this.userModel
			.findById(userId)
			.select('+userPassword')
			.exec();

		if (!userWithPassword || userWithPassword.userStatus !== UserStatus.ACTIVE) {
			throw new BadRequestException('User not found or inactive.');
		}

		// Verify current password
		const isMatch = await this.authService.comparePassword(
			currentPassword,
			userWithPassword.userPassword,
		);
		if (!isMatch) {
			throw new BadRequestException('Current password is incorrect.');
		}

		// Hash new password
		const hashedNewPassword = await this.authService.hashPassword(newPassword);

		// Update password
		await this.userModel
			.findByIdAndUpdate(userId, { userPassword: hashedNewPassword })
			.exec();
	}

	/**
	 * Update provider user profile.
	 * Only allows updating provider-specific user fields.
	 */
	public async updateProviderProfile(userId: ObjectId, input: UpdateProviderProfileInput): Promise<User> {
		const userIdObj = shapeIntoMongoObjectId(userId);

		// Verify user exists and is a PROVIDER
		const user = await this.userModel.findById(userIdObj).exec();
		if (!user) {
			throw new BadRequestException('User not found.');
		}
		if (user.userRole !== UserRole.PROVIDER) {
			throw new BadRequestException('Only PROVIDER users can update provider profiles.');
		}

		// A demo visitor sees the name and email without the sandbox code: sent back unchanged, they stay as stored.
		const sandboxId = currentSandbox();
		if (sandboxId) {
			if (input.providerDisplayName === hideDemoSuffix(user.userNick, sandboxId)) input.providerDisplayName = user.userNick;
			if (input.providerEmail === hideDemoSuffix(user.userEmail, sandboxId)) input.providerEmail = user.userEmail;
		}

		// Build update object with only provided fields
		const updateData: T = {};

		if (input.providerFullName !== undefined) {
			// Map providerFullName to userDescription
			updateData.userDescription = input.providerFullName;
		}
		if (input.providerDisplayName !== undefined) {
			// Check for duplicate userNick if display name is being changed
			if (input.providerDisplayName !== user.userNick) {
				const existingNick = await this.userModel
					.findOne({
						userNick: input.providerDisplayName,
						_id: { $ne: userIdObj },
					})
					.exec();
				if (existingNick) {
					throw new BadRequestException('Display name already exists. Please choose a different name.');
				}
			}
			updateData.userNick = input.providerDisplayName;
		}
		if (input.providerEmail !== undefined) {
			// Check for duplicate email if email is being changed
			if (input.providerEmail !== user.userEmail) {
				const existingEmail = await this.userModel
					.findOne({
						userEmail: input.providerEmail,
						_id: { $ne: userIdObj },
					})
					.exec();
				if (existingEmail) {
					throw new BadRequestException('Email already registered. Please use a different email.');
				}
			}
			updateData.userEmail = input.providerEmail;
		}
		if (input.providerPhone !== undefined) {
			// Check for duplicate phone if phone is being changed
			if (input.providerPhone !== user.userPhone) {
				const existingPhone = await this.userModel
					.findOne({
						userPhone: input.providerPhone,
						_id: { $ne: userIdObj },
					})
					.exec();
				if (existingPhone) {
					throw new BadRequestException('Phone number already registered. Please use a different phone number.');
				}
			}
			updateData.userPhone = input.providerPhone;
		}

		// If no fields to update, return the existing user
		if (Object.keys(updateData).length === 0) {
			return user;
		}

		const updatedUser = await this.userModel
			.findByIdAndUpdate(userIdObj, updateData, { new: true })
			.exec();

		if (!updatedUser) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}

		return updatedUser;
	}

	/**
	 * Get current user's profile (for providers).
	 * Returns the authenticated user's profile data.
	 */
	public async getMyProfile(userId: ObjectId): Promise<User> {
		const userIdObj = shapeIntoMongoObjectId(userId);

		const user = await this.userModel.findById(userIdObj).exec();
		if (!user) {
			throw new BadRequestException('User not found.');
		}

		// Get actual counts from database
		const serviceRequestCount = await this.serviceRequestModel.countDocuments({
			reqCreatedByUserId: userIdObj,
		}).exec();

		const quoteCount = await this.quoteModel.countDocuments({
			quoteCreatedByUserId: userIdObj,
		}).exec();

		const orgCount = await this.organizationModel.countDocuments({
			orgOwnerUserId: userIdObj,
		}).exec();

		const result = await this.userModel
			.aggregate([
				{ $match: { _id: userIdObj } },
				{
					$lookup: {
						from: 'organizations',
						let: { userId: '$_id' },
						pipeline: [
							{
								$match: {
									$expr: {
										$eq: ['$orgOwnerUserId', '$$userId'],
									},
								},
							},
							{ $limit: 1 },
						],
						as: 'userOrganization',
					},
				},
				{
					$unwind: { path: '$userOrganization', preserveNullAndEmptyArrays: true },
				},
				{
					$addFields: {
						userTotalServiceRequests: serviceRequestCount || 0,
						userTotalQuotes: quoteCount || 0,
						userOrgCount: orgCount || 0,
					},
				},
			])
			.exec();

		if (!result.length) {
			throw new InternalServerErrorException(Message.NO_DATA_FOUND);
		}

		return result[0];
	}
}
