import 'reflect-metadata';
import { createValidationPipe } from '../validation-pipe';
import { SignupInput } from './dto/user/user.input';
import { ProviderOrganizationInput } from './dto/organization/organization.input';
import { MSG_NAME_LONE_LETTERS, MSG_NAME_TOO_SHORT, cleanName, nameError } from './names';

describe('company and profile names', () => {
	it('rejects lone Korean letters and names with fewer than 2 characters', () => {
		for (const bad of ['ㄹㄴㅇㄹㄴㅇ', '한빛ㅋ', 'Acme ㅏ', 'ᄀᄀ']) expect(nameError(cleanName(bad))).toBe(MSG_NAME_LONE_LETTERS);
		for (const bad of ['', '  ', 'a', ' 김 ', '- -', '!!']) expect(nameError(cleanName(bad))).toBe(MSG_NAME_TOO_SHORT);
		for (const good of ['김 철', '한빛', 'A1', 'demo-buyer', '한빛'.normalize('NFD')]) expect(nameError(cleanName(good))).toBeNull();
	});

	it('tidies spaces', () => expect(cleanName('  Maru \u00a0  Coffee ')).toBe('Maru Coffee'));

	const pipe = createValidationPipe();
	const run = (metatype: any, value: object) => pipe.transform(value, { type: 'body', metatype });
	const signup = { userEmail: 'a@b.test', userPassword: 'password' };

	it('is checked by the server input rules, with the name message alone', async () => {
		await expect(run(SignupInput, { ...signup, userNick: 'ㄹ' })).rejects.toMatchObject({ response: { message: MSG_NAME_LONE_LETTERS } });
		expect((await run(SignupInput, { ...signup, userNick: '  kim  ' })).userNick).toBe('kim');
		await expect(run(ProviderOrganizationInput, { organizationName: 'ㅁㄴ' })).rejects.toMatchObject({ response: { message: expect.stringContaining(MSG_NAME_LONE_LETTERS) } });
	});
});
