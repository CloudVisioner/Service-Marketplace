/**
 * Which demo sandbox is this request in? Set once per GraphQL request (sandbox.interceptor.ts), read by
 * sandbox.plugin.ts, which adds the filter to every database query.
 *  - no store at all:   system code (batch app, seed scripts, login checks) - nothing is filtered
 *  - sandboxId null:    a real or anonymous visitor - never sees or changes sandbox records
 *  - sandboxId "abc…":  a demo visitor - sees own records + the shared demo companies, changes only own records
 */
import { AsyncLocalStorage } from 'async_hooks';

export const sandboxStore = new AsyncLocalStorage<{ sandboxId: string | null }>();

export const currentSandbox = (): string | null => sandboxStore.getStore()?.sandboxId ?? null;

/** For the few places that must work across sandboxes (creating or deleting one). */
export const runAsSystem = <T>(fn: () => T): T => sandboxStore.exit(fn);
