/**
 * Production safety settings (task 7C). One place, used by main.ts, app.module.ts and the login resolvers.
 *
 * - CORS: only our frontend address(es). Production needs FRONTEND_URL (one address, or several separated by commas).
 *   A missing FRONTEND_URL stops the app in production (no "allow everything" fallback).
 *   Not production: FRONTEND_URL if set, otherwise http://localhost:3001 (the local frontend).
 * - GraphQL playground and introspection: only when NOT production.
 * - Login attempts: counted per user and per IP, in memory (one API container). See AttemptLimiter.
 */
import { HttpException, HttpStatus, INestApplication } from '@nestjs/common';

export const LOCAL_FRONTEND_URL = 'http://localhost:3001';

export const isProduction = (): boolean => process.env.NODE_ENV === 'production';

/** The browser address (scheme + host + port, no path, no trailing slash) of every allowed frontend. */
export function getAllowedOrigins(): string[] {
	const raw = (process.env.FRONTEND_URL || '').trim();
	if (!raw) {
		if (isProduction()) {
			throw new Error(
				'[security] FRONTEND_URL is not set. In production CORS allows only our frontend address, ' +
					'for example FRONTEND_URL=https://app.example.com (several: separate with commas).',
			);
		}
		return [LOCAL_FRONTEND_URL];
	}
	return raw
		.split(',')
		.map((o) => o.trim().replace(/\/+$/, ''))
		.filter(Boolean);
}

export function getCorsOptions() {
	return { origin: getAllowedOrigins(), credentials: true };
}

/** Playground (the web page at /graphql) and schema introspection are off in production. */
export function getGraphqlExposure() {
	const open = !isProduction();
	return { playground: open, introspection: open };
}

/** How many reverse proxies stand in front of the API (for the real client IP). Express then takes the client IP from the
 * right end of X-Forwarded-For: the entry our ONE Nginx added. Anything a visitor writes on the left is ignored. Production default 1: the compose file only publishes the port on 127.0.0.1, so a proxy is the only way in. */
export function getTrustProxy(): number {
	const fromEnv = (process.env.TRUST_PROXY || '').trim();
	if (fromEnv && /^\d+$/.test(fromEnv)) return Number(fromEnv);
	return isProduction() ? 1 : 0;
}

/** Applies CORS and the proxy setting. Used by main.ts and by the tests, so both see the same rules. */
export function configureSecurity(app: INestApplication): void {
	app.enableCors(getCorsOptions());
	const express = app.getHttpAdapter().getInstance();
	express.set('trust proxy', getTrustProxy());
	express.disable('x-powered-by');
}

// ---------------------------------------------------------------------------------------------------------------
// Login attempt limit
// ---------------------------------------------------------------------------------------------------------------
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILED_PER_ACCOUNT = 5; // wrong passwords for one nick / email in the window
export const MAX_FAILED_PER_IP = 30; // wrong passwords from one IP in the window (all accounts together)
export const TOO_MANY_LOGINS = 'Too many login attempts. Please wait 15 minutes and try again.';

/**
 * Counts FAILED attempts per key inside a time window. A key with too many failures is refused BEFORE the password
 * is checked (so a right password does not work while locked). A good login clears the account key, not the IP key.
 * In memory only: it resets when the API restarts, and it does not work across several API containers.
 */
export class AttemptLimiter {
	private failures = new Map<string, number[]>();

	constructor(
		private readonly windowMs: number,
		private readonly now: () => number = Date.now,
	) {}

	private recent(key: string): number[] {
		const cutoff = this.now() - this.windowMs;
		const list = (this.failures.get(key) || []).filter((t) => t > cutoff);
		if (list.length) this.failures.set(key, list);
		else this.failures.delete(key);
		return list;
	}

	count(key: string): number {
		return this.recent(key).length;
	}

	/** Throws HTTP 429 when any of the (key, max) pairs is full. */
	assertAllowed(checks: Array<[key: string, max: number]>): void {
		for (const [key, max] of checks) {
			if (this.count(key) >= max) throw new HttpException(TOO_MANY_LOGINS, HttpStatus.TOO_MANY_REQUESTS);
		}
	}

