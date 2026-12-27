import type { Schema } from 'mongoose';
import { sandboxStore } from './sandbox-context';

const READS = ['find', 'findOne', 'count', 'countDocuments', 'distinct'];
const WRITES = ['findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'findOneAndRemove', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany'];

/** null when nothing must be filtered (system code). `{demoSandboxId: null}` also matches "field missing". */
function condition(write: boolean): Record<string, any> | null {
	const store = sandboxStore.getStore();
	if (!store) return null;
	if (!store.sandboxId) return { demoSandboxId: null };
	return { demoSandboxId: write ? store.sandboxId : { $in: [store.sandboxId, null] } };
}

function stamp(doc: any) {
	const sandboxId = sandboxStore.getStore()?.sandboxId;
	if (!sandboxId) return;
	doc.demoSandboxId = sandboxId;
	doc.isDemo = true;
}

/** Add to every schema whose records a demo visitor can read or create. */
export function sandboxPlugin(schema: Schema) {
	if (!schema.path('isDemo')) schema.add({ isDemo: { type: Boolean } });
	schema.add({ demoSandboxId: { type: String } });
	schema.index({ demoSandboxId: 1 }, { sparse: true });

	for (const [ops, write] of [[READS, false], [WRITES, true]] as const) {
		for (const op of ops) {
			schema.pre(op as any, { query: true, document: false }, function (this: any) {
				const only = condition(write);
				if (!only) return;
				this.and([only]);
				const sandboxId = sandboxStore.getStore()?.sandboxId;
				if (sandboxId && this.getOptions().upsert) this.setUpdate({ ...this.getUpdate(), $setOnInsert: { ...this.getUpdate()?.$setOnInsert, demoSandboxId: sandboxId, isDemo: true } });
			});
		}
	}

	schema.pre('aggregate', function (this: any) {
		const only = condition(false);
		if (!only) return;
		const pipeline = this.pipeline();
		// Keep an existing first $match first: a $text search is only allowed there.
		if (pipeline[0]?.$match) pipeline[0] = { $match: { $and: [only, pipeline[0].$match] } };
		else pipeline.unshift({ $match: only });
	});

	schema.pre('save', function (this: any) {
		if (this.isNew) return stamp(this);
		const store = sandboxStore.getStore();
		if (store && (this.demoSandboxId ?? null) !== store.sandboxId) throw new Error('This record cannot be changed here.');
	});
	schema.pre('insertMany', function (docs: any) {
		for (const doc of Array.isArray(docs) ? docs : [docs]) stamp(doc);
	});
}
