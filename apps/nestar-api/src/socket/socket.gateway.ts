/** WebSocket server. A connection receives nothing until it sends a valid login token. */
import { Logger } from '@nestjs/common';
import {
	OnGatewayInit,
	SubscribeMessage,
	WebSocketGateway,
	WebSocketServer
} from '@nestjs/websockets';
import { Server } from 'ws';
import WebSocket = require('ws');
import { AuthService } from '../components/auth/auth.service';
import { isWsOriginAllowed } from '../libs/security';
import { User } from '../libs/dto/user/user';

/** Close code: a wrong token. */
export const WS_CLOSE_UNAUTHORIZED = 4401;
/** Close code: the page that opened the socket is not our frontend (production). */
export const WS_CLOSE_FORBIDDEN_ORIGIN = 4403;
interface NotificationPayload {
	event?: string;
	_id: string;
	type: string;
	message: string;
	messageKey?: string;
	messageArg?: string;
	read: boolean;
	createdAt: Date;
}

@WebSocketGateway({
	transports: ['websocket'],
	secure: false
})
export class SocketGateway implements OnGatewayInit {
	private logger: Logger = new Logger('SocketGateway');
	private summaryClient: number = 0;

	clientAuthMap: Map<WebSocket, User> = new Map();
	constructor(private authService: AuthService) {}

	@WebSocketServer()
	server: Server;

	public afterInit(server: Server) {
		this.logger.verbose(`WebSocket Server Initialized total: ${this.summaryClient}`);
	}

	/** First message after connecting: { event: 'auth', data: '<login token>' }. Never the URL. */
	@SubscribeMessage('auth')
	public async handleAuth(client: WebSocket, token: unknown): Promise<void> {
		if (this.clientAuthMap.has(client)) return; // already logged in on this connection

		let authUser: User;
		try {
			if (typeof token !== 'string' || !token) throw new Error('no token');
			authUser = await this.authService.verifyUserToken(token);
		} catch (err) {
			this.logger.debug(`Token verification failed: ${err.message}`);
			client.close(WS_CLOSE_UNAUTHORIZED, 'Invalid token');
			return;
		}
		// The client may have closed or been authenticated by another message while we were checking.
		if (client.readyState !== WebSocket.OPEN || this.clientAuthMap.has(client)) return;

		this.summaryClient++;
		this.clientAuthMap.set(client, authUser);
		this.logger.verbose(`Connection [${authUser.userNick}] & total [${this.summaryClient}]`);

		client.send(JSON.stringify({ event: 'authenticated' }));
	}

	/**
	 * A connection gets nothing until it sends a valid token. There is no public room: chat messages are saved by the
	 * API (components/message) and only their two owners are told.
	 */
	public handleConnection(client: WebSocket, req?: any) {
		// Production: only a page from FRONTEND_URL may open the socket.
		if (!isWsOriginAllowed(req?.headers?.origin)) client.close(WS_CLOSE_FORBIDDEN_ORIGIN, 'Origin not allowed');
	}

	public handleDisconnect(client: WebSocket) {
		const authUser = this.clientAuthMap.get(client);
		if (!authUser) return; // never logged in: it was never counted

		this.summaryClient--;
		this.clientAuthMap.delete(client);
		this.logger.verbose(`Disconnection [${authUser.userNick}] & total [${this.summaryClient}]`);
	}

	/** Sends to every open connection of one logged-in user. */
	public emitToUser(userId: string, payload: object): number {
		let sent = 0;
		this.server?.clients.forEach((client) => {
			if (this.clientAuthMap.get(client)?._id.toString() === userId && client.readyState === WebSocket.OPEN) {
				client.send(JSON.stringify(payload));
				sent++;
			}
		});
		return sent;
	}

	public emitNotification(userId: string, notification: NotificationPayload) {
		this.emitToUser(userId, {
			event: 'notification',
			_id: notification._id,
			type: notification.type,
			message: notification.message,
			read: notification.read,
			createdAt: notification.createdAt,
		});
	}
}
