import { FilterXSS, safeAttrValue } from 'xss';

/** What the article editor can make. Everything else (scripts, event handlers, iframes, styles) is removed. */
const tags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'code', 'pre', 'blockquote', 'ul', 'li'];
const filter = new FilterXSS({
	whiteList: {
		...Object.fromEntries(tags.map((tag) => [tag, []])),
		ol: ['start'],
		a: ['href', 'target', 'rel'],
		img: ['src', 'alt', 'title'],
	},
	css: false,
	stripIgnoreTag: true,
	stripIgnoreTagBody: ['script', 'style', 'iframe', 'noscript', 'template'],
	allowCommentTag: false,
	// Links: web and mail only. Pictures: web only.
	safeAttrValue(tag, name, value, css) {
		if (name === 'href' && !/^(https?:|mailto:|\/|#)/i.test(value.trim())) return '';
		if (name === 'src' && !/^(https?:\/\/|\/)/i.test(value.trim())) return '';
		return safeAttrValue(tag, name, value, css);
	},
});

/** A link that opens a new tab must not get a handle on this page. */
const safeNewTab = (tag: string) =>
	/\starget=/.test(tag) ? tag.replace(/\s(rel|target)="[^"]*"/g, '').replace(/>$/, ' target="_blank" rel="noopener noreferrer">') : tag;

export const sanitizeArticle = (html: string): string => filter.process(html).replace(/<a\b[^>]*>/g, safeNewTab);
