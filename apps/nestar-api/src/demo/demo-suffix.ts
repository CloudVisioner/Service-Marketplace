/**
 * Company names are unique in the database, so a demo sandbox's companies carry a short code ("Maru Coffee · d9020f").
 * The visitor never sees it: it is taken out of every answer to that sandbox. Only its own code is matched.
 */
export const demoSuffix = (sandboxId: string): string => ` · ${sandboxId.slice(-6)}`;

/** Also the end of a demo account's name and email ("demo-buyer-<sandbox>"). */
export const hideDemoSuffix = (text: string, sandboxId: string): string => text.split(demoSuffix(sandboxId)).join('').split(`-${sandboxId}`).join('');

/** A copy of an answer with the code removed from every text in it. */
export function hideDemoSuffixes(data: any, sandboxId: string): any {
	if (typeof data === 'string') return hideDemoSuffix(data, sandboxId);
	if (Array.isArray(data)) return data.map((item) => hideDemoSuffixes(item, sandboxId));
	// Answers are plain objects (often without a prototype); leave dates and the like as they are.
	if (data && (Object.getPrototypeOf(data) === null || Object.getPrototypeOf(data) === Object.prototype)) {
		return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, hideDemoSuffixes(value, sandboxId)]));
	}
	return data;
}

/** Apollo plugin: the sandbox interceptor notes the visitor's sandbox on the request. */
export const demoSuffixPlugin = {
	async requestDidStart() {
		return {
			async willSendResponse({ response, contextValue }: any) {
				const sandboxId = contextValue?.req?.demoSandboxId;
				if (sandboxId && response.body.kind === 'single' && response.body.singleResult.data) {
					response.body.singleResult.data = hideDemoSuffixes(response.body.singleResult.data, sandboxId);
				}
			},
		};
	},
};
