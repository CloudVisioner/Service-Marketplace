import { seedArticles } from './seed-articles';
import { ARTICLES } from './seed-articles.data';

/** Just enough of a model: exists() and create(). */
function fakeArticles(rows: any[] = []) {
	return {
		rows,
		exists: async ({ $or }: any) => rows.some((r) => $or.some((c: any) => Object.entries(c).every(([k, v]) => r[k] === v))),
		create: async (doc: any) => rows.push(doc),
	};
}
const author: any = 'admin-id';

describe('seedArticles', () => {
	it('adds the 6 articles once; a second run adds nothing', async () => {
		const model = fakeArticles();
		expect(await seedArticles(model as any, author)).toHaveLength(6);
		expect(await seedArticles(model as any, author)).toHaveLength(0);
		expect(model.rows).toHaveLength(6);
		expect(model.rows.every((r) => r.status === 'PUBLISHED' && r.createdBy === author && r.body)).toBe(true);
	});

	it('leaves an existing article as it is', async () => {
		const mine = { slug: ARTICLES[0].slug, title: 'Edited by the admin' };
		const model = fakeArticles([mine]);
		expect(await seedArticles(model as any, author)).toHaveLength(5);
		expect(model.rows[0]).toEqual(mine);
	});
});
