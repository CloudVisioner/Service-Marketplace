/** Passwords and login tokens: hashing, signing, checking, and the admin login. */
import { MSG_DEMO_ENDED, isSandboxLive } from '../../demo/sandbox';
import { ADMIN_ROLES, MSG_SUSPENDED, isAccountSuspended } from '../../libs/account-status';
import { Message } from '../../libs/enums/common.enum';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import * as bcrypt from 'bcryptjs'
import { User } from '../../libs/dto/user/user';
import { T } from '../../libs/types/common';
import { JwtService } from '@nestjs/jwt'
import { shapeIntoMongoObjectId } from '../../libs/config';
import { isProduction } from '../../libs/security';
import { UserAuthType, UserRole, UserStatus } from '../../libs/enums/user.enum';

@Injectable()
export class AuthService {
    constructor(
        private jwtService: JwtService,
        @InjectModel('User') private userModel: Model<User>,
    ) {}

    public async hashPassword(password: string): Promise<string> {
        const salt = await bcrypt.genSalt();
        return await bcrypt.hash(password, salt);
    }

    public async comparePassword(password: string, hashedPassword: string): Promise<boolean> {
        return await bcrypt.compare(password, hashedPassword);
    }

    /** Signs the login token. It carries who the user is, never the password. */
    public async createUserToken(user: User): Promise<string> {
        const userObj = user['_doc'] ? user['_doc'] : user;
        const payload: T = {
            _id: userObj._id,
            userNick: userObj.userNick,
            userEmail: userObj.userEmail,
            userRole: userObj.userRole,
            userStatus: userObj.userStatus,
            userAuthType: userObj.userAuthType,
            userOrganizationId: userObj.userOrganizationId || null,
            ...(userObj.demoSandboxId && { demoSandboxId: userObj.demoSandboxId }),
        };
        delete payload.userPassword;
        return await this.jwtService.signAsync(payload);
    }

    /**
     * Accepts a token only if it is valid, its demo sandbox is still running, the user still exists
     * and the account is not suspended. Looks the user up by ID only.
     */
    public async verifyUserToken(token: string): Promise<User> {
        const tokenUser = await this.jwtService.verifyAsync(token);
        const userId = shapeIntoMongoObjectId(tokenUser._id);

        // A demo token stops working the moment its sandbox expires, with its own message.
        const sandboxId = (tokenUser as any).demoSandboxId;
        if (sandboxId && !(await isSandboxLive(this.userModel.db, sandboxId))) throw new UnauthorizedException(MSG_DEMO_ENDED);

        // Only by ID: a deleted user's token must never turn into another account with the same nick.
        const dbUser = await this.userModel.findById(userId).exec();
        if (!dbUser) throw new UnauthorizedException(Message.NOT_AUTHENTICATED);
        if (await isAccountSuspended(this.userModel.db, dbUser)) throw new UnauthorizedException(MSG_SUSPENDED);

        return dbUser.toObject();
    }

    /** Email and password login for admin roles only. */
    public async adminLogin(userEmail: string, password: string): Promise<User> {
        const user = await this.userModel.findOne({ userEmail }).select('+userPassword').exec();

        if (!user) {
            throw new UnauthorizedException('Invalid email or password.');
        }

        const isPasswordValid = await this.comparePassword(password, user.userPassword);
        if (!isPasswordValid) {
            throw new UnauthorizedException('Invalid email or password.');
        }

        // Role and suspension are only told after the right password, so they tell a stranger nothing.
        if (!ADMIN_ROLES.includes(user.userRole)) {
            throw new UnauthorizedException('Admin access required.');
        }
        if (user.userStatus !== 'ACTIVE') {
            throw new UnauthorizedException(MSG_SUSPENDED);
        }

        return user.toObject();
    }

    /** Creates the first SUPER_ADMIN. Disabled in production and once a super admin exists. */
    public async adminSignup(userNick: string, userEmail: string, password: string): Promise<User> {
        if (isProduction()) {
            throw new UnauthorizedException('Admin sign-up is disabled.');
        }
        const existingSuperAdmin = await this.userModel.findOne({ userRole: UserRole.SUPER_ADMIN }).exec();
        if (existingSuperAdmin) {
            throw new UnauthorizedException('Super admin already exists. Please use login instead.');
        }

        const existingEmail = await this.userModel.findOne({ userEmail }).exec();
        if (existingEmail) {
            throw new UnauthorizedException('Email already registered.');
        }

        const existingNick = await this.userModel.findOne({ userNick }).exec();
        if (existingNick) {
            throw new UnauthorizedException('User nick already exists.');
        }

        const hashedPassword = await this.hashPassword(password);

        const newAdmin = await this.userModel.create({
            userNick,
            userEmail,
            userPassword: hashedPassword,
            userRole: UserRole.SUPER_ADMIN,
            userStatus: UserStatus.ACTIVE,
            userAuthType: UserAuthType.EMAIL,
        });

        return newAdmin.toObject();
    }
}
