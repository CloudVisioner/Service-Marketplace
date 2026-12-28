/** Private chat about one quote, between the buyer company and the provider company. */
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MSG_COMPANY_UNAVAILABLE, blockedOrgIds } from '../../libs/account-status';
import { loadViewer } from '../service-request/service-request-access';
import { SocketGateway } from '../../socket/socket.gateway';
import { ChatConversation, ChatLine, ChatThread } from '../../libs/dto/message/message';
import { shapeIntoMongoObjectId } from '../../libs/config';

export const CHAT_NOT_FOUND = 'Conversation not found.';
export const CHAT_CLOSED = 'This conversation is closed: the quote is no longer active.';
export const CHAT_TOO_FAST = 'Too many messages. Wait a few seconds.';
export const CHAT_RATE_LIMIT = 5;
export const CHAT_RATE_WINDOW_MS = 10000;
/** New messages only while the quote is waiting or accepted. The history stays readable afterwards. */
const OPEN_QUOTE = ['PENDING', 'ACCEPTED'];

interface Room {
	quote: any;
	job: any;
	me: any;
	otherUserId: any;
	otherName: string;
}

@Injectable()
export class MessageService {
	/** Send times per user, for the rate limit. */
	private sentAt = new Map<string, number[]>();

	constructor(
		@InjectModel('ChatMessage') private messageModel: Model<any>,
		@InjectModel('User') private userModel: Model<any>,
		private socketGateway: SocketGateway,
	) {}

	/**
	 * The only door to a chat: the user must own the buyer company of the job, or the provider company of the quote.
	 * Everyone else (admins too) gets "not found", the same as for a quote that does not exist.
	 */
	private async room(userId: any, quoteId: string): Promise<Room> {
		const notFound = new NotFoundException(CHAT_NOT_FOUND);
		const viewer = await loadViewer(this.userModel, userId);
		if (viewer.kind !== 'BUYER' && viewer.kind !== 'PROVIDER') throw notFound;
		const db = this.messageModel.db;
		const quote: any = await db.collection('quotes').findOne({ _id: shapeIntoMongoObjectId(quoteId) });
		const job: any = quote && (await db.collection('serviceRequests').findOne({ _id: quote.quoteServiceReqId }));
		if (!job) throw notFound;

		const mine = viewer.kind === 'BUYER' ? job.reqBuyerOrgId : quote.quoteProviderOrgId;
		if (!viewer.orgIds.some((id) => String(id) === String(mine))) throw notFound;

		const otherOrgId = viewer.kind === 'BUYER' ? quote.quoteProviderOrgId : job.reqBuyerOrgId;
		const other: any = await db.collection('organizations').findOne({ _id: otherOrgId });
		if (!other?.orgOwnerUserId) throw notFound;
		return { quote, job, me: viewer.userId, otherUserId: other.orgOwnerUserId, otherName: other.organizationName };
	}

	public async getConversation(userId: any, quoteId: string): Promise<ChatConversation> {
		const { quote, job, me, otherName } = await this.room(userId, quoteId);
		const last: any[] = await this.messageModel.find({ quoteId: quote._id }).sort({ createdAt: -1 }).limit(200).lean().exec();
		return {
			quoteId: String(quote._id),
			title: job.reqTitle,
			otherName,
			canSend: OPEN_QUOTE.includes(quote.quoteStatus) && !(await this.blocked(quote, job)),
			messages: last.reverse().map((m) => this.line(m, me)),
		};
	}

	/**
	 * Saves a message and tells both sides over the WebSocket. Only while the quote is pending or accepted,
	 * at most 5 messages in 10 seconds per user.
	 */
	public async send(userId: any, quoteId: string, text: string): Promise<ChatLine> {
		const { quote, job, me, otherUserId } = await this.room(userId, quoteId);
		if (!OPEN_QUOTE.includes(quote.quoteStatus)) throw new BadRequestException(CHAT_CLOSED);
		const blocked = await this.blocked(quote, job);
		if (blocked) throw new BadRequestException(blocked);
		const clean = text.trim();
		if (!clean) throw new BadRequestException('Write a message first.');

		const now = Date.now();
		const recent = (this.sentAt.get(String(me)) ?? []).filter((time) => now - time < CHAT_RATE_WINDOW_MS);
		if (recent.length >= CHAT_RATE_LIMIT) throw new BadRequestException(CHAT_TOO_FAST);
		this.sentAt.set(String(me), [...recent, now]);

		const saved: any = await this.messageModel.create({
			quoteId: quote._id,
			senderUserId: me,
			receiverUserId: otherUserId,
			text: clean,
			...(job.isDemo && { isDemo: true }),
		});
		// Only "something is new in this chat": the pages then read it through the checked query above.
		for (const id of [otherUserId, me]) this.socketGateway.emitToUser(String(id), { event: 'chat', quoteId: String(quote._id) });
		return this.line(saved, me);
	}

	/** Why nothing new may be written: an admin hid the job or quote, or one side is suspended. */
	private async blocked(quote: any, job: any): Promise<string | null> {
		if (quote.isHidden || job.isHidden) return CHAT_CLOSED;
		const off = (await blockedOrgIds(this.messageModel.db)).map(String);
		return [job.reqBuyerOrgId, quote.quoteProviderOrgId].some((id) => off.includes(String(id))) ? MSG_COMPANY_UNAVAILABLE : null;
	}

	public async markRead(userId: any, quoteId: string): Promise<number> {
		const { quote, me } = await this.room(userId, quoteId);
		const result = await this.messageModel.updateMany({ quoteId: quote._id, receiverUserId: me, read: false }, { read: true }).exec();
		return result.modifiedCount;
	}

	public async unreadCount(userId: any): Promise<number> {
		return this.messageModel.countDocuments({ receiverUserId: shapeIntoMongoObjectId(userId), read: false }).exec();
	}

	/** My conversations that have at least one message, newest first. */
	public async getThreads(userId: any): Promise<ChatThread[]> {
		const me = shapeIntoMongoObjectId(userId);
		const groups: any[] = await this.messageModel.aggregate([
			{ $match: { $or: [{ senderUserId: me }, { receiverUserId: me }] } },
			{ $sort: { createdAt: -1 } },
			{
				$group: {
					_id: '$quoteId',
					lastText: { $first: '$text' },
					lastAt: { $first: '$createdAt' },
					unread: { $sum: { $cond: [{ $and: [{ $eq: ['$receiverUserId', me] }, { $eq: ['$read', false] }] }, 1, 0] } },
				},
			},
			{ $sort: { lastAt: -1 } },
			{ $limit: 50 },
		]);
		const threads = await Promise.all(
			groups.map(async (g) => {
				try {
					const { job, otherName } = await this.room(userId, String(g._id));
					return { quoteId: String(g._id), title: job.reqTitle, otherName, lastText: g.lastText, lastAt: g.lastAt, unread: g.unread };
				} catch {
					return null; // the job is gone, or the company changed hands
				}
			}),
		);
		return threads.filter(Boolean);
	}

	private line(m: any, me: any): ChatLine {
		return { _id: String(m._id), text: m.text, mine: String(m.senderUserId) === String(me), createdAt: m.createdAt };
	}
}
