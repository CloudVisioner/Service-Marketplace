import { Model } from 'mongoose';
import { ARTICLES } from './seed-articles.data';

/**
 * Points the starter articles (found by slug) at their current cover files. Writes one field, the cover, and keeps
 * updatedAt as it is. Safe to run again: an article that already has the right cover is left alone.
 */
export async function setArticleCovers(articles: Model<any>): Promise<string[]> {
	const lines: string[] = [];
	for (const { slug, cover } of ARTICLES) {
		const article: any = await articles.findOne({ slug }, { articleCoverImage: 1 }).lean();
		if (!article) lines.push(`not found: ${slug}`);
		else if (article.articleCoverImage === cover) lines.push(`already right: ${slug}`);
		else {
			await articles.updateOne({ _id: article._id }, { $set: { articleCoverImage: cover } }, { timestamps: false });
			lines.push(`changed: ${slug} (${article.articleCoverImage || 'no cover'} -> ${cover})`);
		}
	}
	return lines;
}
