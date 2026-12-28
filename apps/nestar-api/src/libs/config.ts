import { ObjectId } from 'bson';
import { BadRequestException } from '@nestjs/common';
import { T } from './types/common';


export const shapeIntoMongoObjectId = (target: any, fieldName: string = 'ID') => {
	if (target instanceof ObjectId) {
		return target;
	}

	if (typeof target === 'string') {
		const objectIdRegex = /^[0-9a-fA-F]{24}$/;
		if (!objectIdRegex.test(target)) {
			throw new BadRequestException(
				`Invalid ${fieldName} format. Expected a 24-character hexadecimal string, but received: "${target}". Please provide a valid ${fieldName}.`
			);
		}

		try {
			return new ObjectId(target);
		} catch (error) {
			throw new BadRequestException(
				`Invalid ${fieldName} format: "${target}". Please provide a valid ${fieldName}.`
			);
		}
	}

	return target;
};

export const lookupAuthUserLiked = (userId: T, targetRefId: string = '$_id') => {
	return {
		$lookup: {
			from: 'likes',
			let: {
				localLikeRefId: targetRefId,
				localUserId: userId,
				localMyFavorite: true,
			},
			pipeline: [
				{
					$match: {
						$expr: {
							$and: [{ $eq: ['$likeRefId', '$$localLikeRefId'] }, { $eq: ['$userId', '$$localUserId'] }],
						},
					},
				},
				{
					$project: {
						_id: 0,
						userId: 1,
						likeRefId: 1,
						myFavorite: '$$localMyFavorite',
					},
				},
			],
			as: 'meLiked',
		},
	};
};

interface LookupAuthUserFollowed {
	followerUserId: T;
	followedOrgId: string;
}

export const lookupAuthUserFollowed = (input: LookupAuthUserFollowed) => {
	const { followerUserId, followedOrgId } = input;
	return {
		$lookup: {
			from: 'follows',
			let: {
				localFollowerUserId: followerUserId,
				localFollowedOrgId: followedOrgId,
				localMyFavorite: true,
			},
			pipeline: [
				{
					$match: {
						$expr: {
							$and: [{ $eq: ['$followerUserId', '$$localFollowerUserId'] }, { $eq: ['$followedOrgId', '$$localFollowedOrgId'] }],
						},
					},
				},
				{
					$project: {
						_id: 0,
						followerUserId: 1,
						followedOrgId: 1,
						myFollowing: '$$localMyFavorite',
					},
				},
			],
			as: 'meFollowed',
		},
	};
};

