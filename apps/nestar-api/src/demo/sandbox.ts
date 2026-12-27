/** Creating, ending and cleaning up demo sandboxes. Plain functions: the API and the batch app both use them. */
import { createHash } from 'crypto';
import { HttpException, HttpStatus } from '@nestjs/common';
import type { Connection } from 'mongoose';
import { Types } from 'mongoose';
import { buildSandbox } from './demo-data';
import { runAsSystem } from './sandbox-context';

/** A sandbox lives 1 hour. Every change the visitor makes adds 30 minutes, never past 3 hours from the start. */
export const SANDBOX_START_MINUTES = 60;
export const SANDBOX_EXTEND_MINUTES = 30;
export const SANDBOX_MAX_MINUTES = 180;
/** How long the registry remembers a sandbox after its start: the per-IP daily limit counts these entries. */
const REGISTRY_HOURS = 24;
export const MSG_DEMO_ENDED = 'Your demo ended. Start a new one.';
export const MAX_ACTIVE_SANDBOXES = 200;
export const MAX_SANDBOXES_PER_IP_PER_DAY = 20;
export const AI_FILLS_PER_SANDBOX = 5;
export const MSG_DEMO_FULL = 'The demo is very busy right now. Please try again in a little while.';
export const MSG_DEMO_IP_LIMIT = 'You have opened many demos today. Please try again tomorrow, or sign up for a free account.';
export const MSG_DEMO_AI_USED = `This demo includes ${AI_FILLS_PER_SANDBOX} AI fills and you used them all. Please fill the form yourself, or sign up for a free account.`;

/** Every collection a visitor can create records in. */
export const SANDBOX_COLLECTIONS = [
	'users', 'organizations', 'serviceRequests', 'quotes', 'orders', 'ratings', 'notifications', 'chatMessages',
	'disputes', 'likes', 'follows', 'views', 'aiCallLogs',
];

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const registry = (conn: Connection) => conn.collection('demoSandboxes');

/** Makes a new sandbox with its own buyer or provider account, and returns that account's id. */
export async function createSandbox(conn: Connection, role: 'BUYER' | 'PROVIDER', ip: string, site: string, now = new Date()) {
	const ipHash = createHash('sha256').update(`demo-ip:${ip}`).digest('hex');
	const active = await registry(conn).countDocuments({ endedAt: null, expiresAt: { $gt: now } });
	if (active >= MAX_ACTIVE_SANDBOXES) throw new HttpException(MSG_DEMO_FULL, HttpStatus.TOO_MANY_REQUESTS);
	const today = await registry(conn).countDocuments({ ipHash, createdAt: { $gt: new Date(now.getTime() - 24 * HOUR) } });
	if (today >= MAX_SANDBOXES_PER_IP_PER_DAY) throw new HttpException(MSG_DEMO_IP_LIMIT, HttpStatus.TOO_MANY_REQUESTS);

	const sandboxId = String(new Types.ObjectId());
	const expiresAt = new Date(now.getTime() + SANDBOX_START_MINUTES * MINUTE);
	// Registered first: if building fails halfway, the cleanup still removes what was written.
	await registry(conn).insertOne({ sandboxId, ipHash, role, createdAt: now, expiresAt, endedAt: null, aiFills: 0 });
	const userId = await runAsSystem(() => buildSandbox(conn, { sandboxId, expiresAt }, role, site));
	return { sandboxId, userId, expiresAt };
}

/** Deletes every record of ONE sandbox. The id check matters: an empty id would match all real records. */
export async function deleteSandboxData(conn: Connection, sandboxId: string): Promise<void> {
	if (typeof sandboxId !== 'string' || !/^[a-f0-9]{24}$/.test(sandboxId)) throw new Error('Not a sandbox id.');
	// isDemo as well: even a wrong sandbox id on a real record can never delete it.
	for (const name of SANDBOX_COLLECTIONS) await conn.collection(name).deleteMany({ demoSandboxId: sandboxId, isDemo: true });
}

/** Logout. The registry entry stays for a day, so logging out does not reset the daily IP limit. */
export async function endSandbox(conn: Connection, sandboxId: string): Promise<void> {
	await deleteSandboxData(conn, sandboxId);
	await registry(conn).updateOne({ sandboxId }, { $set: { endedAt: new Date() } });
}

/** False after logout or expiry, also before the cleanup job has deleted the data. */
export async function isSandboxLive(conn: Connection, sandboxId: string, now = new Date()): Promise<boolean> {
	return !!(await registry(conn).findOne({ sandboxId, endedAt: null, expiresAt: { $gt: now } }, { projection: { _id: 1 } }));
}

/** The visitor did something: 30 more minutes, never past 3 hours. An expired sandbox stays expired. */
export async function extendSandbox(conn: Connection, sandboxId: string, now = new Date()): Promise<void> {
	// One update with a pipeline, so two requests at once cannot pass the maximum.
	await registry(conn).updateOne({ sandboxId, endedAt: null, expiresAt: { $gt: now } }, [
		{ $set: { expiresAt: { $min: [{ $add: ['$expiresAt', SANDBOX_EXTEND_MINUTES * MINUTE] }, { $add: ['$createdAt', SANDBOX_MAX_MINUTES * MINUTE] }] } } },
	]);
}

/** Every 10 minutes: removes the data of expired sandboxes, then forgets registry entries older than a day. */
export async function cleanupSandboxes(conn: Connection, now = new Date()): Promise<number> {
	const expired = await registry(conn).find({ expiresAt: { $lte: now }, purgedAt: null }).toArray();
	for (const s of expired) {
		await deleteSandboxData(conn, s.sandboxId);
		await registry(conn).updateOne({ _id: s._id }, { $set: { purgedAt: now } });
	}
	await registry(conn).deleteMany({ purgedAt: { $ne: null }, createdAt: { $lte: new Date(now.getTime() - REGISTRY_HOURS * HOUR) } });
	return expired.length;
}

/** One AI fill of this sandbox. False when all are used (checked and counted in one step). */
export async function takeAiFill(conn: Connection, sandboxId: string): Promise<boolean> {
	const res = await registry(conn).updateOne({ sandboxId, aiFills: { $lt: AI_FILLS_PER_SANDBOX } }, { $inc: { aiFills: 1 } });
	return res.modifiedCount === 1;
}

/** How many private demos are running now (shown to the admin; not part of any real number). */
export function countActiveSandboxes(db: any): Promise<number> {
	return db.collection('demoSandboxes').countDocuments({ endedAt: null, expiresAt: { $gt: new Date() } });
}
