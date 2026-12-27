import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import ChatMessageSchema from '../../schemas/ChatMessage.model';
import UserSchema from '../../schemas/User.model';
import { AuthModule } from '../auth/auth.module';
import { SocketModule } from '../../socket/socket.module';
import { MessageResolver } from './message.resolver';
import { MessageService } from './message.service';

@Module({
	imports: [
		MongooseModule.forFeature([
			{ name: 'ChatMessage', schema: ChatMessageSchema },
			{ name: 'User', schema: UserSchema },
		]),
		AuthModule,
		SocketModule,
	],
	providers: [MessageResolver, MessageService],
})
export class MessageModule {}