	fail(keys: string[]): void {
		const t = this.now();
		for (const key of keys) {
			const list = this.recent(key);
			list.push(t);
			this.failures.set(key, list);
		}
		if (this.failures.size > 10000) this.purge();
	}

	clear(key: string): void {
		this.failures.delete(key);
	}

	reset(): void {
		this.failures.clear();
	}

	private purge(): void {
		for (const key of Array.from(this.failures.keys())) this.recent(key);
	}
}

export const loginLimiter = new AttemptLimiter(LOGIN_WINDOW_MS);

/** The client IP from the GraphQL context (`req.ip` follows the "trust proxy" setting). */
export function clientIp(ctx: any): string {
	return String(ctx?.req?.ip || ctx?.req?.socket?.remoteAddress || 'unknown');
}

/**
 * Runs a login with the limit around it.
 * `account` is the nick or the email (lower case, so "Bob" and "bob" share the count).
 */
export async function limitedLogin<T>(scope: 'user' | 'admin', account: string, ctx: any, run: () => Promise<T>): Promise<T> {
	const accountKey = `${scope}:${String(account || '').trim().toLowerCase()}`;
	const ipKey = `ip:${scope}:${clientIp(ctx)}`;
	loginLimiter.assertAllowed([
		[accountKey, MAX_FAILED_PER_ACCOUNT],
		[ipKey, MAX_FAILED_PER_IP],
	]);
	try {
		const result = await run();
		loginLimiter.clear(accountKey);
		return result;
	} catch (err) {
		loginLimiter.fail([accountKey, ipKey]);
		throw err;
	}
}

// ---------------------------------------------------------------------------------------------------------------
// Signup limit (per IP, every attempt counts)
// ---------------------------------------------------------------------------------------------------------------
export const SIGNUP_WINDOW_MS = 60 * 60 * 1000;
export const MAX_SIGNUPS_PER_IP = 10;
export const TOO_MANY_SIGNUPS = 'Too many sign-up attempts. Please try again later.';
export const signupLimiter = new AttemptLimiter(SIGNUP_WINDOW_MS);

export async function limitedSignup<T>(ctx: any, run: () => Promise<T>): Promise<T> {
	const ipKey = `ip:signup:${clientIp(ctx)}`;
	if (signupLimiter.count(ipKey) >= MAX_SIGNUPS_PER_IP) {
		throw new HttpException(TOO_MANY_SIGNUPS, HttpStatus.TOO_MANY_REQUESTS);
	}
	signupLimiter.fail([ipKey]); // counted before the work, so parallel requests cannot slip through
	return run();
}

// ---------------------------------------------------------------------------------------------------------------
// Support form limit (per IP, every attempt counts)
// ---------------------------------------------------------------------------------------------------------------
export const SUPPORT_WINDOW_MS = 60 * 60 * 1000;
export const MAX_SUPPORT_PER_IP = 5;
export const TOO_MANY_SUPPORT = 'You sent several messages already. Please try again in an hour.';
export const supportLimiter = new AttemptLimiter(SUPPORT_WINDOW_MS);

export async function limitedSupport<T>(ctx: any, run: () => Promise<T>): Promise<T> {
	const ipKey = `ip:support:${clientIp(ctx)}`;
	if (supportLimiter.count(ipKey) >= MAX_SUPPORT_PER_IP) {
		throw new HttpException(TOO_MANY_SUPPORT, HttpStatus.TOO_MANY_REQUESTS);
	}
	supportLimiter.fail([ipKey]);
	return run();
}

/** Browser origin check for websockets (CORS does not cover them). Production only: the origin must be FRONTEND_URL. */
export function isWsOriginAllowed(origin: string | undefined): boolean {
	if (!isProduction()) return true;
	try {
		return !!origin && getAllowedOrigins().includes(origin.replace(/\/+$/, ''));
	} catch {
		return false; // no FRONTEND_URL: refuse
	}
}
