import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import {JwtModule} from '@nestjs/jwt'
import {HttpModule} from '@nestjs/axios'
import { MongooseModule } from '@nestjs/mongoose';
import UserSchema from '../../schemas/User.model';
import { getJwtSecret } from './jwt-secret';

@Module({
	imports: [
		HttpModule,
		// A factory runs at startup, after .env is loaded, so a missing secret stops the app there.
		JwtModule.registerAsync({
			useFactory: () => ({ secret: getJwtSecret(), signOptions: { expiresIn: '30d' } }),
		}),
		MongooseModule.forFeature([{ name: 'User', schema: UserSchema }]),
	],
	providers: [AuthService],
	exports: [AuthService],
})
export class AuthModule {}
