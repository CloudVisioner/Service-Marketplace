import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { errorCode, ERROR_MESSAGES } from './error-codes';

const SRC = path.join(__dirname, '..');
const files = (dir: string): string[] =>
	fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** Every text written inside `new ...Exception(...)` / `new InputError(...)`, "{}" for each value in it. */
function thrownMessages(): string[] {
	const found = new Set<string>();
	for (const file of files(SRC).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'))) {
		const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
		const take = (node: ts.Node) => {
			if (ts.isStringLiteralLike(node)) found.add(node.text);
			else if (ts.isTemplateExpression(node)) found.add(node.head.text + node.templateSpans.map((s) => '{}' + s.literal.text).join(''));
			else if (ts.isConditionalExpression(node)) [node.whenTrue, node.whenFalse].forEach(take);
			else if (ts.isBinaryExpression(node)) [node.left, node.right].forEach(take);
		};
		const visit = (node: ts.Node) => {
			if (ts.isNewExpression(node) && /(Exception|InputError)$/.test(node.expression.getText())) node.arguments?.forEach(take);
			ts.forEachChild(node, visit);
		};
		visit(source);
	}
	return [...found];
}

describe('error codes', () => {
	it('every thrown message has its own code', () => {
		const known = new Set(ERROR_MESSAGES.map(([, message]) => message));
		expect(thrownMessages().filter((m) => !known.has(m))).toEqual([]);
	});

	it('finds values inside a message', () => {
		expect(errorCode('Please use at most 1000 characters.')).toEqual({ errorCode: 'TEXT_TOO_LONG', errorArgs: ['1000'] });
		expect(errorCode('Email already registered. Please use a different email.').errorCode).toBe('EMAIL_USED_OTHER');
		expect(errorCode('phone already exists. Please use a different value.').errorCode).toBe('FIELD_USED');
		expect(errorCode('some internal stack trace').errorCode).toBe('SOMETHING_WENT_WRONG');
		expect(errorCode(['reqTitle must be longer']).errorCode).toBe('VALIDATION_FAILED');
	});
});
