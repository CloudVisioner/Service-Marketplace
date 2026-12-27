/** A case-insensitive "contains" search. The text is matched as written, never as a pattern. */
export const containsText = (text: string) => ({ $regex: text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' });
