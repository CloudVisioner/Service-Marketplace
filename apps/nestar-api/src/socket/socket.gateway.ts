import { Logger } from '@nestjs/common';
import {
	OnGatewayInit,
	SubscribeMessage,
	WebSocketGateway,
	WebSocketServer
} from '@nestjs/websockets';
import { Server } from 'ws';
import * as WebSocket from 'ws';
import { AuthService } from '../components/auth/auth.service';
import { isWsOriginAllowed } from '../libs/security';
import { User } from '../libs/dto/user/user';

/** Time a new connection has to send a valid token. */
export const WS_AUTH_TIMEOUT_MS = 5000;
/** Close code: no token, or a wrong token. */
export const WS_CLOSE_UNAUTHORIZED = 4401;
/** Close code: the page that opened the socket is not our frontend (production). */
export const WS_CLOSE_FORBIDDEN_ORIGIN = 4403;

interface MessagePayload {
	event: string;
	text: string;
}

interface InfoPayload {
	event: string;
	totalClients: number;
	userData: User | null;
	action: string;
}

interface NotificationPayload {
	event?: string;
	_id: string;
	type: string;
	message: string;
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
	private authTimers: Map<WebSocket, NodeJS.Timeout> = new Map();
	messageList: MessagePayload[] = [];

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

		this.clearAuthTimer(client);
		this.summaryClient++;
		this.clientAuthMap.set(client, authUser);
		this.logger.verbose(`Connection [${authUser.userNick}] & total [${this.summaryClient}]`);

		client.send(JSON.stringify({ event: 'authenticated' }));

		const infoMsg: InfoPayload = {
			event: 'info',
			totalClients: this.summaryClient,
			userData: authUser,
			action: 'joined',
		};
		this.emitMessage(infoMsg);

		if (this.messageList.length > 0) {
			client.send(JSON.stringify({
				event: 'getMessages',
				list: this.messageList
			}));
		}
	}

	/** A new connection is nobody until it sends a valid token. No token in 5 seconds = closed. */
	public handleConnection(client: WebSocket, req?: any) {
		// Production: only a page from FRONTEND_URL may open the chat socket.
		if (!isWsOriginAllowed(req?.headers?.origin)) {
			client.close(WS_CLOSE_FORBIDDEN_ORIGIN, 'Origin not allowed');
			return;
		}
		const timer = setTimeout(() => {
			this.authTimers.delete(client);
			if (!this.clientAuthMap.has(client)) {
				this.logger.debug('Closing connection: no valid token within the time limit');
				client.close(WS_CLOSE_UNAUTHORIZED, 'Token required');
			}
		}, WS_AUTH_TIMEOUT_MS);
		this.authTimers.set(client, timer);
	}

	private clearAuthTimer(client: WebSocket) {
		const timer = this.authTimers.get(client);
		if (timer) clearTimeout(timer);
		this.authTimers.delete(client);
	}

	public handleDisconnect(client: WebSocket) {
		this.clearAuthTimer(client);
		const authUser = this.clientAuthMap.get(client);
		if (!authUser) return; // never logged in: it was never counted and nobody saw it

		this.summaryClient--;
		this.clientAuthMap.delete(client);
		this.logger.verbose(`Disconnection [${authUser.userNick}] & total [${this.summaryClient}]`);

		const infoMsg: InfoPayload = {
			event: 'info',
			totalClients: this.summaryClient,
			userData: authUser,
			action: 'left',
		};
		this.broadcastMessage(client, infoMsg);
	}

	@SubscribeMessage('message')
	public async handleMessage(client: WebSocket, payload: string): Promise<void> {
		const authUser = this.clientAuthMap.get(client);
		if (!authUser) return; // not logged in on this connection: ignored
		if (typeof payload !== 'string' || !payload.trim()) return;

		const newMessage: MessagePayload = {
			event: 'message',
			text: payload
		};

		this.logger.verbose(`NEW MESSAGE from [${authUser.userNick}]`);

		this.emitMessage(newMessage);

		this.messageList.push(newMessage);
		if (this.messageList.length >= 5) {
			this.messageList.splice(0, this.messageList.length - 5);
		}
	}

	private broadcastMessage(sender: WebSocket, message: InfoPayload | MessagePayload) {
		this.server.clients.forEach((client) => {
			if (client !== sender && this.clientAuthMap.has(client) && client.readyState === WebSocket.OPEN) {
				client.send(JSON.stringify(message));
			}
		});
	}

	private emitMessage(message: InfoPayload | MessagePayload) {
		this.server.clients.forEach((client) => {
			if (this.clientAuthMap.has(client) && client.readyState === WebSocket.OPEN) {
				client.send(JSON.stringify(message));
			}
		});
	}

	public emitNotification(userId: string, notification: NotificationPayload) {
		let sentCount = 0;

		this.server.clients.forEach((client) => {
			const authUser = this.clientAuthMap.get(client);

			if (authUser && authUser._id.toString() === userId && client.readyState === WebSocket.OPEN) {
				const notificationPayload: NotificationPayload = {
					event: 'notification',
					_id: notification._id,
					type: notification.type,
					message: notification.message,
					read: notification.read,
					createdAt: notification.createdAt,
				};

				client.send(JSON.stringify(notificationPayload));
				sentCount++;
			}
		});

		this.logger.verbose(`Notification sent to user: ${userId} (${sentCount} connection(s))`);
	}
}
