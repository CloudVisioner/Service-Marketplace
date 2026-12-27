/** Real users cannot take these names, so demo accounts never collide with them. */
export const isReservedNick = (nick: string) => /^(demo|showcase)-/i.test(nick.trim());

/** The "Try as" buttons and the daily reset of the shared demo companies work only with DEMO_MODE=true. */
export const isDemoMode = () => process.env.DEMO_MODE === 'true';
