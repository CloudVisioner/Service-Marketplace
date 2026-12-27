/** The key that signs login tokens. Without it the API must not start. */
export function getJwtSecret(): string {
	const secret = process.env.SECRET_TOKEN;
	if (!secret?.trim()) {
		throw new Error('[auth] SECRET_TOKEN is not set. Set it in .env (on the server: /etc/sme/backend.env).');
	}
	return secret;
}
