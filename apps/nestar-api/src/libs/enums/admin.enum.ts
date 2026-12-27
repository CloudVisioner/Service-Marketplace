import { registerEnumType } from '@nestjs/graphql';

/**
 * Article Status Enum
 * Controls article visibility and state
 */
export enum ArticleStatus {
	DRAFT = 'DRAFT',
	PUBLISHED = 'PUBLISHED',
	ARCHIVED = 'ARCHIVED',
}
registerEnumType(ArticleStatus, {
	name: 'ArticleStatus',
});

/**
 * Audit Action Enum
 * Types of actions that can be logged in audit trail
 */
export enum AuditAction {
	USER_SUSPENDED = 'USER_SUSPENDED',
	USER_ACTIVATED = 'USER_ACTIVATED',
	ORG_APPROVED = 'ORG_APPROVED',
	ORG_REJECTED = 'ORG_REJECTED',
	ORG_SUSPENDED = 'ORG_SUSPENDED',
	ORDER_STATUS_CHANGED = 'ORDER_STATUS_CHANGED',
	ORDER_NOTES_ADDED = 'ORDER_NOTES_ADDED',
	ARTICLE_PUBLISHED = 'ARTICLE_PUBLISHED',
	ARTICLE_DELETED = 'ARTICLE_DELETED',
	ARTICLE_UPDATED = 'ARTICLE_UPDATED',
	DISPUTE_STATUS_CHANGED = 'DISPUTE_STATUS_CHANGED',
	DISPUTE_RESOLVED = 'DISPUTE_RESOLVED',
	QUOTE_FLAGGED = 'QUOTE_FLAGGED',
	REQUEST_FLAGGED = 'REQUEST_FLAGGED',
	REQUEST_CLOSED = 'REQUEST_CLOSED',
	USER_MADE_ADMIN = 'USER_MADE_ADMIN',
	USER_ADMIN_REMOVED = 'USER_ADMIN_REMOVED',
	ORG_ACTIVATED = 'ORG_ACTIVATED',
	CONTENT_HIDDEN = 'CONTENT_HIDDEN',
	CONTENT_UNHIDDEN = 'CONTENT_UNHIDDEN',
	ARTICLE_CREATED = 'ARTICLE_CREATED',
	ARTICLE_UNPUBLISHED = 'ARTICLE_UNPUBLISHED',
	FAQ_CREATED = 'FAQ_CREATED',
	FAQ_UPDATED = 'FAQ_UPDATED',
	FAQ_DELETED = 'FAQ_DELETED',
	SUPPORT_DONE = 'SUPPORT_DONE',
	SUPPORT_REOPENED = 'SUPPORT_REOPENED',
}
registerEnumType(AuditAction, {
	name: 'AuditAction',
});

/**
 * Audit Target Type Enum
 * Types of entities that can be targets of audit actions
 */
export enum AuditTargetType {
	USER = 'User',
	ORGANIZATION = 'Organization',
	ORDER = 'Order',
	ARTICLE = 'Article',
	DISPUTE = 'Dispute',
	QUOTE = 'Quote',
	SERVICE_REQUEST = 'Service Request',
	REVIEW = 'Review',
	SUPPORT = 'Support',
	FAQ = 'FAQ',
}
registerEnumType(AuditTargetType, {
	name: 'AuditTargetType',
});
