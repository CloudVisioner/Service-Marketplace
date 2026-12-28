/** Adds the first company the user owns as userOrganization. Returns new objects on every call. */
export function firstOwnedOrganizationStages(): any[] {
	return [
		{
			$lookup: {
				from: 'organizations',
				let: { userId: '$_id' },
				pipeline: [
					{
						$match: {
							$expr: {
								$eq: ['$orgOwnerUserId', '$$userId'],
							},
						},
					},
					{ $limit: 1 }, // Get first organization owned by user
				],
				as: 'userOrganization',
			},
		},
		{
			$unwind: { path: '$userOrganization', preserveNullAndEmptyArrays: true },
		},
	];
}
