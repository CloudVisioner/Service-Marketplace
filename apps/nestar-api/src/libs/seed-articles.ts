import { Model, Types } from 'mongoose';
import { ARTICLES } from './seed-articles.data';

/** Adds the starter articles that are missing (same slug or title = already there). Nothing is changed or deleted. */
export async function seedArticles(articles: Model<any>, authorId: Types.ObjectId): Promise<string[]> {
	const added: string[] = [];
	for (const { cover, body, publishedAt, ...article } of ARTICLES) {
		if (await articles.exists({ $or: [{ slug: article.slug }, { title: article.title }] })) continue;
		await articles.create({
			...article,
			body: body.trim(),
			thumbnail: cover,
			articleCoverImage: cover,
			status: 'PUBLISHED',
			publishedAt: new Date(publishedAt),
			createdBy: authorId,
		});
		added.push(article.slug);
	}
	return added;
}
